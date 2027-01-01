import { KITS } from '../../_kits';
import { buildDefs } from './registry';
import { simulate } from './simulate';
import { columbinaSetup, FAVONIUS_WARBOW, illugaSetup, LINNEA, testData } from './test-data';
import { Action, CharacterDef, Element, MemberSetup, Setup } from './types';

const data = testData();

/** A burst that costs 60 and a skill that drops 3 particles of the member's element */
function member(element: Element & 'hydro'): CharacterDef {
  return {
    element,
    abilities: [
      { id: 'skill', frames: { default: 0 }, hits: [], effects: [] },
      { id: 'burst', frames: { default: 0 }, hits: [], effects: [], energyCost: 60 },
    ],
    effects: [],
    listeners: [
      {
        on: 'ability',
        run: (event, context) => {
          if (event.member === context.owner && event.ability === 'skill') {
            context.particles(3, element);
          }
        },
      },
    ],
  };
}

const bystander: CharacterDef = {
  element: 'geo',
  abilities: [{ id: 'burst', frames: { default: 0 }, hits: [], effects: [], energyCost: 60 }],
  effects: [],
};

const setup = (team: MemberSetup[], actions: Action[]): Setup => ({
  team,
  enemy: { level: 100, resistance: {} },
  duration: 600,
  actions,
});

const cast = (ability: string): Action => ({
  type: 'ability',
  member: 0,
  ability,
});
const wait = (frames: number): Action => ({ type: 'wait', frames });

describe('energy', () => {
  it('gives the active member 3 per particle of its element, 80% of 1 to the other off field', () => {
    const team = [
      { ...columbinaSetup(), energy: 0 },
      { ...illugaSetup(), energy: 0 },
    ];
    const { perMember } = simulate(setup(team, [cast('skill')]), data, [
      member('hydro'),
      bystander,
    ]);

    // neither build has Energy Recharge
    expect(perMember[0].energy.received).toBeCloseTo(9, 6);
    expect(perMember[1].energy.received).toBeCloseTo(3 * 0.8, 6);
  });

  it('warns about a burst without enough energy, and empties the bar', () => {
    const team = [{ ...columbinaSetup(), energy: 40 }];
    const result = simulate(setup(team, [cast('burst'), wait(10), cast('skill')]), data, [
      member('hydro'),
    ]);

    expect(result.warnings).toEqual(['actions[0]: member 0 has 40 of 60 energy for the burst']);
    expect(result.perMember[0].energy.end).toBeCloseTo(9, 6);
  });

  it('collects Favonius and normal attack energy, and starts full by default', () => {
    const linnea = {
      ...illugaSetup(),
      characterId: LINNEA,
      artifacts: [],
      weapon: { weaponId: FAVONIUS_WARBOW, level: 90, ascension: 6, refinement: 1 },
    };
    const run = (team: MemberSetup[]) => {
      const rotation = setup(team, [cast('n1')]);
      return simulate(rotation, data, buildDefs(rotation, data, KITS).defs).perMember[0].energy;
    };
    const empty = run([{ ...linnea, energy: 0 }]);

    // 3 neutral particles give 6, times the bow's 161.3% ER, on 60% of the CRITs (24.2% CRIT
    // Rate), and a bow hit averages a bit under 0.2 flat energy
    const favonius = 6 * 1.613 * 0.6 * 0.242;
    expect(empty.received).toBeGreaterThan(favonius);
    expect(empty.received).toBeLessThan(favonius + 0.2);
    expect(run([linnea]).start).toBe(60);
  });
});
