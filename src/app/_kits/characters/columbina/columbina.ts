/**
 * Columbina.
 *
 * Frame data and behaviour adapted from gcsim (https://github.com/genshinsim/gcsim),
 * internal/characters/columbina and pkg/core/player/verdantdew.go at commit f9fe5f2d.
 * Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in TypeScript, see
 * THIRD_PARTY_NOTICES.md.
 *
 * Turns Electro-Charged, Bloom and Crystallize into their Lunar versions. Gravity builds up for
 * 2 s after any Lunar reaction or damage while the skill is up, and fills up to a Gravity
 * Interference of the Lunar reaction type with the most Gravity. A charged attack is Moondew
 * Cleanse while there is Verdant or Moonridge Dew. Only she uses Dew so far, so it lives here.
 * Unlike gcsim, C4 boosts every Lunar-Bloom hit of an Interference, not only the first.
 * Not modelled: plunges, the windup of charged attacks. The C1 shield is simulated as a shield
 * that lasts 8 s, without its HP.
 */
import {
  AbilityDef,
  CharacterKit,
  EffectDef,
  Element,
  Frame,
  HitDef,
  Listener,
  ListenerContext,
  LunarReaction,
} from '../../../_engine/calc/types';
import {
  attackReader,
  hit,
  LUNAR,
  normalFrames,
  particleCounts,
  particleDrop,
  talentReader,
} from '../../helpers';

const RIPPLES = 'columbina.ripples';
const GRAVITY = 'columbina.gravity';
const DOMAIN = 'columbina.domain';
const DEW = 'columbina.dew';
/** The skill hits 21 frames after the cast, Moon Ripples tick every 117 frames from there */
const SKILL_HITMARK = 21;
const RIPPLE_INTERVAL = 117;
/** Counters that hold when the Ripples run out, and which tick chain is the current one */
const RIPPLE_END = 'ripples.end';
const RIPPLE_CHAIN = 'ripples.chain';
/** Gravity fills at 10 per second, checked every 3 frames */
const TICK = 3;
const GRAVITY_PER_TICK = 0.5;
/** In the order gcsim breaks ties, matching Electro, Dendro and Geo */
const REACTIONS: LunarReaction[] = ['lunar-charged', 'lunar-bloom', 'lunar-crystallize'];
/** Each Lunar-Bloom keeps Verdant Dew building for this many frames */
const DEW_WINDOW = 149;
const DEW_FRAMES = 146;
const MAX_DEW = 3;
/** Lunar reaction DMG elevation by constellation */
const ELEVATION = [0, 0.015, 0.085, 0.1, 0.115, 0.13, 0.2];
/** Lunar-Bloom Interference hits fly 20 frames after their hitmark, the other reactions don't */
const BLOOM_TRAVEL = 20;
/** Interference hits C4 boosts carry their own tag */
const INTERFERENCE = 'columbina.interference';
const BOOSTED = 'columbina.interference.c4';
/** The element of each Lunar reaction, besides Hydro */
const REACTION_ELEMENTS: Record<LunarReaction, Element> = {
  'lunar-charged': 'electro',
  'lunar-bloom': 'dendro',
  'lunar-crystallize': 'geo',
};

/** Sets a counter to an exact value, where count only adds */
const setCounter = (context: ListenerContext, key: string, value: number) => {
  context.resetCount(key);
  context.count(key, value);
};

