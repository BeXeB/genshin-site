/**
 * Illuga.
 *
 * Frame data and behaviour adapted from gcsim (https://github.com/genshinsim/gcsim),
 * internal/characters/illuga at commit f9fe5f2d. Copyright (c) 2021 The gcsim contributors,
 * AGPL-3.0-or-later. Rewritten in TypeScript, see THIRD_PARTY_NOTICES.md.
 *
 * Not modelled: charged and plunge attacks, Geo Construct stacks of the burst.
 */
import {
  AbilityDef,
  AttackType,
  CharacterKit,
  EffectDef,
  Modifier,
} from '../../../_engine/calc/types';
import {
  Application,
  ATTACKS,
  attackReader,
  hit,
  normalFrames,
  particleCounts,
  particleDrop,
  talentReader,
} from '../../helpers';

const SONG = 'illuga.song';
/** C2 summons Aedon for every 7 stacks used */
const C2_STACKS = 7;
/** the Song starts after the burst hit (frame 48): 0.84 of the 64 frame animation */
const SONG_START = 54;

export const illuga: CharacterKit = (input) => {
  const { constellation, ascension, party } = input;
  const talent = talentReader(input);
  const attack = attackReader(input);
  const gleam = party.moonsign >= 2;
  const c6 = constellation >= 6;

  // Demonhunter's Dusk: tiers for 1, 2 and 3 Hydro or Geo members, Illuga included
  const tier =
    ascension >= 4
      ? Math.min(party.elements.filter((e) => e === 'hydro' || e === 'geo').length, 3)
      : 0;
  const a4 = (first: number) => (tier ? talent('passive2', `param${first + tier - 1}`) : 0);

  const geo = (
    offset: number,
    attackType: AttackType,
    application: Application,
    em: number,
    def: number
  ) =>
    hit(offset, attackType, application, [
      ['em', em],
      ['def', def],
    ]);
  // `time` and `scale` are the game's hitHaltTime and hitHaltTimeScale
  const physical = (offset: number, param: string, time: number, defenseHalt = true) =>
    hit(offset, 'normal', 'physical', [['atk', talent('combat1', param)]], {
      onFieldOnly: true,
      hitlag: { time, scale: 0.01, defenseHalt },
    });

  const oath = (offset: number) => ({ offset, effectId: 'illuga.oath' });
  const oathModifiers: Modifier[] = [
    {
      stat: 'cr',
      value: c6 ? 0.1 : talent('passive1', 'param1'),
      only: { elements: ['geo'] },
    },
    {
      stat: 'cd',
      value: c6 ? 0.3 : talent('passive1', 'param2'),
      only: { elements: ['geo'] },
    },
  ];
  if (gleam) {
    oathModifiers.push({ stat: 'em', value: c6 ? 80 : talent('passive1', 'param5') });
  }

  const effects: EffectDef[] = [
    {
      id: 'illuga.oath',
      appliesTo: 'others',
      duration: 20 * 60,
      modifiers: ascension >= 1 ? oathModifiers : [],
    },
    {
      // Nightingale's Song: flat damage on the Geo attacks of the character on the field
      id: SONG,
      appliesTo: 'onField',
      duration: talent('combat3', 'param7') * 60,
      charges: talent('combat3', 'param5'),
      hitlag: true,
      modifiers: [
        {
          stat: 'flatDmg',
          value: { fromStat: 'em', ratio: talent('combat3', 'param3') + a4(1) },
          only: { elements: ['geo'], attackTypes: ATTACKS },
        },
        {
          // direct Lunar hits take their flat damage here
          stat: 'reactionAdditive',
          value: { fromStat: 'em', ratio: talent('combat3', 'param4') + a4(4) },
          only: { reactions: ['lunar-crystallize'], attackTypes: ATTACKS },
        },
      ],
    },
    {
      id: 'illuga.c4',
      appliesTo: 'onField',
      duration: talent('combat3', 'param7') * 60,
      hitlag: true,
      modifiers: [{ stat: 'defFlat', value: 200 }],
    },
  ];

  const aedon = geo(0, 'burst', attack('Illuga_Constellation_6_Bullet'), 4, 2);
  const particles = particleCounts(input, 'Illuga_ElementalArt_DropBall');
  const skillHit = (offset: number, key: string, em: string, def: string) => ({
    ...geo(offset, 'skill', attack(key), talent('combat2', em), talent('combat2', def)),
    tag: 'illuga.skill',
  });

  const abilities: AbilityDef[] = [
    {
      id: 'n1',
      kind: 'normal',
      hits: [physical(13, 'param1', 0.03)],
      effects: [],
      frames: normalFrames(13, 30, { n2: 14 }),
    },
    {
      id: 'n2',
      kind: 'normal',
      hits: [physical(16, 'param2', 0.03)],
      effects: [],
      frames: normalFrames(16, 33, { n3: 21 }),
    },
    {
      id: 'n3',
      kind: 'normal',
      hits: [physical(20, 'param3', 0.06), physical(32, 'param4', 0, false)],
      effects: [],
      frames: normalFrames(32, 57, { n4: 45 }),
    },
    {
      id: 'n4',
      kind: 'normal',
      hits: [physical(43, 'param5', 0.09)],
      effects: [],
      frames: normalFrames(43, 80, { n1: 66 }),
    },
    {
      id: 'skill',
      kind: 'skill',
      hits: [skillHit(27, 'Illuga_ElementalArt_Click_Bullet', 'param1', 'param2')],
      effects: [oath(24)],
      cooldown: talent('combat2', 'param5') * 60,
      frames: { default: 47, n1: 38, burst: 38, swap: 36 },
    },
    {
      id: 'skill.hold',
      kind: 'skill',
      hits: [skillHit(36, 'Illuga_ElementalArt_Charge_Bullet', 'param3', 'param4')],
      effects: [oath(33)],
      cooldown: talent('combat2', 'param5') * 60,
      frames: { default: 58, n1: 50, burst: 50, swap: 49 },
    },
    {
      id: 'burst',
      kind: 'burst',
      cooldown: talent('combat3', 'param8') * 60,
      energyCost: talent('combat3', 'param9'),
      hits: [
        geo(
          48,
          'burst',
          attack('Illuga_ElementalBurst_Attack'),
          talent('combat3', 'param1'),
          talent('combat3', 'param2')
        ),
      ],
      effects: [
        oath(0),
        { offset: SONG_START, effectId: SONG },
        ...(constellation >= 4 ? [{ offset: SONG_START, effectId: 'illuga.c4' }] : []),
      ],
      frames: { default: 65, swap: 62 },
    },
  ];

  return {
    abilities,
    effects,
    listeners: [
      particleDrop(
        'geo',
        (particles[0] + particles[1]) / 2,
        30,
        (hit) => hit.tag === 'illuga.skill'
      ),
      {
        // C1: a Geo reaction he triggers on the field
        on: 'reaction',
        run: (event, context) => {
          const geo = ['crystallize', 'lunar-crystallize'].includes(event.reaction);
          const own = event.contributors[0] === context.owner;
          const onField = context.state.activeMember === context.owner;
          if (constellation >= 1 && geo && own && onField) {
            if (context.offCooldown('c1', 15 * 60)) {
              context.energy(12);
            }
          }
        },
      },
      {
        on: 'effectEnd',
        run: (event, context) => {
          if (event.effectId === SONG && event.source === context.owner) {
            context.remove('illuga.c4');
            context.resetCount('c2');
          }
        },
      },
      {
        // a recast removes the old Song when the new one starts, which resets the count
        on: 'ability',
        run: (event, context) => {
          if (event.member === context.owner && event.ability === 'burst') {
            context.later(SONG_START, (later) => later.resetCount('c2'));
          }
        },
      },
      {
        on: 'chargeUsed',
        run: (event, context) => {
          const mine = event.effectId === SONG && event.source === context.owner;
          if (mine && constellation >= 2 && context.count('c2') % C2_STACKS === 0) {
            context.queueHit(aedon, 50, 'illuga.c2 aedon');
          }
        },
      },
    ],
  };
};
