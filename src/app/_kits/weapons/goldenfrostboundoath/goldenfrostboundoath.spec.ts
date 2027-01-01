import { combineDefs, runTimeline } from '../../../_engine/calc/combat/timeline';
import { MOONDRIFTS } from '../../../_engine/calc/combat/reactions';
import { Action, CharacterDef, Setup, WeaponKit } from '../../../_engine/calc/types';
import { goldenFrostboundOath } from './goldenfrostboundoath';

/** Causes a Moondrift Harmony, and a `moondrifts` ability that puts Moondrifts on the team */
const harmonist: CharacterDef = {
  abilities: [
    { id: 'harmony', frames: { default: 0 }, hits: [], effects: [] },
    {
      id: 'moondrifts',
      frames: { default: 0 },
      hits: [],
      effects: [{ offset: 0, effectId: MOONDRIFTS }],
    },
  ],
  effects: [],
  listeners: [
    {
      on: 'ability',
      run: (event, context) => {
        if (event.member === context.owner && event.ability === 'harmony') {
          context.harmony([context.owner]);
        }
      },
    },
  ],
};

const wearer = combineDefs(
  harmonist,
  goldenFrostboundOath({ refinement: 1 } as Parameters<WeaponKit>[0])
);

/** The oath buffs that start when the actions run, the first member wears the bow */
function buffs(actions: Action[]) {
  const setup: Setup = {
    team: [],
    enemy: { level: 100, resistance: {} },
    duration: 100,
    actions,
  };
  return runTimeline(setup, [wearer, harmonist]).log.flatMap((e) =>
    e.type === 'effectStart' && e.effectId.startsWith('oath.') && e.effectId !== 'oath.def'
      ? [[e.frame, e.effectId]]
      : []
  );
}

const harmony = (member: number): Action => ({ type: 'ability', member, ability: 'harmony' });
const moondrifts: Action = { type: 'ability', member: 0, ability: 'moondrifts' };

/** Every frame the others' share is put on or refreshed, in a timeline of `duration` frames */
function othersFrames(actions: Action[], duration: number) {
  const setup: Setup = {
    team: [],
    enemy: { level: 100, resistance: {} },
    duration,
    actions,
  };
  return runTimeline(setup, [wearer, harmonist]).log.flatMap((e) =>
    (e.type === 'effectStart' || e.type === 'effectRefresh') && e.effectId === 'oath.others'
      ? [e.frame]
      : []
  );
}

describe('goldenFrostboundOath', () => {
  it('buffs the wearer on a Harmony, and the others only while Moondrifts are on the field', () => {
    expect(buffs([moondrifts, harmony(0)])).toEqual([
      [23, 'oath.self'],
      [23, 'oath.others'],
    ]);
    expect(buffs([harmony(0)])).toEqual([[23, 'oath.self']]);
  });

  it('triggers from a Harmony of the wearer only', () => {
    expect(buffs([moondrifts, harmony(1)])).toEqual([]);
  });

  it('rechecks for Moondrifts every second while Favor lasts', () => {
    expect(othersFrames([moondrifts, harmony(0)], 600)).toEqual([23, 83, 143, 203, 263, 323, 383]);
  });
});
