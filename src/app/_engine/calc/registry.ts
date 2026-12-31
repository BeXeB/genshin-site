/** Turns a setup into definitions through the kits, and runs it */
import { buildMember } from './build-stats';
import { GameData, validateSetup } from './setup';
import { simulate } from './simulate';
import { combineDefs } from './timeline';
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
    const input = { party, toggles: member.toggles ?? {} };

    const passives: PassiveDef[] = [];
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

    const def = combineDefs(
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
    );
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
