/**
 * Artifact set bonuses.
 *
 * Behaviour adapted from gcsim (https://github.com/genshinsim/gcsim), internal/artifacts at commit
 * f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in
 * TypeScript, see THIRD_PARTY_NOTICES.md.
 */
import { Modifier, Reaction, SetKit } from '../types';

export const LUNAR: Reaction[] = ['lunar-charged', 'lunar-crystallize', 'lunar-bloom'];

export const aubadeOfMorningstarAndMoon: SetKit = ({ pieces, party }) => {
  const lunarBonus: Modifier = {
    stat: 'reactionBonus',
    value: party.moonsign >= 2 ? 0.6 : 0.2,
    only: { reactions: LUNAR },
  };
  return {
    effects: [
      { id: 'aubade.2pc', appliesTo: 'self', modifiers: [{ stat: 'em', value: 80 }] },
      // the 4 piece bonus counts off the field and for 3 s after swapping in
      { id: 'aubade.offField', appliesTo: 'offField', modifiers: [lunarBonus] },
      { id: 'aubade.swapIn', appliesTo: 'self', duration: 3 * 60, modifiers: [lunarBonus] },
    ],
    permanent: [
      ...(pieces >= 2 ? ['aubade.2pc'] : []),
      ...(pieces >= 4 ? ['aubade.offField'] : []),
    ],
    listeners:
      pieces < 4
        ? []
        : [
            {
              on: 'swap',
              run: (event, context) => {
                if (event.to === context.owner) {
                  context.apply('aubade.swapIn');
                } else if (event.from === context.owner) {
                  context.remove('aubade.swapIn');
                }
              },
            },
          ],
  };
};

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
