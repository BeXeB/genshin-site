/** Turns a setup into definitions through the kits, and runs it */
import { WeaponType } from '../../_models/enum';
import { buildMember } from './stats/build-stats';
import { GameData, validateSetup } from './setup';
import { simulate } from './simulate';
import { combineDefs } from './combat/timeline';
import { CharacterDef, KitRegistry, Party, PassiveDef, Setup, SimulationResult } from './types';

/**
 * Two Geo members: a shielded character deals 15% more damage and their damage lowers enemy Geo
 * RES by 20%. A shield is not tracked, so this needs the member's `shielded` toggle.
 */
function geoResonance(): PassiveDef {
  return {
    effects: [
      {
        id: 'resonance.geo.dmg',
        appliesTo: 'self',
        modifiers: [{ stat: 'dmgBonus', value: 0.15 }],
      },
      {
        id: 'resonance.geo.shred',
        appliesTo: 'enemy',
        duration: 15 * 60,
        modifiers: [{ stat: 'resReduction', value: 0.2, only: { elements: ['geo'] } }],
      },
    ],
    permanent: ['resonance.geo.dmg'],
    listeners: [
      {
        on: 'damage',
        run: (event, context) => {
          if (event.member === context.owner) {
            context.apply('resonance.geo.shred');
          }
        },
      },
    ],
  };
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
  const party: Party = {
    elements: builds.map((build) => build.element),
    moonsign: setup.team.filter((m) => registry.characters[m.characterId]?.moonsign).length,
    hexerei: setup.team.filter((m) => registry.characters[m.characterId]?.hexerei).length,
  };
  const geo = party.elements.filter((element) => element === 'geo').length;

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
      warnings.push(`${name}: constellations above C${modelled} are not modelled`);
    }
    const input = { party, toggles: member.toggles ?? {} };

    const passives: PassiveDef[] = [normalAttackEnergy(character.profile.weaponType)];
    const weaponKit = registry.weapons[weapon.id];
    if (weaponKit) {
      passives.push(weaponKit({ ...input, data: weapon, refinement: member.weapon.refinement }));
    } else {
      warnings.push(`${name}: the passive of ${weapon.name} is not modelled`);
    }
    for (const [setId, pieces] of Object.entries(sets)) {
      const setKit = registry.sets[Number(setId)];
      if (setKit) {
        passives.push(setKit({ ...input, pieces }));
      } else if (pieces >= 2) {
        warnings.push(`${name}: the bonus of artifact set ${setId} is not modelled`);
      }
    }
    if (geo >= 2 && input.toggles['shielded'] === true) {
      passives.push(geoResonance());
    }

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
  const result = simulate(setup, data, defs);
  return { ...result, warnings: [...warnings, ...result.warnings] };
}
