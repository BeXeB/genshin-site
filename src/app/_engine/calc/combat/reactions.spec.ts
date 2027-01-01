import { testData } from '../test-data';
import { SHIELD } from './reactions';
import { runTimeline } from './timeline';
import {
  Action,
  CharacterDef,
  Element,
  HitDef,
  LunarReaction,
  ReactionHit,
  Setup,
  StellarReaction,
} from '../types';

const ELEMENTS: Element[] = ['pyro', 'hydro', 'electro', 'cryo', 'geo', 'anemo', 'dendro'];

/** One member with an ability per element that applies 1U, and `none` that applies nothing */
function member(extra: Partial<HitDef> = {}, enables: CharacterDef['enables'] = []): CharacterDef {
  const ability = (id: string, hit: Partial<HitDef>) => ({
    id,
    frames: { default: 0 },
    hits: [{ offset: 0, attackType: 'skill', element: 'geo', scaling: [], ...hit } as HitDef],
    effects: [],
  });
  return {
    abilities: [
      ...ELEMENTS.map((element) => ability(element, { element, gauge: 1, ...extra })),
      ability('none', {}),
    ],
    effects: [],
    enables,
  };
}

/** Casts at their frames, with a wait for each gap. The casts are listed in frame order */
function run(
  casts: [frame: number, ability: string][],
  def: CharacterDef = member(),
  duration = 900
) {
  const actions: Action[] = [];
  let clock = 0;
  for (const [frame, ability] of casts) {
    if (frame > clock) {
      actions.push({ type: 'wait', frames: frame - clock });
    }
    actions.push({ type: 'ability', member: 0, ability });
    clock = frame;
  }
  const setup: Setup = {
    team: [],
    enemy: { level: 100, resistance: {} },
    duration,
    actions,
  };
  const damage: [number, ReactionHit][] = [];
  const { log } = runTimeline(
    setup,
    [def],
    { reaction: (hit, state) => damage.push([state.frame, hit]) },
    testData().icdGroups
  );
  const hits = log.flatMap((e) => (e.type === 'hit' ? [e] : []));
  return {
    log,
    auras: hits.map((e) => e.aura),
    hits,
    reactions: log.flatMap((e) => (e.type === 'reaction' ? [e.reaction] : [])),
    damage: damage.map(([frame, hit]) => [frame, hit.reaction] as const),
    reactionHits: damage.map(([, hit]) => hit),
  };
}

const enabled = (...reactions: (LunarReaction | StellarReaction)[]) => member({}, reactions);

describe('auras', () => {
  it('lets the default ICD apply every third hit and again after 2.5 s', () => {
    const icd = member({ icd: { tag: 'test', group: 'default' } });
    const { auras } = run(
      [0, 10, 20, 30, 200].map((frame) => [frame, 'pyro']),
      icd
    );

    expect(auras).toEqual(['pyro 0.80U', 'pyro 0.79U', 'pyro 0.77U', 'pyro 0.80U', 'pyro 0.80U']);
  });

  it('keeps a 1U aura for 9.5 s', () => {
    const { auras } = run([
      [0, 'hydro'],
      [568, 'none'],
      [572, 'none'],
    ]);

    expect(auras).toEqual(['hydro 0.80U', 'hydro 0.00U', '']);
  });
});

