/** The passive every Favonius weapon shares */
import { WeaponKit } from '../../_engine/calc/types';

/** Favonius: 3 neutral particles from a CRIT hit, the chance counts as met */
export const favonius: WeaponKit = ({ refinement }) => ({
  effects: [],
  listeners: [
    {
      on: 'damage',
      run: (event, context) => {
        const cooldown = (13.5 - 1.5 * refinement) * 60;
        if (event.member === context.owner && context.offCooldown('favonius', cooldown)) {
          context.particles(3, 'neutral');
        }
      },
    },
  ],
});
