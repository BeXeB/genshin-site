/**
 * Aubade of Morningstar and Moon.
 *
 * Behaviour adapted from gcsim (https://github.com/genshinsim/gcsim), internal/artifacts at commit
 * f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in
 * TypeScript, see THIRD_PARTY_NOTICES.md.
 */
import { Modifier, SetKit } from '../../../_engine/calc/types';
import { LUNAR } from '../../helpers';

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
      {
        id: 'aubade.swapIn',
        appliesTo: 'self',
        duration: 3 * 60,
        hitlag: true,
        modifiers: [lunarBonus],
      },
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
