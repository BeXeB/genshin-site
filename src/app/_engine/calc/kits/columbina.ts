/**
 * Columbina, without constellations.
 *
 * Frame data and behaviour adapted from gcsim (https://github.com/genshinsim/gcsim),
 * internal/characters/columbina at commit f9fe5f2d. Copyright (c) 2021 The gcsim contributors,
 * AGPL-3.0-or-later. Rewritten in TypeScript, see THIRD_PARTY_NOTICES.md.
 *
 * Turns Electro-Charged, Bloom and Crystallize into their Lunar versions. Gravity builds up for
 * 2 s after any Lunar reaction or damage while the skill is up, and fills up to a Gravity
 * Interference of the last Lunar reaction type.
 * Not modelled: charged attacks and Verdant Dew, plunges.
 */
import {
  AbilityDef,
  CharacterKit,
  EffectDef,
  Frame,
  HitDef,
  Listener,
  ListenerContext,
  LunarReaction,
} from '../types';
import {
  attackReader,
  hit,
  normalFrames,
  particleCounts,
  particleDrop,
  talentReader,
} from './helpers';
import { LUNAR } from './sets';

const RIPPLES = 'columbina.ripples';
const GRAVITY = 'columbina.gravity';
/** Gravity fills at 10 per second, checked every 3 frames */
const TICK = 3;
const GRAVITY_PER_TICK = 0.5;
const REACTIONS: LunarReaction[] = ['lunar-charged', 'lunar-bloom', 'lunar-crystallize'];

export const columbina: CharacterKit = (input) => {
  const { ascension } = input;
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
        tag: 'columbina.interference',
      }),
    ],
    'lunar-bloom': [51, 56, 62, 71, 82].map((at) =>
      hit(at, 'skill', 'dendro', [['hp', talent('combat2', 'param4')]], {
        direct: 'lunar-bloom',
        tag: 'columbina.interference',
      })
    ),
    'lunar-crystallize': [
      hit(43, 'skill', 'geo', [['hp', talent('combat2', 'param5')]], {
        direct: 'lunar-crystallize',
        tag: 'columbina.interference',
      }),
    ],
  };

  const ripples: HitDef[] = [];
  for (let at = 117; at < talent('combat2', 'param9') * 60; at += 117) {
    ripples.push({
      ...hydro(at, 'skill', 'Avatar_Columbina_ElementalArt_MoonTimer_OnTeam', 'param2'),
      tag: 'columbina.ripples',
    });
  }
  // one particle two thirds of the time, else two
  const [one, two] = particleCounts(input, 'Avatar_Columbina_DropBall');

  const effects: EffectDef[] = [
    {
      id: RIPPLES,
      appliesTo: 'self',
      duration: talent('combat2', 'param9') * 60,
      modifiers: [],
      hits: ripples,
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
    {
      // Lunar Domain of the burst, assuming the team stays inside; A4 adds extra Moondrift hits
      id: 'columbina.domain',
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
  ];

  const tick = (context: ListenerContext) => {
    if (!context.isActive(GRAVITY) || !context.isActive(RIPPLES)) {
      context.resetCount('ticking');
      return;
    }
    if (context.count('gravity', GRAVITY_PER_TICK) >= talent('combat2', 'param8')) {
      context.resetCount('gravity');
      const reaction = REACTIONS[context.count('reaction', 0)];
      interference[reaction].forEach((part) =>
        context.queueHit(part, part.offset, 'columbina.interference')
      );
      if (ascension >= 1) {
        context.apply('columbina.lunacy');
      }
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
        if (isLunar(event.reaction)) {
          gather(context, event.reaction);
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
          context.resetCount('gravity');
        }
      },
    },
  ];

  const abilities: AbilityDef[] = [
    {
      id: 'n1',
      hits: [normal(23, 'Avatar_Columbina_Attack01_Trigger', 'param1')],
      effects: [],
      frames: normalFrames(23, 36, { n2: 24 }),
    },
    {
      id: 'n2',
      hits: [normal(20, 'Avatar_Columbina_Attack02_Trigger', 'param2')],
      effects: [],
      frames: normalFrames(20, 37, { n3: 20 }),
    },
    {
      id: 'n3',
      hits: [normal(41, 'Avatar_Columbina_Attack03_Trigger', 'param3')],
      effects: [],
      frames: normalFrames(41, 76, { n1: 74 }),
    },
    {
      id: 'skill',
      hits: [hydro(21, 'skill', 'Avatar_Columbina_ElementalArt_Strike', 'param1')],
      effects: [{ offset: 21, effectId: RIPPLES }],
      frames: { default: 41, skill: 28, burst: 28, swap: 26 },
    },
    {
      id: 'burst',
      energyCost: talent('combat3', 'param5'),
      hits: [hydro(110, 'burst', 'Avatar_Columbina_ElementalBurst_Trigger', 'param1', 'combat3')],
      effects: [{ offset: 86, effectId: 'columbina.domain' }],
      frames: { default: 131, skill: 122, swap: 122 },
    },
  ];

  return {
    abilities,
    effects,
    enables: ['lunar-charged', 'lunar-bloom', 'lunar-crystallize'],
    permanent: ['columbina.moonsign'],
    listeners,
  };
};
