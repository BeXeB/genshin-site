/**
 * Linnea.
 *
 * Frame data and behaviour adapted from gcsim (https://github.com/genshinsim/gcsim),
 * internal/characters/linnea at commit f9fe5f2d. Copyright (c) 2021 The gcsim contributors,
 * AGPL-3.0-or-later. Rewritten in TypeScript, see THIRD_PARTY_NOTICES.md.
 *
 * Super Power Form attacks follow gcsim's pound, pound, heavy cycle. The heavy only uses Heavy
 * Overdrive Hammer while Moondrifts are on field, and the cycle only moves on while they are.
 * Aimed shots use Amber's gcsim frames, since gcsim's Linnea aimed shot is not implemented. Their
 * hitlag is headshot-only for the enemy. Not modelled: plunges, the burst's healing, and Amber's
 * dash and jump cancels at the hitmark.
 */
import {
  AbilityDef,
  CharacterKit,
  EffectDef,
  Frame,
  HitDef,
  ListenerContext,
  Listener,
  Modifier,
} from '../../../_engine/calc/types';
import {
  attackReader,
  hit,
  normalFrames,
  particleCounts,
  particleDrop,
  talentReader,
} from '../../helpers';

const LUMI = 'linnea.lumi';
const LUMI_STANDARD = 'linnea.lumi.standard';
const LUMI_BURST_STANDARD = 'linnea.lumi.standard.burst';
const STANDARD_FORM = 'linnea.standardForm';
const SHRED = 'linnea.shred';
const C1_WINDOW = 'linnea.c1';
const C1_MAX = 18;
/** Recasts until the Ultimate Power Form, then Million Ton Crush hits */
const ULTIMATE_SUMMON = 92;
const MILLION_HITMARK = ULTIMATE_SUMMON + 31;
const SKILL_SUMMON = 62;
const BURST_SUMMON = 92;
/** Super Power Form: the first attack, then the gap after each attack by its index % 3 (gcsim) */
const SUPER_FIRST = 122;
const SUPER_GAP: Frame[] = [62, 122, 90];
/** Each cast bumps it, so the attacks of an older summon stop */
const SUPER_GEN = 'lumi.gen';

