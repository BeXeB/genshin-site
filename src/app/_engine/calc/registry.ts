/** Turns a setup into definitions through the kits, and runs it */
import { WeaponType } from '../../_models/enum';
import { buildMember } from './stats/build-stats';
import { GameData, validateSetup } from './setup';
import { simulate } from './simulate';
import { combineDefs } from './combat/timeline';
import { MOONDRIFTS, SHIELD } from './combat/reactions';
import {
  CharacterDef,
  Element,
  KitRegistry,
  Listener,
  ListenerContext,
  Party,
  PassiveDef,
  Reaction,
  Setup,
  SimulationResult,
  Stat,
} from './types';

/** Frames in a second */
const SECOND = 60;

/** Team-wide ATK, Max HP or EM bonus, from two members of an element */
function teamBonus(id: string, stat: Stat, value: number): PassiveDef {
  return {
    effects: [{ id, appliesTo: 'team', modifiers: [{ stat, value }] }],
    permanent: [id],
  };
}

/** Shattering Ice: CRIT Rate +15% against Cryo or Frozen enemies, for the hit that checks it */
function shatteringIce(): PassiveDef {
  return {
    effects: [
      {
        id: 'elementResonance.cryo.cr',
        appliesTo: 'team',
        duration: 1,
        modifiers: [{ stat: 'cr', value: 0.15 }],
      },
    ],
    listeners: [
      {
        on: 'hit',
        run: (_event, context) => {
          if (context.state.aura.has('cryo', 'frozen')) {
            context.apply('elementResonance.cryo.cr');
          } else {
            // a hit that misses the check must not inherit the bonus of an earlier one
            context.remove('elementResonance.cryo.cr');
          }
        },
      },
    ],
  };
}

/** Runs on every reaction of the team. Standalone reactions come as reaction damage */
function onReaction(run: (reaction: Reaction, context: ListenerContext) => void): Listener[] {
  return [
    { on: 'reaction', run: (event, context) => run(event.reaction, context) },
    { on: 'reactionDamage', run: (event, context) => run(event.reaction, context) },
  ];
}

const GREENERY_STRONG: Reaction[] = ['burning', 'quicken', 'bloom', 'lunar-bloom'];
const GREENERY_WEAK: Reaction[] = ['aggravate', 'spread', 'hyperbloom', 'burgeon'];
const HIGH_VOLTAGE: Reaction[] = [
  'superconduct',
  'stellar-conduct',
  'overloaded',
  'electro-charged',
  'lunar-charged',
  'quicken',
  'aggravate',
  'hyperbloom',
];

/** Sprawling Greenery: EM +50 for the team, and 30 or 20 EM for 6s after some reactions */
function sprawlingGreenery(): PassiveDef {
  const buff = (id: string, value: number) => ({
    id,
    appliesTo: 'team' as const,
    duration: 6 * SECOND,
    hitlag: true,
    modifiers: [{ stat: 'em' as const, value }],
  });
  return {
    effects: [
      {
        id: 'elementResonance.dendro.em',
        appliesTo: 'team',
        modifiers: [{ stat: 'em', value: 50 }],
      },
      buff('elementResonance.dendro.em30', 30),
      buff('elementResonance.dendro.em20', 20),
    ],
    permanent: ['elementResonance.dendro.em'],
    listeners: onReaction((reaction, context) => {
      if (GREENERY_STRONG.includes(reaction)) {
        context.apply('elementResonance.dendro.em30');
      } else if (GREENERY_WEAK.includes(reaction)) {
        context.apply('elementResonance.dendro.em20');
      }
    }),
  };
}

/** High Voltage: an Electro particle for some reactions, at most one every 5s */
function highVoltage(): PassiveDef {
  return {
    effects: [],
    listeners: onReaction((reaction, context) => {
      if (
        HIGH_VOLTAGE.includes(reaction) &&
        context.offCooldown('elementResonance.electro', 5 * SECOND)
      ) {
        context.particles(1, 'electro');
      }
    }),
  };
}

/**
 * Geo with a shield or Moondrifts: the team deals 15% more, for as long as one of them is up
 */
function geoBuff(): PassiveDef {
  return {
    effects: [
      {
        id: 'elementResonance.geo.buff',
        appliesTo: 'team',
        while: [MOONDRIFTS, SHIELD],
        modifiers: [{ stat: 'dmgBonus', value: 0.15 }],
      },
    ],
    permanent: ['elementResonance.geo.buff'],
  };
}

/** With a shield or Moondrifts, any member's damage lowers the enemy's Geo RES by 20% for 15s */
function geoShred(): PassiveDef {
  return {
    effects: [
      {
        id: 'elementResonance.geo.shred',
        appliesTo: 'enemy',
        duration: 15 * SECOND,
        hitlag: true,
        modifiers: [{ stat: 'resReduction', value: 0.2, only: { elements: ['geo'] } }],
      },
    ],
    listeners: [
      {
        on: 'damage',
        run: (_event, context) => {
          if (context.shielded() || context.moondrifts()) {
            context.apply('elementResonance.geo.shred');
          }
        },
      },
    ],
  };
}

/**
 * Passives of the team's resonances, by member. A resonance needs two members of an element.
 * Team-wide effects are hosted once, by the first member of their element.
 */
