/**
 * Golden Frostbound Oath.
 *
 * Behaviour adapted from gcsim (https://github.com/genshinsim/gcsim), internal/weapons at commit
 * f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in
 * TypeScript, see THIRD_PARTY_NOTICES.md.
 */
import { ListenerContext, WeaponKit } from '../../../_engine/calc/types';

export const goldenFrostboundOath: WeaponKit = ({ refinement, toggles }) => {
  const geo = (value: number) => [
    { stat: 'dmgBonus' as const, value, only: { elements: ['geo' as const] } },
    {
      stat: 'reactionBonus' as const,
      value,
      only: { reactions: ['lunar-crystallize' as const] },
    },
  ];
  // the others get their share while there are Moondrifts around
  const moondrifts = toggles['moondrifts'] !== false;
  const favor = (context: ListenerContext) => {
    context.apply('oath.self');
    if (moondrifts) {
      context.apply('oath.others');
    }
  };
  return {
    effects: [
      {
        id: 'oath.def',
        appliesTo: 'self',
        modifiers: [{ stat: 'defPct', value: 0.12 + 0.04 * refinement }],
      },
      {
        id: 'oath.self',
        appliesTo: 'self',
        duration: 6 * 60,
        modifiers: geo(0.3 + 0.1 * refinement),
      },
      {
        id: 'oath.others',
        appliesTo: 'others',
        duration: 6 * 60,
        modifiers: geo(0.15 + 0.05 * refinement),
      },
    ],
    permanent: ['oath.def'],
    listeners: [
      {
        on: 'damage',
        run: (event, context) => {
          const triggers =
            event.hit.attackType === 'skill' || event.hit.direct === 'lunar-crystallize';
          if (event.member === context.owner && triggers) {
            favor(context);
          }
        },
      },
      {
        // a Moondrift Harmony the wearer triggered
        on: 'reactionDamaged',
        run: (event, context) => {
          if (event.member === context.owner && event.reaction === 'lunar-crystallize') {
            favor(context);
          }
        },
      },
    ],
  };
};
