import { simulate } from './simulate';
import { teamSetup, testData } from './test-data';
import { runTimeline } from './combat/timeline';
import { Action, CharacterDef, EffectDef, HitDef, Setup } from './types';

const hit = (extra: Partial<HitDef> = {}): HitDef => ({
  offset: 0,
  attackType: 'skill',
  element: 'geo',
  scaling: [{ stat: 'em', multiplier: 1 }],
  ...extra,
});

const effect = (id: string, extra: Partial<EffectDef> = {}): EffectDef => ({
  id,
  appliesTo: 'self',
  modifiers: [{ stat: 'dmgBonus', value: 1 }],
  ...extra,
});

const none: CharacterDef = { abilities: [], effects: [] };

function setup(actions: Action[], duration = 600): Setup {
  return { ...teamSetup(), duration, actions };
}

const cast = (frame: number, ability: string): Action => ({
  frame,
  type: 'ability',
  member: 0,
  ability,
});

describe('kit support in the engine', () => {
  const data = testData();

  it('boosts only the hit with the matching tag', () => {
    const def: CharacterDef = {
      abilities: [{ id: 'skill', hits: [hit(), hit({ tag: 'second' })], effects: [] }],
      effects: [
        effect('x', { modifiers: [{ stat: 'dmgBonus', value: 1, only: { tags: ['second'] } }] }),
      ],
      permanent: ['x'],
    };
    const [first, second] = simulate(setup([cast(0, 'skill')]), data, [def, none]).events;

    expect(second.damage[0].nonCrit).toBeCloseTo(first.damage[0].nonCrit * 2, 6);
  });

  it('tells listeners a CRIT chance of at most 100%', () => {
    const chances: number[] = [];
    const def: CharacterDef = {
      abilities: [{ id: 'skill', hits: [hit()], effects: [] }],
      effects: [effect('sure', { modifiers: [{ stat: 'cr', value: 2 }] })],
      permanent: ['sure'],
      listeners: [{ on: 'damage', run: (event) => chances.push(event.critRate) }],
    };
    simulate(setup([cast(0, 'skill')]), data, [def, none]);

    expect(chances).toEqual([1]);
  });

  it('reads the kind of an ability, not its id', () => {
    const def: CharacterDef = {
      abilities: [
        { id: 'strike', kind: 'skill', hits: [hit()], effects: [] },
        { id: 'skillful', hits: [hit()], effects: [] },
        { id: 'nova', kind: 'burst', hits: [hit()], effects: [] },
      ],
      effects: [effect('mark', { duration: 600 })],
      listeners: [
        {
          on: 'ability',
          run: (event, context) => {
            if (event.member === context.owner && event.kind === 'skill') {
              context.apply('mark');
            }
          },
        },
      ],
    };
    const markedBy = (ability: string) =>
      simulate(setup([cast(0, ability)]), data, [def, none]).events[0].activeEffects;

    expect(markedBy('strike')).toContain('mark');
    expect(markedBy('skillful')).not.toContain('mark');
    expect(markedBy('nova')).not.toContain('mark');
  });

  it('counts an off-field effect only while the member is off the field', () => {
    const def: CharacterDef = {
      abilities: [{ id: 'summon', hits: [], effects: [{ offset: 0, effectId: 'lumi' }] }],
      effects: [
        effect('buff', { appliesTo: 'offField' }),
        effect('lumi', { modifiers: [], hits: [hit({ offset: 10 }), hit({ offset: 30 })] }),
      ],
      permanent: ['buff'],
    };
    const result = simulate(
      setup([cast(0, 'summon'), { frame: 20, type: 'swap', member: 1 }]),
      data,
      [def, none]
    );

    expect(result.events.map((e) => e.activeEffects)).toEqual([[], ['buff']]);
  });

  it('runs timers and Harmonies that a listener starts', () => {
    const def: CharacterDef = {
      abilities: [{ id: 'skill', hits: [], effects: [] }],
      effects: [],
      listeners: [
        {
          on: 'ability',
          run: (_, context) => {
            context.later(30, (later) => {
              later.count('gravity', 2.5);
              later.harmony([0]);
            });
          },
        },
      ],
    };
    const { log, state } = runTimeline(setup([cast(0, 'skill')]), [def, none]);

    expect(log.filter((e) => e.type === 'harmony').map((e) => e.frame)).toEqual([30]);
    expect(state.members[0].counters['gravity']).toBe(2.5);
  });

  it('deals a Moondrift Harmony as three hits, plus the chance of extra ones', () => {
    const harmony: CharacterDef = {
      abilities: [{ id: 'skill', hits: [], effects: [] }],
      effects: [effect('extra', { modifiers: [{ stat: 'extraHitChance', value: 0.33 }] })],
      listeners: [{ on: 'ability', run: (_, context) => context.harmony([0]) }],
    };
    const run = (def: CharacterDef) => simulate(setup([cast(0, 'skill')]), data, [def, none]);
    const plain = run(harmony);

    expect(plain.events.map((e) => [e.frame, e.label])).toEqual([
      [23, 'lunar-crystallize'],
      [35, 'lunar-crystallize'],
      [47, 'lunar-crystallize'],
    ]);
    expect(run({ ...harmony, permanent: ['extra'] }).totalDamage).toBeCloseTo(
      plain.totalDamage * 1.33,
      6
    );
  });

  it('gives Lunar-Charged the chance of extra hits too', () => {
    const charged: CharacterDef = {
      abilities: [
        { id: 'hydro', hits: [hit({ element: 'hydro', gauge: 1 })], effects: [] },
        { id: 'electro', hits: [hit({ element: 'electro', gauge: 1 })], effects: [] },
      ],
      effects: [effect('extra', { modifiers: [{ stat: 'extraHitChance', value: 0.33 }] })],
      enables: ['lunar-charged'],
    };
    const run = (def: CharacterDef) =>
      simulate(setup([cast(0, 'hydro'), cast(100, 'electro')]), data, [def, none]);
    const lunarCharged = (def: CharacterDef) =>
      run(def).events.find((e) => e.label === 'lunar-charged');
    const plain = lunarCharged(charged);
    const boosted = lunarCharged({ ...charged, permanent: ['extra'] });

    expect(plain).toBeDefined();
    expect(boosted!.damage[0].nonCrit).toBeCloseTo(plain!.damage[0].nonCrit * 1.33, 6);
  });
});