export const columbina: CharacterKit = (input) => {
  const { ascension, constellation, party } = input;
  const ascendantGleam = party.moonsign >= 2;
  const talent = talentReader(input);
  const attack = attackReader(input);

  const hydro = (
    offset: Frame,
    attackType: 'skill' | 'burst',
    key: string,
    param: string,
    skill = 'combat2'
  ) => hit(offset, attackType, attack(key), [['hp', talent(skill as 'combat2', param)]]);
  const normal = (offset: Frame, key: string, param: string) =>
    hit(offset, 'normal', attack(key), [['atk', talent('combat1', param)]], { onFieldOnly: true });

  const interference: Record<LunarReaction, HitDef[]> = {
    'lunar-charged': [
      hit(43, 'skill', 'electro', [['hp', talent('combat2', 'param3')]], {
        direct: 'lunar-charged',
        tag: INTERFERENCE,
      }),
    ],
    'lunar-bloom': [51, 56, 62, 71, 82].map((at) =>
      hit(at + BLOOM_TRAVEL, 'skill', 'dendro', [['hp', talent('combat2', 'param4')]], {
        direct: 'lunar-bloom',
        tag: INTERFERENCE,
      })
    ),
    'lunar-crystallize': [
      hit(43, 'skill', 'geo', [['hp', talent('combat2', 'param5')]], {
        direct: 'lunar-crystallize',
        tag: INTERFERENCE,
      }),
    ],
  };
  // without any Gravity, C1 goes by the team's elements
  const members = (element: Element) => party.elements.filter((e) => e === element).length;
  const teamReaction = REACTIONS.reduce((best, reaction) =>
    members(REACTION_ELEMENTS[reaction]) > members(REACTION_ELEMENTS[best]) ? reaction : best
  );

  const moondew = [50, 58, 80].map((at, i) =>
    hit(
      at,
      'charged',
      attack(`Columbina_MoonExtraAttack_MoonOvergrow_Atk0${i + 1}`),
      [['hp', talent('combat1', 'param6')]],
      { direct: 'lunar-bloom' }
    )
  );

  const rippleDuration = talent('combat2', 'param9') * 60;
  const ripple: HitDef = {
    ...hydro(0, 'skill', 'Avatar_Columbina_ElementalArt_MoonTimer_OnTeam', 'param2'),
    tag: 'columbina.ripples',
  };
  // one particle two thirds of the time, else two
  const [one, two] = particleCounts(input, 'Avatar_Columbina_DropBall');

  const effects: EffectDef[] = [
    {
      id: RIPPLES,
      appliesTo: 'self',
      duration: rippleDuration,
      modifiers: [],
    },
    { id: GRAVITY, appliesTo: 'self', duration: 2 * 60, modifiers: [] },
    {
      // Lunacy's Lure
      id: 'columbina.lunacy',
      appliesTo: 'self',
      duration: talent('passive1', 'param2') * 60,
      maxStacks: 3,
      modifiers: [{ stat: 'cr', value: talent('passive1', 'param1') }],
    },
    // the stacks are the Dew held, for charged attacks to pick Moondew Cleanse
    { id: DEW, appliesTo: 'self', maxStacks: 2 * MAX_DEW, modifiers: [] },
    {
      // Lunar Domain of the burst, assuming the team stays inside; A4 adds extra Moondrift hits
      id: DOMAIN,
      appliesTo: 'team',
      duration: talent('combat3', 'param3') * 60,
      modifiers: [
        {
          stat: 'reactionBonus',
          value: talent('combat3', 'param2'),
          only: { reactions: LUNAR },
        },
        ...(ascension >= 4
          ? [
              {
                stat: 'extraHitChance' as const,
                value: 0.33,
                only: { reactions: ['lunar-crystallize' as const, 'lunar-charged' as const] },
              },
            ]
          : []),
      ],
    },
    {
      id: 'columbina.moonsign',
      appliesTo: 'team',
      modifiers: [
        {
          stat: 'baseDmgBonus',
          value: {
            fromStat: 'hp',
            ratio: talent('passive3', 'param1') / 1000,
            cap: talent('passive3', 'param2'),
          },
          only: { reactions: LUNAR },
        },
      ],
    },
    {
      id: 'columbina.elevation',
      appliesTo: 'team',
      modifiers: [
        { stat: 'elevation', value: ELEVATION[constellation], only: { reactions: LUNAR } },
      ],
    },
    {
      // C2: Lunar Brilliance, and with Ascendant Gleam a share of her HP for the active member
      id: 'columbina.c2',
      appliesTo: 'self',
      duration: 8 * 60,
      modifiers: [{ stat: 'hpPct', value: 0.4 }],
    },
    ...(
      [
        ['lunar-charged', 'atkFlat', 0.01],
        ['lunar-bloom', 'em', 0.0035],
        ['lunar-crystallize', 'defFlat', 0.01],
      ] as const
    ).map(([reaction, stat, ratio]): EffectDef => ({
      id: `columbina.c2.${reaction}`,
      appliesTo: 'onField',
      duration: 8 * 60,
      modifiers: [{ stat, value: { fromStat: 'hp', ratio } }],
    })),
    {
      id: 'columbina.c4',
      appliesTo: 'self',
      modifiers: [
        {
          stat: 'reactionAdditive',
          value: { fromStat: 'hp', ratio: 0.125 },
          only: { tags: [BOOSTED], reactions: ['lunar-charged', 'lunar-crystallize'] },
        },
        {
          stat: 'reactionAdditive',
          value: { fromStat: 'hp', ratio: 0.025 },
          only: { tags: [BOOSTED], reactions: ['lunar-bloom'] },
        },
      ],
    },
    ...(['hydro', 'electro', 'dendro', 'geo'] as const).map((element): EffectDef => ({
      id: `columbina.c6.${element}`,
      appliesTo: 'team',
      duration: 8 * 60,
      modifiers: [{ stat: 'cd', value: 0.8, only: { elements: [element] } }],
    })),
  ];

  /** A Gravity Interference, C1's uses the Gravity without spending it */
  const interfere = (context: ListenerContext, spend: boolean) => {
    let reaction = teamReaction;
    let most = 0;
    for (const candidate of REACTIONS) {
      const gravity = context.count(`gravity.${candidate}`, 0);
      if (gravity > most) {
        [reaction, most] = [candidate, gravity];
      }
      if (spend) {
        context.resetCount(`gravity.${candidate}`);
      }
    }

    if (ascension >= 1) {
      context.apply('columbina.lunacy');
    }
    if (constellation >= 1 && ascendantGleam && reaction === 'lunar-charged') {
      context.energy(6, context.state.activeMember);
    }
    if (constellation >= 1 && ascendantGleam && reaction === 'lunar-crystallize') {
      context.shield(8 * 60);
    }
    if (constellation >= 2) {
      context.apply('columbina.c2');
      if (ascendantGleam) {
        REACTIONS.forEach((other) => context.remove(`columbina.c2.${other}`));
        context.apply(`columbina.c2.${reaction}`);
      }
    }
    let boosted = false;
    if (constellation >= 4) {
      context.energy(4);
      boosted = context.offCooldown('c4', 15 * 60);
    }
    interference[reaction].forEach((part) =>
      context.queueHit(boosted ? { ...part, tag: BOOSTED } : part, part.offset, INTERFERENCE)
    );
  };

  const tick = (context: ListenerContext) => {
    if (!context.isActive(GRAVITY) || !context.isActive(RIPPLES)) {
      context.resetCount('ticking');
      return;
    }
    const filling = REACTIONS[context.count('reaction', 0)];
    context.count(`gravity.${filling}`, GRAVITY_PER_TICK * (constellation >= 2 ? 1.34 : 1));
    const total = REACTIONS.reduce((sum, r) => sum + context.count(`gravity.${r}`, 0), 0);
    if (total >= talent('combat2', 'param8')) {
      interfere(context, true);
    }
    context.later(TICK, tick);
  };

  const gather = (context: ListenerContext, reaction: LunarReaction) => {
    if (!context.isActive(RIPPLES)) {
      return;
    }
    context.resetCount('reaction');
    context.count('reaction', REACTIONS.indexOf(reaction));
    context.apply(GRAVITY);
    if (!context.count('ticking', 0)) {
      context.count('ticking');
      context.later(TICK, tick);
    }
  };

  const isLunar = (reaction: unknown): reaction is LunarReaction =>
    REACTIONS.includes(reaction as LunarReaction);

  // a tick only lands while the Ripples last, and only in the chain that is still current
  const rippleTick = (chain: number) => (context: ListenerContext) => {
    const ended = context.state.frame >= context.count(RIPPLE_END, 0);
    if (ended || context.count(RIPPLE_CHAIN, 0) !== chain) {
      return;
    }
    context.queueHit(ripple, 0, RIPPLES);
    context.later(RIPPLE_INTERVAL, rippleTick(chain));
  };

  // the Ripples start when the skill hits. A recast while they still last extends them, and the
  // ticks go on. A recast after they ran out starts a new chain and stops the old one
  const strike = (context: ListenerContext) => {
    const { frame } = context.state;
    const running = frame < context.count(RIPPLE_END, 0);
    setCounter(context, RIPPLE_END, frame + rippleDuration);
    if (!running) {
      context.later(RIPPLE_INTERVAL, rippleTick(context.count(RIPPLE_CHAIN)));
    }
  };

  const syncDew = (context: ListenerContext) => {
    const held = context.count('dew.verdant', 0) + context.count('dew.moonridge', 0);
    if (held) {
      context.apply(DEW, held);
    } else {
      context.remove(DEW);
    }
  };

  const growDew = (context: ListenerContext) => {
    if (context.state.frame > context.count('dew.until', 0)) {
      context.resetCount('dew.growing');
      return;
    }
    if (context.count('dew.verdant', 0) < MAX_DEW && context.count('dew.partial') >= DEW_FRAMES) {
      context.resetCount('dew.partial');
      context.count('dew.verdant');
      syncDew(context);
    }
    context.later(1, growDew);
  };

  const lunarBloomDew = (context: ListenerContext) => {
    context.resetCount('dew.until');
    context.count('dew.until', context.state.frame + DEW_WINDOW);
    if (!context.count('dew.growing', 0)) {
      context.count('dew.growing');
      context.later(1, growDew);
    }

    // A4: Moonridge Dew from her Lunar Domain, at most 3 every 18 s
    if (ascension < 4 || !context.isActive(DOMAIN) || context.count('moonridge', 0) >= MAX_DEW) {
      return;
    }
    if (context.offCooldown('moonridge', 3)) {
      if (context.count('moonridge') === 1) {
        context.later(18 * 60, (later) => later.resetCount('moonridge'));
      }
      if (context.count('dew.moonridge', 0) < MAX_DEW) {
        context.count('dew.moonridge');
        syncDew(context);
      }
    }
  };

  const listeners: Listener[] = [
    particleDrop(
      'hydro',
      0.67 * one + 0.33 * two,
      3 * 60,
      (hit) => hit.tag === 'columbina.ripples'
    ),
    {
      on: 'damage',
      run: (event, context) => {
        if (isLunar(event.hit.direct)) {
          gather(context, event.hit.direct);
        }
      },
    },
    {
      on: 'reaction',
      run: (event, context) => {
        if (!isLunar(event.reaction)) {
          return;
        }
        gather(context, event.reaction);
        if (event.reaction === 'lunar-bloom') {
          lunarBloomDew(context);
        }
        if (constellation >= 6 && context.isActive(DOMAIN)) {
          context.apply('columbina.c6.hydro');
          context.apply(`columbina.c6.${REACTION_ELEMENTS[event.reaction]}`);
        }
      },
    },
    {
      // C1: an Interference right from the skill
      on: 'damage',
      run: (event, context) => {
        const cast = event.member === context.owner && event.hit.tag === 'columbina.skill';
        if (constellation >= 1 && cast && context.offCooldown('c1', 15 * 60)) {
          interfere(context, false);
        }
      },
    },
    {
      // Moondew Cleanse spends one Dew, Verdant first
      on: 'ability',
      run: (event, context) => {
        const own = event.member === context.owner && event.ability === 'charged';
        if (own && context.isActive(DEW)) {
          context.later(43, (later) => {
            const kind = later.count('dew.verdant', 0) ? 'dew.verdant' : 'dew.moonridge';
            later.count(kind, -1);
            syncDew(later);
          });
        }
      },
    },
    {
      on: 'reactionDamage',
      run: (event, context) => {
        if (isLunar(event.reaction)) {
          gather(context, event.reaction);
        }
      },
    },
    {
      // gravity starts over when the skill is used after it ran out
      on: 'ability',
      run: (event, context) => {
        if (
          event.member === context.owner &&
          event.ability === 'skill' &&
          !context.isActive(RIPPLES)
        ) {
          REACTIONS.forEach((reaction) => context.resetCount(`gravity.${reaction}`));
        }
      },
    },
    {
      on: 'ability',
      run: (event, context) => {
        if (event.member === context.owner && event.kind === 'skill') {
          context.later(SKILL_HITMARK, strike);
        }
      },
    },
  ];

  const abilities: AbilityDef[] = [
    {
      id: 'n1',
      kind: 'normal',
      hits: [normal(23, 'Avatar_Columbina_Attack01_Trigger', 'param1')],
      effects: [],
      frames: normalFrames(23, 36, { n2: 24, charged: 24 }),
    },
    {
      id: 'n2',
      kind: 'normal',
      hits: [normal(20, 'Avatar_Columbina_Attack02_Trigger', 'param2')],
      effects: [],
      frames: normalFrames(20, 37, { n3: 20, charged: 33 }),
    },
    {
      id: 'n3',
      kind: 'normal',
      hits: [normal(41, 'Avatar_Columbina_Attack03_Trigger', 'param3')],
      effects: [],
      frames: normalFrames(41, 76, { n1: 74, charged: 71 }),
    },
    {
      id: 'charged',
      hits: [
        hit(57, 'charged', attack('Avatar_Columbina_ExtraAttack_Strike'), [
          ['atk', talent('combat1', 'param4')],
        ]),
      ],
      effects: [],
      frames: { default: 101, n1: 94, skill: 57, burst: 57, swap: 57 },
    },
    {
      // Moondew Cleanse
      id: 'charged',
      requires: DEW,
      hits: moondew,
      effects: [],
      frames: { default: 124, n1: 82, charged: 80, skill: 43, burst: 43, swap: 43 },
      // without Dew left after the cast, a charged attack waits 9 more frames
      framesWithout: { effectId: DEW, frames: { charged: 89 } },
    },
    {
      id: 'skill',
      kind: 'skill',
      hits: [
        {
          ...hydro(21, 'skill', 'Avatar_Columbina_ElementalArt_Strike', 'param1'),
          tag: 'columbina.skill',
        },
      ],
      effects: [{ offset: 21, effectId: RIPPLES }],
      cooldown: talent('combat2', 'param10') * 60,
      frames: { default: 41, charged: 40, skill: 28, burst: 28, swap: 26 },
    },
    {
      id: 'burst',
      kind: 'burst',
      cooldown: talent('combat3', 'param4') * 60,
      energyCost: talent('combat3', 'param5'),
      hits: [hydro(110, 'burst', 'Avatar_Columbina_ElementalBurst_Trigger', 'param1', 'combat3')],
      effects: [{ offset: 86, effectId: DOMAIN }],
      frames: { default: 131, charged: 130, skill: 122, swap: 122 },
    },
  ];

  return {
    abilities,
    effects,
    enables: ['lunar-charged', 'lunar-bloom', 'lunar-crystallize'],
    permanent: [
      'columbina.moonsign',
      ...(constellation >= 1 ? ['columbina.elevation'] : []),
      ...(constellation >= 4 ? ['columbina.c4'] : []),
    ],
    listeners,
  };
};