function resonancePassives(elements: Element[]): PassiveDef[][] {
  const passives: PassiveDef[][] = elements.map(() => []);
  // resonances need a full party of four, as in gcsim
  if (elements.length < 4) {
    return passives;
  }
  const count = (element: Element) => elements.filter((e) => e === element).length;
  const host = (element: Element) => elements.indexOf(element);
  const add = (element: Element, def: PassiveDef) => passives[host(element)].push(def);

  if (count('pyro') >= 2) {
    add('pyro', teamBonus('elementResonance.pyro.atk', 'atkPct', 0.25));
  }
  if (count('hydro') >= 2) {
    add('hydro', teamBonus('elementResonance.hydro.hp', 'hpPct', 0.25));
  }
  if (count('cryo') >= 2) {
    add('cryo', shatteringIce());
  }
  if (count('dendro') >= 2) {
    add('dendro', sprawlingGreenery());
  }
  if (count('electro') >= 2) {
    add('electro', highVoltage());
  }
  if (count('geo') >= 2) {
    const geo = elements.flatMap((element, index) => (element === 'geo' ? [index] : []));
    passives[geo[0]].push(geoBuff(), geoShred());
  }
  return passives;
}

/**
 * The chance of 1 flat energy from a normal or charged attack hit: the base chance and how much a
 * miss adds (https://genshin-impact.fandom.com/wiki/Energy)
 */
const NORMAL_ENERGY: Record<WeaponType, [base: number, step: number]> = {
  [WeaponType.SWORD_ONE_HAND]: [0.1, 0.05],
  [WeaponType.CLAYMORE]: [0, 0.1],
  [WeaponType.POLE]: [0, 0.04],
  [WeaponType.BOW]: [0, 0.05],
  [WeaponType.CATALYST]: [0, 0.1],
};

/** Energy per hit on average: one over the expected number of hits until the chance succeeds */
function energyPerHit([base, step]: [number, number]): number {
  let hits = 0;
  for (let miss = 1, chance = base; miss > 1e-9; chance = Math.min(chance + step, 1)) {
    hits += miss;
    miss *= 1 - chance;
  }
  return 1 / hits;
}

function normalAttackEnergy(weaponType: WeaponType): PassiveDef {
  const amount = energyPerHit(NORMAL_ENERGY[weaponType]);
  return {
    effects: [],
    listeners: [
      {
        on: 'damage',
        run: (event, context) => {
          const { attackType } = event.hit;
          const normal = attackType === 'normal' || attackType === 'charged';
          if (event.member === context.owner && normal && !event.hit.direct) {
            context.energy(amount);
          }
        },
      },
    ],
  };
}

export type BuiltDefs = { defs: CharacterDef[]; warnings: string[] };

/** One definition per member. Expects a setup that passed `validateSetup` */
export function buildDefs(setup: Setup, data: GameData, registry: KitRegistry): BuiltDefs {
  const warnings: string[] = [];
  const builds = setup.team.map((member) => buildMember(member, data));
  const elements = builds.map((build) => build.element);
  const party: Party = {
    elements,
    moonsign: setup.team.filter((m) => registry.characters[m.characterId]?.moonsign).length,
    hexerei: setup.team.filter((m) => registry.characters[m.characterId]?.hexerei).length,
  };
  const resonances = resonancePassives(elements);

  const defs = setup.team.map((member, index) => {
    const { talents, element, sets } = builds[index];
    const character = data.characters[member.characterId];
    const weapon = data.weapons[member.weapon.weaponId];
    const name = character.profile.name;
    const entry = registry.characters[member.characterId];
    if (!entry) {
      throw new Error(`There is no kit for ${name}`);
    }
    const modelled = entry.constellations ?? 6;
    if (member.constellation > modelled) {
      warnings.push(`team[${index}]: constellations above C${modelled} are not modelled`);
    }
    const input = { party };

    const passives: PassiveDef[] = [normalAttackEnergy(character.profile.weaponType)];
    const weaponKit = registry.weapons[weapon.id];
    if (weaponKit) {
      passives.push(weaponKit({ ...input, data: weapon, refinement: member.weapon.refinement }));
    } else {
      warnings.push(`team[${index}].weapon: the passive of ${weapon.name} is not modelled`);
    }
    for (const [setId, pieces] of Object.entries(sets)) {
      const setKit = registry.sets[Number(setId)];
      if (setKit) {
        passives.push(setKit({ ...input, pieces }));
      } else if (pieces >= 2) {
        warnings.push(`team[${index}]: the bonus of artifact set ${setId} is not modelled`);
      }
    }
    passives.push(...resonances[index]);

    const def: CharacterDef = {
      ...combineDefs(
        entry.kit({
          ...input,
          data: character,
          attacks: data.attacks[character.profile.id] ?? { attacks: {}, particles: [] },
          element,
          talents,
          constellation: member.constellation,
          ascension: member.ascension,
        }),
        ...passives
      ),
      element,
    };
    const ids = def.effects.map((effect) => effect.id);
    const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
    if (repeated) {
      throw new Error(`${name} defines the effect ${repeated} twice`);
    }
    return def;
  });
  return { defs, warnings };
}

export function simulateTeam(
  setup: Setup,
  data: GameData,
  registry: KitRegistry
): SimulationResult {
  const errors = validateSetup(setup, data);
  if (errors.length) {
    throw new Error(errors.join('\n'));
  }
  const { defs, warnings } = buildDefs(setup, data, registry);
  const names = setup.team.map((member) => data.characters[member.characterId].profile.name);
  const named = warnings.map((warning) =>
    warning.replace(/^team\[(\d+)\](?:\.weapon)?: /, (_, i: string) => `${names[+i]}: `)
  );
  const result = simulate(setup, data, defs);
  return { ...result, warnings: [...named, ...result.warnings] };
}
