/**
 * The passive every Favonius weapon shares
 *
 * Proc rules follow gcsim (https://github.com/genshinsim/gcsim), internal/weapons/common at
 * commit f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later, see
 * THIRD_PARTY_NOTICES.md.
 */
import { ListenerContext, WeaponKit } from '../../_engine/calc/types';

/**
 * Favonius: a CRIT of the on-field wearer has a chance to make 3 neutral particles. Particles are
 * the average over that chance. Reaction damage counts when the wearer owns it
 */
export const favonius: WeaponKit = ({ refinement }) => {
  const chance = 0.5 + 0.1 * refinement;
  const cooldown = (13.5 - 1.5 * refinement) * 60;

  const roll = (member: number, critRate: number, context: ListenerContext) => {
    const { owner, state } = context;
    if (member !== owner || state.activeMember !== owner) {
      return;
    }
    const proc = context.chanceCooldown('favonius', cooldown, Math.min(critRate, 1) * chance);
    if (proc > 0) {
      context.particles(3 * proc, 'neutral');
    }
  };

  return {
    effects: [],
    listeners: [
      { on: 'damage', run: (event, context) => roll(event.member, event.critRate, context) },
      {
        on: 'reactionDamaged',
        run: (event, context) => roll(event.member, event.critRate, context),
      },
    ],
  };
};
