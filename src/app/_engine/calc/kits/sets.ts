/**
 * Artifact set bonuses.
 *
 * Behaviour adapted from gcsim (https://github.com/genshinsim/gcsim), internal/artifacts at commit
 * f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in
 * TypeScript, see THIRD_PARTY_NOTICES.md.
 */
import { Reaction, SetKit } from '../types';

export const LUNAR: Reaction[] = ['lunar-charged', 'lunar-crystallize', 'lunar-bloom'];

export const silkenMoonsSerenade: SetKit = ({ pieces, party }) => ({
  effects: [
    { id: 'serenade.2pc', appliesTo: 'self', modifiers: [{ stat: 'er', value: 0.2 }] },
    {
      // Gleaming Moon: Devotion, the same id for every wearer so it does not stack
      id: 'gleamingMoon.devotion',
      appliesTo: 'team',
      duration: 8 * 60,
      modifiers: [
        { stat: 'em', value: party.moonsign >= 2 ? 120 : 60 },
        { stat: 'reactionBonus', value: 0.1, only: { reactions: LUNAR } },
      ],
    },
  ],
  permanent: pieces >= 2 ? ['serenade.2pc'] : [],
  listeners:
    pieces < 4 || party.moonsign === 0
      ? []
      : [
          {
            on: 'damage',
            run: (event, context) => {
              if (event.member === context.owner && event.hit.element !== 'physical') {
                context.apply('gleamingMoon.devotion');
              }
            },
          },
        ],
});
