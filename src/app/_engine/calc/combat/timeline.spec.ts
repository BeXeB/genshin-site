import { combineDefs, runTimeline, LogEntry } from './timeline';
import { SHIELD } from './reactions';
import { testData } from '../test-data';
import {
  Action,
  CharacterDef,
  EffectDef,
  Frame,
  HitDef,
  ListenerContext,
  PassiveDef,
  Setup,
} from '../types';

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

const cast = (ability: string, m = 0): Action => ({
  type: 'ability',
  member: m,
  ability,
});

const swap = (member: number): Action => ({ type: 'swap', member });

const wait = (frames: number): Action => ({ type: 'wait', frames });

const dash = (m = 0): Action => ({ type: 'dash', member: m });

function entries<T extends LogEntry['type']>(log: LogEntry[], type: T) {
  return log.filter((e): e is Extract<LogEntry, { type: T }> => e.type === type);
}

const hits = (log: LogEntry[]) => entries(log, 'hit').map((e) => [e.frame, e.label, e.effects]);

describe('runTimeline', () => {
  it('keeps an effect until its end frame', () => {
    const def = member({
      abilities: [
        { id: 'buff', frames: { default: 0 }, hits: [], effects: [{ offset: 0, effectId: 'up' }] },
        { id: 'attack', frames: { default: 0 }, hits: [hit(0)], effects: [] },
      ],
      effects: [buff('up')],
    });
    const { log } = run([def], [cast('buff'), wait(99), cast('attack'), wait(1), cast('attack')]);

    expect(hits(log)).toEqual([
      [99, 'attack', ['up']],
      [100, 'attack', []],
    ]);
  });

  it('never shortens a shield that is still up when a shorter one is put up', () => {
    const def = member({
      abilities: [
        { id: 'long', frames: { default: 0 }, hits: [], effects: [] },
        { id: 'short', frames: { default: 0 }, hits: [], effects: [] },
      ],
      listeners: [
        {
          on: 'ability',
          run: (event, context) => {
            if (event.ability === 'long') {
              context.shield(900);
            } else if (event.ability === 'short') {
              context.shield(480);
            }
          },
        },
      ],
    });
    const { log } = run([def], [cast('long'), wait(100), cast('short')]);

    expect(
      entries(log, 'effectEnd')
        .filter((e) => e.effectId === SHIELD)
        .map((e) => [e.frame, e.reason])
    ).toEqual([[900, 'expired']]);
  });

  it('uses charges on matching hits only and lets listeners react to the end', () => {
    const def = member({
      abilities: [
        {
          id: 'burst',
          frames: { default: 0 },
          hits: [],
          effects: [
            { offset: 0, effectId: 'song' },
            { offset: 0, effectId: 'linked' },
          ],
        },
        { id: 'geo', frames: { default: 0 }, hits: [hit(0)], effects: [] },
        {
          id: 'physical',
          frames: { default: 0 },
          hits: [hit(0, { element: 'physical' })],
          effects: [],
        },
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
      [
        cast('burst'),
        wait(1),
        cast('physical'),
        wait(1),
        cast('geo'),
        wait(1),
        cast('geo'),
        wait(1),
        cast('geo'),
      ]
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
      abilities: [
        {
          id: 'skill',
          frames: { default: 0 },
          hits: [],
          effects: [{ offset: 0, effectId: 'summon' }],
        },
      ],
      effects: [buff('summon', { modifiers: [], hits: [hit(30), hit(60)] })],
    });
    const { log } = run([def], [cast('skill'), wait(40), cast('skill')]);

    expect(entries(log, 'hit').map((e) => e.frame)).toEqual([30, 70, 100]);
  });

  it('loses on-field hits on a swap and picks the stance version of an ability', () => {
    const def = member({
      abilities: [
        { id: 'n1', frames: { default: 0 }, hits: [hit(20, { onFieldOnly: true })], effects: [] },
        {
          id: 'n1',
          frames: { default: 0 },
          requires: 'stance',
          hits: [hit(0), hit(0)],
          effects: [],
        },
        {
          id: 'skill',
          frames: { default: 0 },
          hits: [],
          effects: [{ offset: 0, effectId: 'stance' }],
        },
      ],
      effects: [buff('stance', { appliesTo: 'self' })],
    });
    const { log } = run(
      [def, member()],
      [cast('n1'), wait(10), swap(1), wait(10), cast('skill', 0)]
    );
    expect(entries(log, 'hitLost').map((e) => [e.frame, e.label])).toEqual([[10, 'n1']]);
    expect(entries(log, 'hit')).toEqual([]);

    const stance = run([def], [cast('skill'), wait(1), cast('n1')]);
    expect(entries(stance.log, 'hit').map((e) => e.label)).toEqual(['n1 #1', 'n1 #2']);
  });

  it('runs listeners of passives, with cooldowns, counters and queued hits', () => {
    const character = member({
      abilities: [{ id: 'attack', frames: { default: 0 }, hits: [hit(0)], effects: [] }],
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
      [cast('attack'), wait(50), cast('attack'), wait(50), cast('attack')]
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

  it('starts an action after the cancel frames of the last cast', () => {
    const def = member({
      abilities: [
        { id: 'burst', hits: [hit(500)], effects: [], frames: { default: 60, swap: 40 } },
        { id: 'attack', frames: { default: 20 }, hits: [hit(0)], effects: [] },
      ],
    });
    const swapped = run([def, member()], [cast('burst'), swap(1)], 400);
    expect(entries(swapped.log, 'swap').map((e) => e.frame)).toEqual([40]);
    expect(swapped.warnings).toEqual(['Hits after the duration, not counted: 1']);

    const { log } = run([def], [cast('attack'), cast('attack')]);
    expect(hits(log).map((h) => h[0])).toEqual([0, 20]);
  });

  it('shortens only normal attack cancel frames with attack speed', () => {
    const def = member({
      abilities: [
        { id: 'n1', kind: 'normal', frames: { default: 100 }, hits: [hit(0)], effects: [] },
        { id: 'skill', kind: 'skill', frames: { default: 100 }, hits: [hit(0)], effects: [] },
      ],
    });
    const setup: Setup = {
      team: [],
      enemy: { level: 100, resistance: {} },
      actions: [cast('n1'), cast('n1'), cast('skill'), cast('skill')],
      duration: 1000,
    };
    const { log } = runTimeline(setup, [def], { attackSpeed: () => 0.6 });
    expect(hits(log).map((h) => h[0])).toEqual([0, 65, 130, 230]);
  });

  it('skips actions that start after the duration', () => {
    const def = member({
      abilities: [{ id: 'attack', frames: { default: 0 }, hits: [hit(0)], effects: [] }],
    });
    const { log, warnings } = run([def], [cast('attack'), wait(500), cast('attack')], 400);

    expect(hits(log)).toEqual([[0, 'attack', []]]);
    expect(warnings).toEqual(['actions[2]: starts after the duration, not counted']);
    expect(() => run([def], [cast('n1')])).toThrowError(/cannot use 'n1'/);
  });

  it('does not count a hit that lands after the duration during a wait', () => {
    const def = member({
      abilities: [{ id: 'attack', frames: { default: 0 }, hits: [hit(120)], effects: [] }],
    });
    const { log, warnings } = run([def], [cast('attack'), wait(200)], 100);

    expect(hits(log)).toEqual([]);
    expect(warnings).toEqual(['Hits after the duration, not counted: 1']);
  });

  it('starts nothing for a hitlag others effect with no other member to hold it', () => {
    const def = member({
      abilities: [
        {
          id: 'buff',
          frames: { default: 0 },
          hits: [],
          effects: [{ offset: 0, effectId: 'up' }],
        },
      ],
      effects: [buff('up', { appliesTo: 'others', hitlag: true })],
    });
    const { log } = run([def], [cast('buff')]);

    expect(entries(log, 'effectStart')).toEqual([]);
  });

  describe('without a duration', () => {
    const open = (actions: Action[]): Setup => ({
      team: [],
      enemy: { level: 100, resistance: {} },
      actions,
    });
    const def = member({
      abilities: [
        {
          id: 'summon',
          frames: { default: 10 },
          hits: [],
          effects: [{ offset: 0, effectId: 'turret' }],
        },
        {
          id: 'attack',
          frames: { default: 10 },
          hits: [hit(30, { hitlag: { time: 0.1, scale: 0.01 } }), hit(31)],
          effects: [],
        },
        {
          id: 'overload',
          frames: { default: 10 },
          hits: [hit(0, { element: 'electro', gauge: 1 }), hit(5, { element: 'pyro', gauge: 1 })],
          effects: [],
        },
      ],
      effects: [buff('turret', { duration: 1000, modifiers: [], hits: [hit(100)] })],
    });

    it('ends one frame after the last hit of the last cast, after its hitlag', () => {
      const { log, duration } = runTimeline(open([cast('summon'), cast('attack')]), [def]);
      const frames = entries(log, 'hit').map((e) => e.frame);

      expect(frames.length).toBe(2);
      expect(duration).toBe(frames[1] + 1);
      expect(duration).toBeGreaterThan(41);
    });

    it('counts the same hits when that duration is set explicitly', () => {
      const actions = [cast('attack')];
      const derived = runTimeline(open(actions), [def]);
      const explicit = runTimeline({ ...open(actions), duration: derived.duration }, [def]);

      expect(entries(derived.log, 'hit').length).toBe(2);
      expect(entries(explicit.log, 'hit').length).toBe(2);
      expect(explicit.warnings).toEqual([]);
    });

    it('ends one frame after a trailing swap, as an action that goes through', () => {
      const { log, duration } = runTimeline(open([cast('attack'), wait(100), swap(1)]), [
        def,
        member(),
      ]);
      const swapFrame = entries(log, 'swap')[0].frame;

      expect(swapFrame).toBe(100);
      expect(duration).toBe(swapFrame + 1);
    });

    it('ends one frame after a trailing swap to the active member too', () => {
      const { duration } = runTimeline(open([cast('attack'), wait(100), swap(0)]), [def]);

      expect(duration).toBe(101);
    });

    it('includes what comes in during a trailing wait', () => {
      const { log, duration } = runTimeline(open([cast('summon'), wait(200)]), [def]);

      expect(entries(log, 'hit').map((e) => e.frame)).toEqual([100]);
      // a wait counts from the start of the cast before it
      expect(duration).toBe(200);
    });

    it('waits for the reaction damage of the last cast', () => {
      const landed: Frame[] = [];
      const hooks = {
        reaction: (_hit: unknown, state: { frame: Frame }) => {
          landed.push(state.frame);
          return 0;
        },
      };
      const { duration } = runTimeline(
        open([cast('overload')]),
        [def],
        hooks,
        testData().icdGroups
      );

      expect(landed).toEqual([6]);
      expect(duration).toBe(7);
    });
  });

  it('waits for the cooldown of a skill before casting it again', () => {
    const def = member({
      abilities: [
        { id: 'skill', frames: { default: 0 }, hits: [hit(0)], effects: [], cooldown: 100 },
      ],
    });
    const { log, warnings } = run([def], [cast('skill'), wait(40), cast('skill')]);

    expect(hits(log)).toEqual([
      [0, 'skill', []],
      [100, 'skill', []],
    ]);
    expect(warnings).toEqual(['actions[2]: skill is on cooldown, so it waits 60 frames']);
  });

  it('shares the cooldown between the versions of one skill', () => {
    const def = member({
      abilities: [
        {
          id: 'skill',
          kind: 'skill',
          frames: { default: 0 },
          hits: [],
          effects: [{ offset: 0, effectId: 'stance' }],
          cooldown: 100,
        },
        {
          id: 'skill.hold',
          kind: 'skill',
          frames: { default: 0 },
          requires: 'stance',
          hits: [hit(0)],
          effects: [],
          cooldown: 100,
        },
      ],
      effects: [buff('stance', { appliesTo: 'self', duration: 500 })],
    });
    const { log, warnings } = run([def], [cast('skill'), wait(40), cast('skill.hold')]);

    expect(hits(log)).toEqual([[100, 'skill.hold', ['stance']]]);
    expect(warnings).toEqual(['actions[2]: skill.hold is on cooldown, so it waits 60 frames']);
  });

  it('waits for the counter an ability needs, like a cooldown', () => {
    // a point every 10 frames, starting on the first cast
    const grow = (context: ListenerContext): void => {
      context.count('charge');
      context.later(10, grow);
    };
    const def = member({
      abilities: [
        { id: 'start', frames: { default: 0 }, hits: [], effects: [] },
        {
          id: 'skill',
          frames: { default: 0 },
          hits: [hit(0)],
          effects: [],
          needs: { counter: 'charge', amount: 3 },
        },
      ],
      listeners: [
        {
          on: 'ability',
          run: (event, context) => event.ability === 'start' && grow(context),
        },
      ],
    });
    const { log, warnings } = run([def], [cast('start'), cast('skill')]);

    expect(hits(log)).toEqual([[20, 'skill', []]]);
    expect(warnings).toEqual(['actions[1]: skill needs 3 charge, so it waits 20 frames']);
  });

  it('does not wait for an ability without a cooldown', () => {
    const def = member({
      abilities: [{ id: 'attack', frames: { default: 0 }, hits: [hit(0)], effects: [] }],
    });
    const { log, warnings } = run([def], [cast('attack'), wait(40), cast('attack')]);

    expect(hits(log).map((h) => h[0])).toEqual([0, 40]);
    expect(warnings).toEqual([]);
  });

  it('delays the attacker by hitlag, along with its pending hits and effects', () => {
    // 0.1s plus the 0.06s defense halt, at a scale of 0.01, is 10 frames
    const hitlag = { time: 0.1, scale: 0.01, defenseHalt: true };
    const def = member({
      abilities: [
        {
          id: 'skill',
          kind: 'skill',
          frames: { default: 20 },
          hits: [hit(10, { hitlag }), hit(15)],
          effects: [{ offset: 0, effectId: 'up' }],
          cooldown: 60,
        },
        { id: 'attack', frames: { default: 0 }, hits: [hit(0)], effects: [] },
      ],
      effects: [buff('up', { appliesTo: 'self', hitlag: true })],
    });
    const { log } = run([def], [cast('skill'), cast('attack'), cast('skill')]);

    expect(hits(log).map(([frame, label]) => [frame, label])).toEqual([
      [10, 'skill #1'],
      [25, 'skill #2'],
      [30, 'attack'],
      // the cooldown is not held back
      [70, 'skill #1'],
      [85, 'skill #2'],
    ]);
    expect(entries(log, 'effectEnd').map((e) => e.frame)).toEqual([170]);
  });

  it('gives each holder of a team effect with hitlag its own copy, extended only by its own halt', () => {
    const buffer = member({
      abilities: [
        { id: 'buff', frames: { default: 0 }, hits: [], effects: [{ offset: 0, effectId: 'up' }] },
      ],
      effects: [buff('up', { hitlag: true, duration: 100 })],
    });
    const hitter = member({
      abilities: [
        {
          id: 'hit',
          frames: { default: 20 },
          hits: [hit(10, { hitlag: { time: 0.1, scale: 0.01 } })],
          effects: [],
        },
      ],
    });
    // 0.1s at a scale of 0.01 is 6 frames, which only the hitter's copy is held for
    const { log } = run([buffer, hitter], [cast('buff', 0), swap(1), cast('hit', 1)], 200);

    expect(entries(log, 'effectEnd').map((e) => e.frame)).toEqual([100, 106]);
    expect(hits(log).map(([, label, effects]) => [label, effects])).toEqual([['hit', ['up']]]);
  });

  it('halts only the enemy for hits of effects, pausing its debuffs and aura', () => {
    const def = (hitlag?: HitDef['hitlag']) =>
      member({
        abilities: [
          {
            id: 'summon',
            frames: { default: 10 },
            hits: [],
            effects: [
              { offset: 0, effectId: 'shred' },
              { offset: 0, effectId: 'turret' },
            ],
          },
          { id: 'attack', frames: { default: 0 }, hits: [hit(0)], effects: [] },
        ],
        effects: [
          buff('shred', { appliesTo: 'enemy', hitlag: true }),
          buff('turret', { hits: [hit(0, { element: 'pyro', gauge: 1, hitlag })] }),
        ],
      });
    // half a second at a scale of 0.01 is 30 frames
    const halted = run([def({ time: 0.5, scale: 0.01 })], [cast('summon'), cast('attack')], 141);
    const plain = run([def()], [cast('summon'), cast('attack')], 111);

    expect(hits(halted.log).map(([frame]) => frame)).toEqual([0, 10]);
    expect(entries(halted.log, 'effectEnd').map((e) => [e.effectId, e.frame])).toEqual([
      ['turret', 100],
      ['shred', 130],
    ]);
    expect(halted.state.aura.describe()).toBe(plain.state.aura.describe());
  });

  it('halts the enemy for a headshot-only hit only when it is a headshot', () => {
    const def = (hitlag?: HitDef['hitlag']) =>
      member({
        abilities: [
          {
            id: 'summon',
            frames: { default: 10 },
            hits: [],
            effects: [{ offset: 0, effectId: 'shred' }],
          },
          {
            id: 'attack',
            frames: { default: 0 },
            hits: [hit(0, { element: 'pyro', gauge: 1, hitlag })],
            effects: [],
          },
        ],
        effects: [buff('shred', { appliesTo: 'enemy', hitlag: true })],
      });
    const headshotOnly = { time: 0.5, scale: 0.01, headshotOnly: true };
    const shredEnd = (result: { log: LogEntry[] }) =>
      entries(result.log, 'effectEnd').find((e) => e.effectId === 'shred')?.frame;
    const attack = (headshot: boolean): Action => ({
      type: 'ability',
      member: 0,
      ability: 'attack',
      headshot,
    });
    const summon: Action = { type: 'ability', member: 0, ability: 'summon' };

    const plain = run([def()], [summon, attack(false)], 141);
    const miss = run([def(headshotOnly)], [summon, attack(false)], 141);
    const headshot = run([def(headshotOnly)], [summon, attack(true)], 141);

    expect(shredEnd(miss)).toBe(shredEnd(plain));
    // the 30-frame halt pushes the debuff back by the same frames
    expect(shredEnd(headshot)).toBe((shredEnd(plain) ?? 0) + 30);
  });

  it('locks out a dash made during the dash cooldown until the longer cooldown ends', () => {
    const { log, warnings } = run([member()], [dash(), dash(), dash()]);

    // the second dash comes during the 0.8s cooldown, so the third waits out the 1.5s lockout
    expect(entries(log, 'dash').map((e) => e.frame)).toEqual([0, 20, 110]);
    expect(warnings).toEqual(['actions[2]: dash is locked out, so it waits 70 frames']);
  });

  it('pauses the dash cooldown while its member is off the field', () => {
    const { log, warnings } = run(
      [member(), member()],
      [dash(), swap(1), wait(100), swap(0), dash(), dash()]
    );

    // 28 frames of the cooldown are left when it comes back, so the next dash is a lockout one
    expect(entries(log, 'dash').map((e) => e.frame)).toEqual([0, 120, 210]);
    expect(warnings).toEqual(['actions[5]: dash is locked out, so it waits 70 frames']);
  });

  it('extends the dash cooldown of the member on the field by its hitlag', () => {
    const def = member({
      abilities: [
        {
          id: 'hit',
          frames: { default: 0 },
          hits: [hit(0, { hitlag: { time: 0.5, scale: 0.01 } })],
          effects: [],
        },
      ],
    });
    // 0.5s at a scale of 0.01 is 30 frames, which keeps the cooldown from running out at 50
    const { log, warnings } = run([def], [dash(), cast('hit'), dash(), dash()]);

    expect(entries(log, 'dash').map((e) => e.frame)).toEqual([0, 50, 140]);
    expect(warnings).toEqual(['actions[3]: dash is locked out, so it waits 70 frames']);
  });
});
