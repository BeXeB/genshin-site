import { combineDefs, runTimeline } from '../../../_engine/calc/combat/timeline';
import { CharacterDef, Setup, WeaponKit } from '../../../_engine/calc/types';
import { goldenFrostboundOath } from './goldenfrostboundoath';

/** An ability that causes a Moondrift Harmony without hitting anything itself */
const harmonist: CharacterDef = {
  abilities: [{ id: 'harmony', frames: { default: 0 }, hits: [], effects: [] }],
  effects: [],
  listeners: [
    {
      on: 'ability',
      run: (event, context) => {
        if (event.member === context.owner) {
          context.harmony([context.owner]);
        }
      },
    },
  ],
};

const wearer = combineDefs(
  harmonist,
  goldenFrostboundOath({ refinement: 1, toggles: {} } as unknown as Parameters<WeaponKit>[0])
);

/** The buffs that start when `member` causes a Harmony, the first member wears the bow */
function buffs(member: number) {
  const setup: Setup = {
    team: [],
    enemy: { level: 100, resistance: {} },
    duration: 100,
    actions: [{ type: 'ability', member, ability: 'harmony' }],
  };
  return runTimeline(setup, [wearer, harmonist]).log.flatMap((e) =>
    e.type === 'effectStart' && e.effectId !== 'oath.def' ? [[e.frame, e.effectId]] : []
  );
}

describe('goldenFrostboundOath', () => {
  it('triggers from a Harmony hit of the wearer only', () => {
    expect(buffs(0)).toEqual([
      [23, 'oath.self'],
      [23, 'oath.others'],
    ]);
    expect(buffs(1)).toEqual([]);
  });
});
