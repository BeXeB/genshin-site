import { hitDamage, reactionDamage, Resolve } from './damage';
import { reactionLevelBase } from './formulas';
import { simulate } from '../simulate';
import { StatResolver, StatSource } from './stats';
import { teamSetup, testData } from '../test-data';
import { CharacterDef, Element, HitDef, Modifier, Setup, Stat } from '../types';

const stats = (values: Partial<Record<Stat, number>>): Modifier[] =>
  Object.entries(values).map(([stat, value]) => ({ stat: stat as Stat, value }));

/** Members with only the given stats, plus enemy debuffs */
function resolve(members: Modifier[][], debuffs: Modifier[] = []): Resolve {
  const sources: StatSource[] = [
    ...members.map((modifiers, owner): StatSource => ({
      owner,
      target: 'self',
      modifiers,
      stacks: 1,
    })),
    { owner: 0, target: 'enemy', modifiers: debuffs, stacks: 1 },
  ];
  return (hit) => new StatResolver(sources, 0, hit);
}

const hit = (element: Element, extra: Partial<HitDef> = {}): HitDef => ({
  offset: 0,
  attackType: 'skill',
  element,
  scaling: [{ stat: 'atk', multiplier: 6.19 }],
  ...extra,
});

const enemy = { level: 100, resistance: {} };

describe('hitDamage', () => {
  it('reproduces the wiki sample calculation (Mona vaporize, 52246.50)', () => {
    const mona = stats({ baseAtk: 1500, em: 150, cr: 1, cd: 0.8, dmgBonus: 0.92 });
    const shred: Modifier[] = [
      { stat: 'resReduction', value: 0.4, only: { elements: ['hydro'] } },
      { stat: 'defReduction', value: 0.23 },
    ];
    const damage = hitDamage(0, 70, hit('hydro'), 'vaporize', resolve([mona], shred), {
      level: 75,
      resistance: {},
    });

    expect(damage.expected).toBeCloseTo(52246.5, 0);
    expect(damage.crit).toBeCloseTo(damage.nonCrit * 1.8, 6);
  });

  it('ignores DEF and the DMG Bonus for a direct Lunar hit', () => {
    const member = stats({ baseAtk: 1000, dmgBonus: 1 });
    const direct = hit('geo', {
      scaling: [{ stat: 'atk', multiplier: 1 }],
      direct: 'lunar-crystallize',
    });
    const damage = hitDamage(0, 90, direct, undefined, resolve([member]), enemy);

    expect(damage.nonCrit).toBeCloseTo(1000 * 1.6 * 0.9, 6);
  });
});

describe('reactionDamage', () => {
  it('ranks Lunar contributors by damage and weights them', () => {
    const { shares } = reactionDamage(
      { reaction: 'lunar-charged', contributors: [0, 1] },
      [90, 90],
      resolve([[], stats({ reactionBonus: 1 })]),
      enemy
    );
    const base = 3 * reactionLevelBase(90) * 0.9;

    expect(shares.map((s) => s.member)).toEqual([1, 0]);
    expect(shares[0].damage.nonCrit).toBeCloseTo(base * 2 * 0.6, 4);
    expect(shares[1].damage.nonCrit).toBeCloseTo(base * 0.3, 4);
  });

  it('counts as a CRIT when the highest contribution does', () => {
    // as multiples of the base: 2 or 3 on a CRIT, and 1 or 2.5 on a CRIT
    const { critRate } = reactionDamage(
      { reaction: 'lunar-charged', contributors: [0, 1] },
      [90, 90],
      resolve([stats({ reactionBonus: 1, cr: 0.2, cd: 0.5 }), stats({ cr: 0.7, cd: 1.5 })]),
      enemy
    );

    expect(critRate).toBeCloseTo(0.2 + 0.8 * 0.7, 6);
  });
});

describe('simulate', () => {
  const data = testData();
  const scaled: HitDef = {
    offset: 0,
    attackType: 'skill',
    element: 'geo',
    scaling: [
      { stat: 'em', multiplier: 1 },
      { stat: 'def', multiplier: 1 },
    ],
  };
  const illuga: CharacterDef = {
    abilities: [
      { id: 'skill', frames: { default: 0 }, hits: [scaled], effects: [] },
      {
        id: 'burst',
        frames: { default: 0 },
        hits: [],
        effects: [
          { offset: 0, effectId: 'snapshot' },
          { offset: 0, effectId: 'live' },
        ],
      },
      { id: 'em', frames: { default: 0 }, hits: [], effects: [{ offset: 0, effectId: 'em' }] },
      {
        id: 'shred',
        frames: { default: 0 },
        hits: [],
        effects: [{ offset: 0, effectId: 'shred' }],
      },
    ],
    effects: [
      {
        id: 'snapshot',
        appliesTo: 'self',
        modifiers: [{ stat: 'flatDmg', value: { fromStat: 'em', ratio: 1 }, snapshot: true }],
      },
      {
        id: 'live',
        appliesTo: 'self',
        modifiers: [{ stat: 'flatDmg', value: { fromStat: 'em', ratio: 1 } }],
      },
      { id: 'em', appliesTo: 'team', modifiers: [{ stat: 'em', value: 100 }] },
      { id: 'shred', appliesTo: 'enemy', modifiers: [{ stat: 'resReduction', value: 0.2 }] },
    ],
  };
  const columbina: CharacterDef = { abilities: [], effects: [] };

  function setupWith(...abilities: string[]): Setup {
    return {
      ...teamSetup(),
      duration: 120,
      actions: abilities.flatMap((ability, i): Setup['actions'] => [
        ...(i > 0 ? [{ type: 'wait' as const, frames: 1 }] : []),
        { type: 'ability', member: 0, ability },
      ]),
    };
  }

  // Illuga's build: EM 356.142, DEF 813.566, CRIT 15% / 50%, level 90 against level 100
  const EM = 356.142;
  const BASE = EM + 813.566;
  const DEF_AND_RES = (190 / 390) * 0.9;

  it('calculates a hit from the build and totals it up', () => {
    const result = simulate(setupWith('skill'), data, [illuga, columbina]);
    const [damage] = result.events[0].damage;

    expect(damage.nonCrit).toBeCloseTo(BASE * DEF_AND_RES, 0);
    expect(damage.expected).toBeCloseTo(BASE * DEF_AND_RES * 1.075, 0);
    expect(result.totalDamage).toBe(damage.expected);
    expect(result.dps).toBeCloseTo(damage.expected / 2, 6);
    expect(result.perMember.map((m) => m.share)).toEqual([1, 0]);
  });

  it('keeps snapshot values, follows live ones and applies enemy debuffs', () => {
    const result = simulate(setupWith('burst', 'em', 'shred', 'skill'), data, [illuga, columbina]);
    const [event] = result.events;
    const flat = EM + (EM + 100);

    expect(event.damage[0].nonCrit).toBeCloseTo(
      (BASE + 100 + flat) * (190 / 390) * (1 + 0.1 / 2),
      0
    );
    expect(event.activeEffects).toEqual(['snapshot', 'live', 'em', 'shred']);
  });

  it('refuses modifiers that would do nothing', () => {
    const broken = (stat: Stat): CharacterDef => ({
      abilities: [],
      effects: [{ id: 'x', appliesTo: 'team', modifiers: [{ stat, value: 1 }] }],
    });
    const run = (stat: Stat) => () => simulate(setupWith(), data, [broken(stat), columbina]);

    expect(run('atk')).toThrowError(/percent or flat/);
    expect(run('resReduction')).toThrowError(/cannot apply to team/);
  });
});