export const linnea: CharacterKit = (input) => {
  const { constellation, ascension, party } = input;
  const talent = talentReader(input);
  const attack = attackReader(input);
  const gleam = party.moonsign >= 2;
  const c6 = constellation >= 6;
  const duration = talent('combat2', 'param4') * 60;
  const geoAndHydro = party.elements.flatMap((element, member) =>
    element === 'geo' || element === 'hydro' ? [member] : []
  );

  const physical = (offset: Frame, param: string) =>
    hit(offset, 'normal', 'physical', [['atk', talent('combat1', param)]]);
  /** Aimed shots hit the enemy's halt only on a headshot, the attacker still halts */
  const aimedHitlag = { time: 0.12, scale: 0.01, headshotOnly: true };
  const aimedShot = hit(25, 'charged', 'physical', [['atk', talent('combat1', 'param4')]], {
    hitlag: aimedHitlag,
  });
  const fullAimedShot = hit(
    96,
    'charged',
    attack('Bullet_Linnea_ShootArrow_Enhanced_WithElement'),
    [['atk', talent('combat1', 'param5')]],
    { hitlag: aimedHitlag }
  );
  const pound = (offset: Frame) =>
    [offset, offset + 21].map((at, i) =>
      hit(
        at,
        'skill',
        attack(`Linnea_Partner_AttackSkill_01_Damage_0${i + 1}`),
        [['def', talent('combat2', 'param1')]],
        { tag: 'linnea.pound' }
      )
    );
  const heavy = (offset: Frame) =>
    hit(offset, 'skill', 'geo', [['def', talent('combat2', 'param2')]], {
      direct: 'lunar-crystallize',
      tag: 'linnea.heavy',
    });
  const million = hit(MILLION_HITMARK, 'skill', 'geo', [['def', talent('combat2', 'param3')]], {
    direct: 'lunar-crystallize',
    tag: 'linnea.million',
  });

  const standardHits = (first: Frame): HitDef[] => {
    const hits: HitDef[] = [];
    for (let at = first; at < duration; at += 120) {
      hits.push(...pound(at));
    }
    return hits;
  };

  const shred = 0.15 + (gleam ? talent('passive1', 'param1') : 0);
  const c1Bonus: Modifier = {
    stat: 'reactionAdditive',
    value: { fromStat: 'def', ratio: 1 },
    only: { reactions: ['lunar-crystallize'] },
  };

  const summon = (id: string, hits: HitDef[] = []): EffectDef => ({
    id,
    appliesTo: 'self',
    duration,
    modifiers: [],
    hits,
  });
  const effects: EffectDef[] = [
    // Super Power Form attacks are queued by the cast, see superAttack
    summon(LUMI),
    summon(LUMI_STANDARD, standardHits(31 + 48)),
    summon(LUMI_BURST_STANDARD, standardHits(48)),
    { id: STANDARD_FORM, appliesTo: 'self', duration, modifiers: [] },
    {
      id: SHRED,
      appliesTo: 'enemy',
      duration,
      modifiers:
        ascension >= 1 ? [{ stat: 'resReduction', value: shred, only: { elements: ['geo'] } }] : [],
    },
    {
      // Universal Naturalist Archive: EM for the Moonsign character on the field
      id: 'linnea.a4',
      appliesTo: 'onField',
      modifiers:
        ascension >= 4
          ? [{ stat: 'em', value: { fromStat: 'def', ratio: talent('passive2', 'param1') } }]
          : [],
    },
    {
      id: 'linnea.moonsign',
      appliesTo: 'team',
      modifiers: [
        {
          stat: 'baseDmgBonus',
          value: {
            fromStat: 'def',
            ratio: talent('passive3', 'param1') / 100,
            cap: talent('passive3', 'param2'),
          },
          only: { reactions: ['lunar-crystallize'] },
        },
      ],
    },
    { id: C1_WINDOW, appliesTo: 'self', duration: 10 * 60, modifiers: [] },
    // the flat damage of Field Catalog stacks, its stacks are multiples of Linnea's DEF
    { id: 'linnea.c1.bonus', appliesTo: 'team', duration: 1, charges: 1, modifiers: [c1Bonus] },
    {
      id: 'linnea.c1.reaction',
      appliesTo: 'team',
      duration: 1,
      // reaction damage only, direct Lunar hits in the same frame get `linnea.c1.bonus`
      modifiers: [{ ...c1Bonus, only: { ...c1Bonus.only, attackTypes: ['other'] } }],
    },
    {
      // only Geo and Hydro members get it, the pilot team has no others
      id: 'linnea.c2',
      appliesTo: 'team',
      duration: 8 * 60,
      modifiers: [{ stat: 'cd', value: 0.4 }],
    },
    {
      id: 'linnea.c2.million',
      appliesTo: 'self',
      modifiers: [{ stat: 'cd', value: 1.5, only: { tags: ['linnea.million'] } }],
    },
    {
      id: 'linnea.c4.active',
      appliesTo: 'onField',
      duration: 5 * 60,
      modifiers: [{ stat: 'defPct', value: 0.25 }],
    },
    {
      id: 'linnea.c4.self',
      appliesTo: 'self',
      duration: 5 * 60,
      modifiers: [{ stat: 'defPct', value: 0.25 }],
    },
    {
      id: 'linnea.c6',
      appliesTo: 'team',
      modifiers: [{ stat: 'elevation', value: 0.25, only: { reactions: ['lunar-crystallize'] } }],
    },
  ];

  const grantStacks = (context: ListenerContext) => {
    if (!context.isActive(C1_WINDOW)) {
      context.resetCount('c1');
    }
    if (context.count('c1', c6 ? C1_MAX : 6) > C1_MAX) {
      context.resetCount('c1');
      context.count('c1', C1_MAX);
    }
    context.apply(C1_WINDOW);
  };
  const takeStacks = (context: ListenerContext, wanted: number): number => {
    if (!context.isActive(C1_WINDOW)) {
      return 0;
    }
    const taken = Math.min(context.count('c1', 0), wanted);
    context.count('c1', -taken);
    return taken;
  };
  const perUse = c6 ? 2 : 1;
  const scale = c6 ? 1.5 : 1;

  const superLive = (context: ListenerContext, gen: number) => context.count(SUPER_GEN, 0) === gen;
  const strike = (context: ListenerContext, gen: number, hit: HitDef) => {
    if (superLive(context, gen)) {
      context.queueHit(hit, 0, LUMI);
    }
  };
  /** Index 2 of the cycle is the heavy, but only while Moondrifts are on field */
  const superAttack = (context: ListenerContext, gen: number, until: Frame, index: number) => {
    if (!superLive(context, gen) || context.state.frame >= until) {
      return;
    }
    const [first, second] = index % 3 === 2 && context.moondrifts() ? [heavy(0)] : pound(0);
    strike(context, gen, first);
    if (second) {
      context.later(second.offset, (later) => strike(later, gen, second));
    }
    const next = index + (context.moondrifts() ? 1 : 0);
    context.later(SUPER_GAP[next % 3], (later) => superAttack(later, gen, until, next));
  };
  /** `offset` is when Lumi is summoned, from the cast */
  const startSuper = (context: ListenerContext, gen: number, offset: Frame) => {
    const until = context.state.frame + offset + duration;
    const index = 1 + (context.moondrifts() ? 1 : 0);
    context.later(offset + SUPER_FIRST, (later) => superAttack(later, gen, until, index));
  };

  const listeners: Listener[] = [
    particleDrop('geo', particleCounts(input, 'UNIQUE_Linnea_GenerateElemBall')[0], 9 * 60, (hit) =>
      ['linnea.pound', 'linnea.heavy', 'linnea.million'].includes(hit.tag ?? '')
    ),
    {
      // a new cast replaces Lumi
      on: 'ability',
      run: (event, context) => {
        const casts = ['skill', 'skill.ultimate', 'burst'];
        if (event.member !== context.owner || !casts.includes(event.ability)) {
          return;
        }
        // read before the removals, the burst is the Standard Form one only while it is on
        const standard = context.isActive(STANDARD_FORM);
        [LUMI, LUMI_STANDARD, LUMI_BURST_STANDARD, STANDARD_FORM, SHRED].forEach(context.remove);
        const gen = context.count(SUPER_GEN);
        if (event.ability === 'skill') {
          startSuper(context, gen, SKILL_SUMMON);
        } else if (event.ability === 'burst' && !standard) {
          startSuper(context, gen, BURST_SUMMON);
        }
        if (constellation >= 1 && event.ability !== 'burst') {
          grantStacks(context);
        }
      },
    },
    {
      on: 'hit',
      run: (event, context) => {
        if (constellation < 1 || event.hit.direct !== 'lunar-crystallize') {
          return;
        }
        const isMillion = event.member === context.owner && event.hit.tag === 'linnea.million';
        const taken = takeStacks(context, (isMillion ? 5 : 1) * perUse);
        if (taken) {
          context.apply('linnea.c1.bonus', taken * (isMillion ? 1.5 : 0.75) * scale);
        }
      },
    },
    {
      // each hit of a Moondrift Harmony can use Field Catalog stacks too
      on: 'reactionDamage',
      run: (event, context) => {
        if (constellation < 1 || event.reaction !== 'lunar-crystallize') {
          return;
        }
        const taken = takeStacks(context, perUse);
        if (taken) {
          context.apply('linnea.c1.reaction', taken * 0.75 * scale);
        }
      },
    },
    {
      on: 'harmony',
      run: (_, context) => {
        if (constellation >= 1) {
          grantStacks(context);
        }
        if (constellation >= 2) {
          context.apply('linnea.c2');
        }
        if (constellation >= 4) {
          context.apply('linnea.c4.active');
          context.apply('linnea.c4.self');
        }
      },
    },
    {
      // C2: her Lunar hits cause a Moondrift Harmony of the Geo and Hydro members
      on: 'damage',
      run: (event, context) => {
        const lunarHit = event.hit.tag === 'linnea.heavy' || event.hit.tag === 'linnea.million';
        if (constellation >= 2 && gleam && event.member === context.owner && lunarHit) {
          context.harmony(geoAndHydro);
        }
      },
    },
  ];

  const cost = talent('combat3', 'param7');
  const lumi = (offset: Frame, ...ids: string[]) =>
    [...ids, SHRED].map((effectId) => ({ offset, effectId }));
  const burstFrames = {
    default: 151,
    n1: 147,
    skill: 95,
    'skill.ultimate': 95,
    swap: 97,
  };
  const abilities: AbilityDef[] = [
    {
      id: 'n1',
      kind: 'normal',
      hits: [physical(25, 'param1')],
      effects: [],
      frames: normalFrames(15, 21, {}),
    },
    {
      id: 'n2',
      kind: 'normal',
      hits: [physical(22, 'param2')],
      effects: [],
      frames: normalFrames(12, 26, {}),
    },
    {
      id: 'n3',
      kind: 'normal',
      hits: [physical(57, 'param3')],
      effects: [],
      frames: normalFrames(47, 47, {}),
    },
    // Aimed Shot and the Fully-Charged one, frames from Amber's aimed shot in gcsim
    { id: 'aimed', hits: [aimedShot], effects: [], frames: { default: 25 } },
    { id: 'aimed.full', hits: [fullAimedShot], effects: [], frames: { default: 96 } },
    {
      // one press, Lumi enters the Super Power Form
      id: 'skill',
      kind: 'skill',
      hits: [],
      effects: lumi(SKILL_SUMMON, LUMI),
      cooldown: talent('combat2', 'param5') * 60,
      frames: { default: 44, n1: 33, burst: 15, swap: 13 },
    },
    {
      // repeated presses: Million Ton Crush, then the Standard Power Form
      id: 'skill.ultimate',
      kind: 'skill',
      hits: [million],
      effects: lumi(ULTIMATE_SUMMON, LUMI_STANDARD, STANDARD_FORM),
      // shares the skill's cooldown, so either version puts the other on cooldown
      cooldown: talent('combat2', 'param5') * 60,
      frames: { default: ULTIMATE_SUMMON + 124 },
    },
    {
      id: 'burst',
      kind: 'burst',
      cooldown: talent('combat3', 'param6') * 60,
      energyCost: cost,
      hits: [],
      effects: lumi(BURST_SUMMON, LUMI),
      frames: burstFrames,
    },
    {
      // the burst summons Lumi again in the form it is in
      id: 'burst',
      kind: 'burst',
      requires: STANDARD_FORM,
      cooldown: talent('combat3', 'param6') * 60,
      energyCost: cost,
      hits: [],
      effects: lumi(BURST_SUMMON, LUMI_BURST_STANDARD, STANDARD_FORM),
      frames: burstFrames,
    },
  ];

  return {
    abilities,
    effects,
    enables: ['lunar-crystallize'],
    permanent: [
      'linnea.a4',
      'linnea.moonsign',
      ...(constellation >= 2 ? ['linnea.c2.million'] : []),
      ...(c6 && gleam ? ['linnea.c6'] : []),
    ],
    listeners,
  };
};
