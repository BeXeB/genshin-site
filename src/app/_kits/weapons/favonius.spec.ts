import { combineDefs, runTimeline, TimelineHooks } from '../../_engine/calc/combat/timeline';
import { testData } from '../../_engine/calc/test-data';
import { Action, CharacterDef, Element, HitDef, Setup, WeaponKit } from '../../_engine/calc/types';
import { favonius } from './favonius';

/** Abilities that hit once: without an element, or applying 1U of Hydro or Geo */
function member(): CharacterDef {
  const ability = (id: string, element: Element) => ({
    id,
    frames: { default: 0 },
    hits: [{ offset: 0, attackType: 'normal', element, scaling: [], gauge: 1 } as HitDef],
    effects: [],
  });
  return {
    enables: ['lunar-crystallize'],
    abilities: [ability('hit', 'physical'), ability('hydro', 'hydro'), ability('geo', 'geo')],
    effects: [],
  };
}

const wielder = (refinement: number) =>
  combineDefs(member(), favonius({ refinement } as Parameters<WeaponKit>[0]));

/** The energy the first member gets on the field, 2 per neutral particle */
function energy(
  defs: CharacterDef[],
  casts: [frame: number, member: number, ability: string][],
  hooks: TimelineHooks,
  swapTo?: number
): number {
  const actions: Action[] = [];
  if (swapTo !== undefined) {
    actions.push({ type: 'swap', member: swapTo });
  }
  let clock = 0;
  for (const [frame, m, ability] of casts) {
    if (frame > clock) {
      actions.push({ type: 'wait', frames: frame - clock });
    }
    actions.push({ type: 'ability', member: m, ability });
    clock = frame;
  }
  const setup: Setup = {
    team: [],
    enemy: { level: 100, resistance: {} },
    duration: 1000,
    actions,
  };
  return runTimeline(setup, defs, hooks, testData().icdGroups).state.members[0].received;
}

describe('favonius', () => {
  it('averages over the CRIT rate and the weapon chance, until it procs', () => {
    const half = { hit: () => 0.5 };

    // R1 procs on 60% of the CRITs, so 30% of the hits
    expect(energy([wielder(1)], [[0, 0, 'hit']], half)).toBeCloseTo(6 * 0.3, 6);
    expect(
      energy(
        [wielder(1)],
        [
          [0, 0, 'hit'],
          [10, 0, 'hit'],
        ],
        half
      )
    ).toBeCloseTo(6 * (1 - 0.7 * 0.7), 6);
  });

  it('works like a plain cooldown when a proc is certain', () => {
    const casts: [number, number, string][] = [0, 10, 359, 360].map((f) => [f, 0, 'hit']);

    expect(energy([wielder(5)], casts, { hit: () => 1.5 })).toBeCloseTo(12, 6);
  });

  it('needs the wearer on the field', () => {
    const team = [wielder(5), member()];

    expect(energy(team, [[0, 0, 'hit']], { hit: () => 1 }, 1)).toBe(0);
  });

  it('procs from the reaction damage the wearer triggered', () => {
    const onlyReactionsCrit = { hit: () => 0, reaction: () => 1 };
    // the third Lunar-Crystallize after the Moondrifts appear causes a Harmony
    const run = (hydro: number, geo: number) =>
      energy(
        [wielder(5), member()],
        [0, 100, 200].flatMap((frame): [number, number, string][] => [
          [frame, hydro, 'hydro'],
          [frame + 1, geo, 'geo'],
        ]),
        onlyReactionsCrit
      );

    expect(run(1, 0)).toBeCloseTo(6, 6);
    expect(run(0, 1)).toBe(0);
  });
});
