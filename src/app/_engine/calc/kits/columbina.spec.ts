import { buildDefs } from '../registry';
import { simulate } from '../simulate';
import { columbinaSetup, illugaSetup, testData } from '../test-data';
import { Action, CharacterDef, Setup } from '../types';
import { KITS } from './index';

describe('Columbina', () => {
  const data = testData();

  // a second member whose Geo hits cause Lunar-Crystallize on Columbina's Hydro
  const geo: CharacterDef = {
    abilities: [
      {
        id: 'geo',
        hits: [{ offset: 0, attackType: 'skill', element: 'geo', gauge: 1, scaling: [] }],
        effects: [],
      },
    ],
    effects: [],
  };
  const react = (frame: number): Action => ({ frame, type: 'ability', member: 1, ability: 'geo' });

  function run(actions: Action[], constellation = 0) {
    const setup: Setup = {
      team: [{ ...columbinaSetup(), constellation }, illugaSetup()],
      enemy: { level: 100, resistance: {} },
      duration: 1500,
      actions,
    };
    const { defs, warnings } = buildDefs(setup, data, KITS);
    return { events: simulate(setup, data, [defs[0], geo]).events, warnings };
  }

  const skill: Action = { frame: 0, type: 'ability', member: 0, ability: 'skill' };
  const swap: Action = { frame: 25, type: 'swap', member: 1 };

  it('fills gravity into Gravity Interference while Lunar reactions keep coming', () => {
    const { events } = run([skill, swap, ...[30, 130, 230, 330].map(react)]);
    const interferences = events.filter((e) => e.label === 'columbina.interference');

    // gathering starts at frame 30, 60 gravity takes 360 frames, the hit lands 43 later
    expect(interferences.map((e) => e.frame)).toEqual([433]);
  });

  it('stops filling 2 s after the last Lunar reaction', () => {
    const { events } = run([skill, swap, react(30)]);

    expect(events.some((e) => e.label === 'columbina.interference')).toBeFalse();
  });

  it('warns about constellations it does not model', () => {
    expect(run([], 2).warnings).toContain('Columbina: constellations above C0 are not modelled');
  });
});
