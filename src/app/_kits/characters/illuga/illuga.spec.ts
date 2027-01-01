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

  it('starts Nightingale’s Song after the burst hit', () => {
    const { events } = run(solo(0, [cast(0, 'burst'), cast(100, 'skill')]));

    expect(events.map((e) => e.activeEffects)).toEqual([[], ['illuga.song']]);
  });

  it('summons Aedon every 7 stacks at C2 and ends C4 with the Song', () => {
    // 21 stacks: the 21 skills that use up the Song's charges
    const skills = Array.from({ length: 21 }, (_, i) => cast(100 + i * 50, 'skill'));
    const { events, log } = run(solo(6, [cast(0, 'burst'), ...skills]));

    expect(events.filter((e) => e.label === 'illuga.c2 aedon').length).toBe(3);
    const ended = log.flatMap((e) => (e.type === 'effectEnd' ? [`${e.effectId} ${e.reason}`] : []));
    expect(ended).toContain('illuga.song charges');
    expect(ended).toContain('illuga.c4 removed');
  });

  it('counts the C2 stacks from the Song, not the burst hit', () => {
    const skills = [100, 150, 200, 250, 300, 350].map((at) => cast(at, 'skill'));
    const { events } = run(solo(2, [cast(0, 'burst'), ...skills]));

    expect(events.filter((e) => e.label === 'illuga.c2 aedon').length).toBe(0);
  });

  it('restarts the C2 count when a recast starts the Song again', () => {
    // 5 stacks, the second burst's hit adds one while the old Song is still up, then the new Song resets the count
    const skills = [100, 150, 200, 250, 300].map((at) => cast(at, 'skill'));
    const { events } = run(
      solo(2, [
        cast(0, 'burst'),
        ...skills,
        cast(340, 'burst'),
        cast(420, 'skill'),
        cast(470, 'skill'),
      ])
    );

    expect(events.filter((e) => e.label === 'illuga.c2 aedon').length).toBe(0);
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
