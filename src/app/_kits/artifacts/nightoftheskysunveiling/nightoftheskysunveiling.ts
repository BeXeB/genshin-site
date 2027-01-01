/**
 * Night of the Sky's Unveiling.
 *
 * Behaviour adapted from gcsim (https://github.com/genshinsim/gcsim), internal/artifacts at commit
 * f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in
 * TypeScript, see THIRD_PARTY_NOTICES.md.
 */
import { SetKit } from '../../../_engine/calc/types';
import { LUNAR } from '../../helpers';

export const nightOfTheSkysUnveiling: SetKit = ({ pieces, party }) => ({
  effects: [
    { id: 'sky.2pc', appliesTo: 'self', modifiers: [{ stat: 'em', value: 80 }] },
    {
      id: 'sky.cr',
      appliesTo: 'self',
      duration: 4 * 60,
      modifiers: [{ stat: 'cr', value: party.moonsign >= 2 ? 0.3 : 0.15 }],
    },
    {
      // Gleaming Moon: Intent, the same id for every wearer so it does not stack
      id: 'gleamingMoon.intent',
      appliesTo: 'team',
      duration: 4 * 60,
      modifiers: [{ stat: 'reactionBonus', value: 0.1, only: { reactions: LUNAR } }],
    },
  ],
  permanent: pieces >= 2 ? ['sky.2pc'] : [],
  listeners:
    pieces < 4 || party.moonsign === 0
      ? []
      : [
          {
            on: 'reaction',
            run: (event, context) => {
              if (LUNAR.includes(event.reaction) && context.state.activeMember === context.owner) {
                context.apply('sky.cr');
                context.apply('gleamingMoon.intent');
              }
            },
          },
        ],
});
