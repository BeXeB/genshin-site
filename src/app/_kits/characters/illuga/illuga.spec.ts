import { buildDefs } from '../../../_engine/calc/registry';
import { simulate } from '../../../_engine/calc/simulate';
import { columbinaSetup, illugaSetup, testData } from '../../../_engine/calc/test-data';
import { runTimeline } from '../../../_engine/calc/combat/timeline';
import { Action, CharacterDef, Setup } from '../../../_engine/calc/types';
import { KITS } from '../../index';

describe('Illuga', () => {
  const data = testData();

  function solo(constellation: number, actions: Action[]): Setup {
    return {
      team: [{ ...illugaSetup(), constellation }],
      enemy: { level: 100, resistance: {} },
      duration: 1500,
      actions,
    };
  }

  const cast = (frame: number, ability: string, member = 0): Action => ({
    frame,
    type: 'ability',
    member,
    ability,
  });

  function run(setup: Setup) {
    const { defs } = buildDefs(setup, data, KITS);
    const { log } = runTimeline(setup, defs, {}, data.icdGroups);
    return { events: simulate(setup, data, defs).events, log };
  }

  it('boosts his own burst hit with Nightingale’s Song', () => {
    const { events } = run(solo(0, [cast(0, 'burst'), cast(100, 'skill')]));

    expect(events.map((e) => e.activeEffects)).toEqual([['illuga.song'], ['illuga.song']]);
  });

  it('summons Aedon every 7 stacks at C2 and ends C4 with the Song', () => {
    // 21 stacks: the burst hit and 20 skills
    const skills = Array.from({ length: 20 }, (_, i) => cast(100 + i * 50, 'skill'));
    const { events, log } = run(solo(6, [cast(0, 'burst'), ...skills]));

    expect(events.filter((e) => e.label === 'illuga.c2 aedon').length).toBe(3);
    const ended = log.flatMap((e) => (e.type === 'effectEnd' ? [`${e.effectId} ${e.reason}`] : []));
    expect(ended).toContain('illuga.song charges');
    expect(ended).toContain('illuga.c4 removed');
  });

  it('gives the Oath to the other members only', () => {
    const [def] = buildDefs(solo(6, []), data, KITS).defs;
    const other: CharacterDef = {
      abilities: [
        {
          id: 'geo',
          hits: [{ offset: 0, attackType: 'skill', element: 'geo', scaling: [] }],
          effects: [],
        },
      ],
      effects: [],
    };
    const setup = solo(6, [
      cast(0, 'skill'),
      { frame: 40, type: 'swap', member: 1 },
      cast(50, 'geo', 1),
    ]);
    setup.team.push(columbinaSetup());
    const [own, theirs] = simulate(setup, data, [def, other]).events;

    expect(own.activeEffects).not.toContain('illuga.oath');
    expect(theirs.activeEffects).toContain('illuga.oath');
  });
});
