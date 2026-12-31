/**
 * Zibai.
 *
 * Frame data and behaviour adapted from gcsim (https://github.com/genshinsim/gcsim),
 * internal/characters/zibai at commit f9fe5f2d. Copyright (c) 2021 The gcsim contributors,
 * AGPL-3.0-or-later. Rewritten in TypeScript, see THIRD_PARTY_NOTICES.md.
 *
 * `skill` enters the Lunar Phase Shift, or uses Spirit Steed's Stride inside it. A warning tells
 * when a Stride is listed without the 70 Radiance it needs.
 * As gcsim does, C6 elevates her Lunar hits only, not the first hit of the Stride.
 * Not modelled: charged attacks, plunges.
 */
import {
  AbilityDef,
  CharacterKit,
  EffectDef,
  Frame,
  HitDef,
  Listener,
  ListenerContext,
} from '../../../_engine/calc/types';
import {
  attackReader,
  hit,
  normalFrames,
  particleCounts,
  particleDrop,
  talentReader,
} from '../../helpers';

const STANCE = 'zibai.stance';
const C2_EFFECT = 'zibai.c2';
const A1_EFFECT = 'zibai.a1';
const RADIANCE_ICD = 'zibai.radiance.icd';
const STANCE_DURATION = 15 * 60;
const STRIDE_COST = 70;
const MAX_RADIANCE = 100;