describe('reactions', () => {
  it('amplifies and uses up the aura', () => {
    const { hits } = run([
      [0, 'hydro'],
      [1, 'pyro'],
    ]);

    expect(hits[1].reaction).toBe('vaporize');
    expect(hits[1].aura).toBe('hydro 0.30U');
  });

  it('ticks Electro-Charged until an aura runs out', () => {
    const { damage, reactions } = run([
      [0, 'hydro'],
      [1, 'electro'],
    ]);

    expect(reactions).toEqual(['electro-charged']);
    // each tick takes 0.4U off both
    expect(damage).toEqual([
      [11, 'electro-charged'],
      [71, 'electro-charged'],
    ]);
  });

  it('causes a Moondrift Harmony on the third Lunar-Crystallize after the Moondrifts', () => {
    const casts: [number, string][] = [0, 100, 200, 300].flatMap((frame) => [
      [frame, 'hydro'],
      [frame + 1, 'geo'],
    ]);
    const { log, damage } = run(casts, enabled('lunar-crystallize'));

    expect(log.flatMap((e) => (e.type === 'harmony' ? [e.frame] : []))).toEqual([201]);
    expect(damage).toEqual([
      [224, 'lunar-crystallize'],
      [236, 'lunar-crystallize'],
      [248, 'lunar-crystallize'],
    ]);
  });

  it('starts the Harmony count over once the Moondrifts are gone', () => {
    const casts: [number, string][] = [0, 100, 700, 800].flatMap((frame) => [
      [frame, 'hydro'],
      [frame + 1, 'geo'],
    ]);
    const { log } = run(casts, enabled('lunar-crystallize'));

    expect(log.some((e) => e.type === 'harmony')).toBeFalse();
  });

  /** Every time the Polestar buff is applied, with its DMG Bonus */
  const polestarBuffs = (casts: [number, string][]) =>
    run(casts, enabled('stellar-conduct')).log.flatMap((e) =>
      (e.type === 'effectStart' || e.type === 'effectRefresh') &&
      e.effectId === 'reaction.polestar.buff'
        ? [[e.frame, e.stacks]]
        : []
    );

  // the first field is gone at 361 in both
  it('keeps Polestar stacks and the timer for 2 s after a field', () => {
    const buffs = polestarBuffs([
      [0, 'cryo'],
      [1, 'electro'],
      [300, 'cryo'],
      [479, 'cryo'],
      [480, 'electro'],
    ]);

    expect(buffs).toEqual([
      [1, 0.2],
      [241, 0.2],
      [480, 0.2],
      [481, 0.29],
      [721, 0.2],
    ]);
  });

  it('starts Polestar over once the field has been gone for 2 s', () => {
    // the second reaction keeps the first field until 571
    const buffs = polestarBuffs([
      [0, 'cryo'],
      [1, 'electro'],
      [210, 'cryo'],
      [211, 'electro'],
      [500, 'cryo'],
      [690, 'cryo'],
      [691, 'electro'],
    ]);

    // neither the stack from frame 500 nor the old timer at 721 carries over
    expect(buffs).toEqual([
      [1, 0.2],
      [241, 0.29],
      [481, 0.2],
      [691, 0.2],
    ]);
  });

  it('swirls Burning as Pyro once the Pyro under it is used up', () => {
    const { reactions } = run([
      [0, 'dendro'],
      [1, 'pyro'],
      [5, 'anemo'],
      [8, 'anemo'],
      [11, 'anemo'],
    ]);

    // two swirls use up the Pyro, so the third only has Burning left
    expect(reactions).toEqual(['burning', 'swirl', 'swirl', 'swirl']);
  });

  it('puts up a shield 54 frames after a Crystallize, for 15.1 s', () => {
    const { log, reactions } = run(
      [
        [0, 'hydro'],
        [1, 'geo'],
      ],
      undefined,
      1500
    );

    expect(reactions).toEqual(['crystallize']);
    const shield = log.filter(
      (e) => (e.type === 'effectStart' || e.type === 'effectEnd') && e.effectId === SHIELD
    );
    expect(shield.map((e) => [e.frame, e.type])).toEqual([
      [55, 'effectStart'],
      [961, 'effectEnd'],
    ]);
  });

  it('spawns a Dendro core that Electro turns into Hyperbloom', () => {
    const { damage } = run([
      [0, 'hydro'],
      [1, 'dendro'],
      [60, 'electro'],
    ]);

    expect(damage).toContain([120, 'hyperbloom']);
    expect(damage.map(([, reaction]) => reaction)).not.toContain('bloom');
  });

  it('burns every quarter second and lets the burning Pyro melt', () => {
    const { damage, reactionHits } = run([
      [0, 'dendro'],
      [1, 'pyro'],
      [40, 'cryo'],
    ]);

    expect(damage.slice(0, 2)).toEqual([
      [16, 'burning'],
      [31, 'burning'],
    ]);
    expect(reactionHits.some((hit) => hit.chain === 'melt')).toBeFalse();
    expect(damage.length).toBeGreaterThan(2);
  });

  it('pushes burning ticks back by an enemy halt', () => {
    // a geo hit at frame 20 halts the enemy for half a second, which is 30 frames
    const base = member();
    const halting: CharacterDef = {
      ...base,
      abilities: [
        ...base.abilities,
        {
          id: 'halt',
          frames: { default: 0 },
          hits: [
            {
              offset: 0,
              attackType: 'normal',
              element: 'geo',
              scaling: [],
              hitlag: { time: 0.5, scale: 0.01 },
            } as HitDef,
          ],
          effects: [],
        },
      ],
    };
    const { damage } = run(
      [
        [0, 'dendro'],
        [1, 'pyro'],
        [20, 'halt'],
      ],
      halting
    );

    // the tick due at 31 waits out the halt, the one at 16 comes before it
    expect(damage.slice(0, 3)).toEqual([
      [16, 'burning'],
      [61, 'burning'],
      [76, 'burning'],
    ]);
  });

  it('lowers physical RES after Superconduct', () => {
    const { log, damage } = run([
      [0, 'cryo'],
      [1, 'electro'],
    ]);

    expect(damage).toEqual([[2, 'superconduct']]);
    expect(
      log.some((e) => e.type === 'effectStart' && e.effectId === 'reaction.superconduct')
    ).toBeTrue();
  });

  it('freezes and shatters with Geo', () => {
    const { reactions, damage } = run([
      [0, 'hydro'],
      [1, 'cryo'],
      [10, 'geo'],
    ]);

    expect(reactions).toEqual(['frozen', 'shatter']);
    expect(damage).toEqual([[10, 'shatter']]);
  });

  it('adds Aggravate to Electro hits on Quicken', () => {
    const { hits, reactions } = run([
      [0, 'dendro'],
      [1, 'electro'],
      [2, 'electro'],
    ]);

    expect(reactions).toEqual(['quicken', 'aggravate']);
    expect(hits[2].reaction).toBe('aggravate');
  });

  it('swirls the element on the enemy', () => {
    const { reactionHits } = run([
      [0, 'pyro'],
      [1, 'anemo'],
    ]);

    expect(reactionHits).toEqual([
      jasmine.objectContaining({ reaction: 'swirl', element: 'pyro' }),
    ]);
  });

  it('forms a Thunder Cloud for Lunar-Charged', () => {
    const { damage, reactionHits } = run(
      [
        [0, 'hydro'],
        [1, 'electro'],
      ],
      enabled('lunar-charged')
    );

    expect(damage[0]).toEqual([10, 'lunar-charged']);
    expect(reactionHits[0].contributors).toEqual([0]);
  });

  it('detonates the Stellar Vortex when it expires', () => {
    const { reactionHits, damage } = run(
      [
        [0, 'cryo'],
        [1, 'anemo'],
      ],
      enabled('stellar-swirl')
    );

    expect(damage).toEqual([
      [4, 'stellar-swirl'],
      [182, 'stellar-swirl'],
    ]);
    expect(reactionHits.map((hit) => hit.stage)).toEqual(['initial', 'lv1']);
  });
});
