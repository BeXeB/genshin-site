import { combineDefs, runTimeline, LogEntry } from './timeline';
import { Action, CharacterDef, EffectDef, Frame, HitDef, PassiveDef, Setup } from '../types';

const hit = (offset: Frame, extra: Partial<HitDef> = {}): HitDef => ({
  offset,
  attackType: 'skill',
  element: 'geo',
  scaling: [],
  ...extra,
});

const buff = (id: string, extra: Partial<EffectDef> = {}): EffectDef => ({
  id,
  appliesTo: 'team',
  duration: 100,
  modifiers: [{ stat: 'dmgBonus', value: 0.1 }],
  ...extra,
});

const member = (extra: Partial<CharacterDef> = {}): CharacterDef => ({
  abilities: [],
  effects: [],
  ...extra,
});

function run(defs: CharacterDef[], actions: Action[], duration = 1000) {
  const setup: Setup = {
    team: [],
    enemy: { level: 100, resistance: {} },
    actions,
    duration,
  };
  return runTimeline(setup, defs);
}

const cast = (frame: Frame, ability: string, m = 0): Action => ({
  frame,
  type: 'ability',
  member: m,
  ability,
});

function entries<T extends LogEntry['type']>(log: LogEntry[], type: T) {
  return log.filter((e): e is Extract<LogEntry, { type: T }> => e.type === type);
}

const hits = (log: LogEntry[]) => entries(log, 'hit').map((e) => [e.frame, e.label, e.effects]);

describe('runTimeline', () => {
  it('keeps an effect until its end frame', () => {
    const def = member({
      abilities: [
        { id: 'buff', hits: [], effects: [{ offset: 0, effectId: 'up' }] },
        { id: 'attack', hits: [hit(0)], effects: [] },
      ],
      effects: [buff('up')],
    });
    const { log } = run([def], [cast(0, 'buff'), cast(99, 'attack'), cast(100, 'attack')]);

    expect(hits(log)).toEqual([
      [99, 'attack', ['up']],
      [100, 'attack', []],
    ]);
  });

  it('uses charges on matching hits only and lets listeners react to the end', () => {
    const def = member({
      abilities: [
        {
          id: 'burst',
          hits: [],
          effects: [
            { offset: 0, effectId: 'song' },
            { offset: 0, effectId: 'linked' },
          ],
        },
        { id: 'geo', hits: [hit(0)], effects: [] },
        { id: 'physical', hits: [hit(0, { element: 'physical' })], effects: [] },
      ],
      effects: [
        buff('song', {
          charges: 2,
          modifiers: [{ stat: 'flatDmg', value: 1, only: { elements: ['geo'] } }],
        }),
        buff('linked'),
      ],
      listeners: [
        {
          on: 'effectEnd',
          run: (event, context) => {
            if (event.effectId === 'song') {
              context.remove('linked');
            }
          },
        },
      ],
    });
    const { log, state } = run(
      [def],
      [cast(0, 'burst'), cast(1, 'physical'), cast(2, 'geo'), cast(3, 'geo'), cast(4, 'geo')]
    );

    expect(entries(log, 'chargeUsed').map((e) => [e.frame, e.left])).toEqual([
      [2, 1],
      [3, 0],
    ]);
    expect(entries(log, 'effectEnd').map((e) => [e.frame, e.effectId, e.reason])).toEqual([
      [3, 'song', 'charges'],
      [3, 'linked', 'removed'],
    ]);
    expect(state.effects).toEqual([]);
  });

  it('replaces the hits of a summon that is cast again', () => {
    const def = member({
      abilities: [{ id: 'skill', hits: [], effects: [{ offset: 0, effectId: 'summon' }] }],
      effects: [buff('summon', { modifiers: [], hits: [hit(30), hit(60)] })],
    });
    const { log } = run([def], [cast(0, 'skill'), cast(40, 'skill')]);

    expect(entries(log, 'hit').map((e) => e.frame)).toEqual([30, 70, 100]);
  });

  it('loses on-field hits on a swap and picks the stance version of an ability', () => {
    const def = member({
      abilities: [
        { id: 'n1', hits: [hit(20, { onFieldOnly: true })], effects: [] },
        { id: 'n1', requires: 'stance', hits: [hit(0), hit(0)], effects: [] },
        { id: 'skill', hits: [], effects: [{ offset: 0, effectId: 'stance' }] },
      ],
      effects: [buff('stance', { appliesTo: 'self' })],
    });
    const { log } = run(
      [def, member()],
      [cast(0, 'n1'), { frame: 10, type: 'swap', member: 1 }, cast(20, 'skill', 0)]
    );
    expect(entries(log, 'hitLost').map((e) => [e.frame, e.label])).toEqual([[10, 'n1']]);
    expect(entries(log, 'hit')).toEqual([]);

    const stance = run([def], [cast(0, 'skill'), cast(1, 'n1')]);
    expect(entries(stance.log, 'hit').map((e) => e.label)).toEqual(['n1 #1', 'n1 #2']);
  });

  it('runs listeners of passives, with cooldowns, counters and queued hits', () => {
    const character = member({
      abilities: [{ id: 'attack', hits: [hit(0)], effects: [] }],
    });
    const set: PassiveDef = {
      effects: [buff('proc', { duration: 500 })],
      listeners: [
        {
          on: 'damage',
          run: (event, context) => {
            if (event.hit.attackType !== 'skill') {
              return;
            }
            if (context.offCooldown('proc', 100)) {
              context.apply('proc');
            }
            if (context.count('hits') === 2) {
              context.queueHit(hit(0, { attackType: 'other' }), 5, 'bonus');
            }
          },
        },
      ],
    };
    const { log } = run(
      [combineDefs(character, set)],
      [cast(0, 'attack'), cast(50, 'attack'), cast(100, 'attack')]
    );

    // the hit that triggers the buff does not get it
    expect(hits(log)).toEqual([
      [0, 'attack', []],
      [50, 'attack', ['proc']],
      [55, 'bonus', ['proc']],
      [100, 'attack', ['proc']],
    ]);
    expect(entries(log, 'effectStart').length).toBe(1);
    expect(entries(log, 'effectRefresh').map((e) => e.frame)).toEqual([100]);
  });

  it('warns about actions that come too early and hits past the duration', () => {
    const def = member({
      abilities: [
        { id: 'burst', hits: [hit(500)], effects: [], frames: { default: 60, swap: 40 } },
      ],
    });
    const { warnings } = run(
      [def, member()],
      [cast(0, 'burst'), { frame: 30, type: 'swap', member: 1 }],
      400
    );

    expect(warnings).toEqual([
      'actions[1]: swap comes 30 frames after burst, which needs 40',
      'Hits after the duration, not counted: 1',
    ]);
    expect(() => run([def], [cast(0, 'n1')])).toThrowError(/cannot use 'n1'/);
  });
});