export const zibai: CharacterKit = (input) => {
  const { constellation, ascension, party, element } = input;
  const talent = talentReader(input);
  const attack = attackReader(input);
  const gleam = party.moonsign >= 2;
  const c1 = constellation >= 1;
  const c2 = constellation >= 2;
  const c6 = constellation >= 6;
  const strides = c1 ? 5 : 4;

  // the game's hitHaltTime, every hit slows to a hitHaltTimeScale of 0.01
  const halt = (time: number, defenseHalt = true) => ({
    hitlag: { time, scale: 0.01, defenseHalt },
  });
  const atk = (offset: Frame, param: string, hitlag: Partial<HitDef>) =>
    hit(offset, 'normal', 'physical', [['atk', talent('combat1', param)]], {
      onFieldOnly: true,
      ...hitlag,
    });
  const def = (
    offset: Frame,
    attackType: 'normal' | 'skill' | 'burst',
    key: string,
    param: string
  ) =>
    hit(offset, attackType, attack(key), [['def', talent('combat2', param)]], {
      onFieldOnly: attackType === 'normal',
    });

  // the 4th normal attack of the stance also deals a Lunar hit
  const n4Lunar = hit(47, 'normal', 'geo', [['def', talent('combat2', 'param3')]], {
    direct: 'lunar-crystallize',
    tag: 'zibai.n4lunar',
  });
  const stride: HitDef[] = [
    hit(
      30,
      'skill',
      attack('Zibai_ElementalArt_Extra_Attack'),
      [['def', talent('combat2', 'param1')]],
      {
        tag: 'zibai.stride1',
        ...halt(0.02, false),
      }
    ),
    hit(34, 'skill', 'geo', [['def', talent('combat2', 'param2')]], {
      direct: 'lunar-crystallize',
      tag: 'zibai.stride2',
      ...halt(0.02, false),
    }),
  ];
  const burst: HitDef[] = [
    hit(95, 'burst', attack('Zibai_ElementalBurst_RealAttack'), [
      ['def', talent('combat3', 'param1')],
    ]),
    hit(95, 'burst', 'geo', [['def', talent('combat3', 'param2')]], {
      direct: 'lunar-crystallize',
    }),
  ];

  // one member of her element is herself
  const others = party.elements.filter((_, i) => i !== party.elements.indexOf(element));
  const geo = others.filter((e) => e === 'geo').length;
  const hydro = others.filter((e) => e === 'hydro').length;

  const effects: EffectDef[] = [
    { id: STANCE, appliesTo: 'self', duration: STANCE_DURATION, hitlag: true, modifiers: [] },
    {
      // Layered Peaks Pierce the Clouds
      id: 'zibai.a4',
      appliesTo: 'self',
      modifiers:
        ascension >= 4
          ? [
              { stat: 'defPct', value: talent('passive2', 'param1') * geo },
              { stat: 'em', value: talent('passive2', 'param2') * hydro },
            ]
          : [],
    },
    {
      id: 'zibai.moonsign',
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
    {
      // Selenic Descent: flat damage on the second hit of the Stride
      id: A1_EFFECT,
      appliesTo: 'self',
      duration: talent('passive1', 'param2') * 60,
      hitlag: true,
      modifiers:
        ascension >= 1
          ? [
              {
                stat: 'reactionAdditive',
                value: {
                  fromStat: 'def',
                  ratio: c2 && gleam ? 5.5 : talent('passive1', 'param1'),
                },
                only: { tags: ['zibai.stride2'] },
              },
            ]
          : [],
    },
    {
      id: 'zibai.c1',
      appliesTo: 'self',
      duration: STANCE_DURATION,
      charges: 1,
      hitlag: true,
      modifiers: [{ stat: 'reactionBonus', value: 2.2, only: { tags: ['zibai.stride2'] } }],
    },
    {
      id: C2_EFFECT,
      appliesTo: 'team',
      duration: STANCE_DURATION,
      hitlag: true,
      modifiers: [
        { stat: 'reactionBonus', value: 0.3, only: { reactions: ['lunar-crystallize'] } },
      ],
    },
    {
      // the next 4th hit's Lunar damage is 250%
      id: 'zibai.c4',
      appliesTo: 'self',
      duration: 30 * 60,
      charges: 1,
      modifiers: [{ stat: 'baseMultiplier', value: 1.5, only: { tags: ['zibai.n4lunar'] } }],
    },
    {
      // one stack per point of Radiance consumed above 70
      id: 'zibai.c6',
      appliesTo: 'self',
      duration: 3 * 60,
      hitlag: true,
      modifiers: [{ stat: 'elevation', value: 0.016, only: { reactions: ['lunar-crystallize'] } }],
    },
    { id: RADIANCE_ICD, appliesTo: 'self', duration: 4 * 60, hitlag: true, modifiers: [] },
  ];

  const addRadiance = (context: ListenerContext, amount: number) => {
    if (context.count('radiance', amount * (c6 ? 1.5 : 1)) > MAX_RADIANCE) {
      context.resetCount('radiance');
      context.count('radiance', MAX_RADIANCE);
    }
  };
  const lunarCrystallize = (context: ListenerContext) => {
    if (context.isActive(STANCE) && !context.isActive(RADIANCE_ICD)) {
      context.apply(RADIANCE_ICD);
      addRadiance(context, 35);
    }
  };
  // Radiance builds 10 per second while the stance entered last is up
  const tick = (entry: number) => (context: ListenerContext) => {
    if (context.isActive(STANCE) && context.count('entries', 0) === entry) {
      addRadiance(context, 1);
      context.later(6, tick(entry));
    }
  };

  const enterStance = (context: ListenerContext) => {
    const entry = context.count('entries');
    context.resetCount('strides');
    context.resetCount('radiance');
    context.later(18, (later) => {
      later.apply(STANCE);
      later.apply(A1_EFFECT);
      if (c1) {
        addRadiance(later, MAX_RADIANCE);
        later.apply('zibai.c1');
      }
      if (c2) {
        later.apply(C2_EFFECT);
      }
      later.later(6, tick(entry));
    });
  };

  const useStride = (context: ListenerContext) => {
    const radiance = context.count('radiance', 0);
    if (radiance < STRIDE_COST) {
      context.warn(
        `Zibai has ${Math.floor(radiance)} Radiance, Spirit Steed's Stride needs ${STRIDE_COST}`
      );
    }
    context.remove(RADIANCE_ICD);
    if (c6) {
      context.apply('zibai.c6', Math.max(radiance - STRIDE_COST, 0));
      context.resetCount('radiance');
    } else {
      context.count('radiance', -Math.min(radiance, STRIDE_COST));
    }
    if (context.count('strides') >= strides) {
      context.remove(STANCE);
    }
  };

  const listeners: Listener[] = [
    // only the hits of the Lunar Phase Shift are tagged
    particleDrop('geo', particleCounts(input, 'DropElemBall')[0], 2 * 60, (hit) =>
      ['zibai.normal', 'zibai.n4lunar', 'zibai.stride1', 'zibai.stride2'].includes(hit.tag ?? '')
    ),
    {
      on: 'ability',
      run: (event, context) => {
        if (event.member !== context.owner) {
          return;
        }
        if (event.ability === 'skill') {
          if (context.isActive(STANCE)) {
            useStride(context);
          } else {
            enterStance(context);
          }
        } else if (event.ability === 'burst') {
          context.extend(STANCE, 1.7 * 60);
          context.extend(C2_EFFECT, 1.7 * 60);
        }
      },
    },
    {
      on: 'effectEnd',
      run: (event, context) => {
        if (event.effectId === STANCE && event.source === context.owner) {
          context.remove(C2_EFFECT);
        }
      },
    },
    {
      // leaving the field ends the stance and its radiance ticks
      on: 'swap',
      run: (event, context) => {
        if (event.from === context.owner) {
          context.count('entries');
          context.remove(STANCE);
          context.remove('zibai.c4');
        }
      },
    },
    {
      on: 'damage',
      run: (event, context) => {
        if (event.member !== context.owner) {
          return;
        }
        const { attackType, tag } = event.hit;
        if (context.isActive(STANCE) && attackType === 'normal') {
          if (context.offCooldown('radiance.normal', 30)) {
            addRadiance(context, 5);
          }
        }
        if (constellation >= 4 && tag?.startsWith('zibai.stride')) {
          context.apply('zibai.c4');
        }
      },
    },
    {
      on: 'reaction',
      run: (event, context) => {
        if (event.reaction === 'lunar-crystallize') {
          lunarCrystallize(context);
        }
      },
    },
    { on: 'harmony', run: (_, context) => context.apply(A1_EFFECT) },
  ];

  const frames = {
    n1: normalFrames(11, 40, { n2: 18 }),
    n2: normalFrames(12, 36, { n3: 18 }),
    n3: normalFrames(27, 45, { n4: 40 }),
    n4: normalFrames(27, 67, { n1: 57 }),
  };
  const shifted = (offset: Frame, key: string, param: string, hitlag: Partial<HitDef>) => ({
    ...def(offset, 'normal', key, param),
    tag: 'zibai.normal',
    ...hitlag,
  });
  const normals: [keyof typeof frames, HitDef[], HitDef[]][] = [
    ['n1', [atk(11, 'param1', halt(0.01))], [shifted(11, 'ATK01_Special', 'param6', halt(0.01))]],
    ['n2', [atk(12, 'param2', halt(0.02))], [shifted(12, 'ATK02_Special', 'param7', halt(0.02))]],
    [
      'n3',
      [atk(17, 'param3', halt(0.02)), atk(27, 'param4', halt(0.01, false))],
      [
        shifted(17, 'ATK03_1_Special', 'param8', halt(0.02)),
        shifted(27, 'ATK03_2_Special', 'param9', halt(0.02, false)),
      ],
    ],
    [
      'n4',
      [atk(27, 'param5', halt(0.03))],
      [shifted(27, 'ATK04_Special', 'param10', halt(0.03)), ...(gleam ? [n4Lunar] : [])],
    ],
  ];

  const abilities: AbilityDef[] = [
    ...normals.flatMap(([id, plain, stance]): AbilityDef[] => [
      { id, hits: plain, effects: [], frames: frames[id] },
      { id, requires: STANCE, hits: stance, effects: [], frames: frames[id] },
    ]),
    {
      // enters the Lunar Phase Shift
      id: 'skill',
      kind: 'skill',
      hits: [],
      effects: [],
      cooldown: talent('combat2', 'param5') * 60,
      frames: { default: 52, n1: 28, skill: 28, burst: 29 },
    },
    {
      // Spirit Steed's Stride, the special skills have no cooldown
      id: 'skill',
      kind: 'skill',
      requires: STANCE,
      hits: stride,
      effects: [],
      frames: { default: 61, n1: 45, skill: 54, burst: 45 },
    },
    {
      id: 'burst',
      kind: 'burst',
      cooldown: talent('combat3', 'param3') * 60,
      energyCost: talent('combat3', 'param4'),
      hits: burst,
      effects: [],
      frames: { default: 103, n1: 97, skill: 98, swap: 96 },
    },
  ];

  return {
    abilities,
    effects,
    enables: ['lunar-crystallize'],
    permanent: ['zibai.a4', 'zibai.moonsign'],
    listeners,
  };
};
