/**
 * Lightbearing Moonshard.
 *
 * Behaviour adapted from gcsim (https://github.com/genshinsim/gcsim), internal/weapons at commit
 * f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in
 * TypeScript, see THIRD_PARTY_NOTICES.md.
 */
import { WeaponKit } from '../../../_engine/calc/types';

export const lightbearingMoonshard: WeaponKit = ({ refinement }) => ({
  effects: [
    {
      id: 'moonshard.def',
      appliesTo: 'self',
      modifiers: [{ stat: 'defPct', value: 0.15 + 0.05 * refinement }],
    },
    {
      id: 'moonshard.lunar',
      appliesTo: 'self',
      duration: 5 * 60,
      hitlag: true,
      modifiers: [
        {
          stat: 'reactionBonus',
          value: 0.48 + 0.16 * refinement,
          only: { reactions: ['lunar-crystallize'] },
        },
      ],
    },
  ],
  permanent: ['moonshard.def'],
  listeners: [
    {
      on: 'ability',
      run: (event, context) => {
        if (event.member === context.owner && event.kind === 'skill') {
          context.apply('moonshard.lunar');
        }
      },
    },
  ],
});
