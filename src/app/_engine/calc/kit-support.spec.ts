import { simulate } from './simulate';
import { teamSetup, testData } from './test-data';
import { runTimeline } from './timeline';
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

  it('runs timers and reactions that a listener starts', () => {
    const def: CharacterDef = {
      abilities: [{ id: 'skill', hits: [], effects: [] }],
      effects: [],
      listeners: [
        {
          on: 'ability',
          run: (_, context) => {
            context.later(30, (later) => {
              later.count('gravity', 2.5);
              later.queueReaction('lunar-crystallize', [0], 5);
            });
          },
        },
      ],
    };
    const { log, state } = runTimeline(setup([cast(0, 'skill')]), [def, none]);

    expect(log.filter((e) => e.type === 'reaction').map((e) => e.frame)).toEqual([35]);
    expect(state.members[0].counters['gravity']).toBe(2.5);
  });

  it('adds the chance of extra hits to Lunar-Charged and Moondrift Harmony', () => {
    const chance: CharacterDef = {
      abilities: [],
      effects: [effect('extra', { modifiers: [{ stat: 'extraHitChance', value: 0.33 }] })],
      permanent: ['extra'],
    };
    const damage = (def: CharacterDef, reaction: 'lunar-charged' | 'lunar-crystallize') =>
      simulate(setup([{ frame: 0, type: 'reaction', reaction, contributors: [0] }]), data, [
        def,
        none,
      ]).totalDamage;

    expect(damage(chance, 'lunar-charged')).toBeCloseTo(damage(none, 'lunar-charged') * 1.33, 6);
    expect(damage(chance, 'lunar-crystallize')).toBeCloseTo(
      damage(none, 'lunar-crystallize') * 1.33,
      6
    );
  });
});
