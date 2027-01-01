import zibaiJson from '../../../../assets/json/characters/zibai.json';
import zibaiAttacks from '../../../../assets/json/attacks/zibai.json';
import flute from '../../../../assets/json/weapons/fluteofezpitzal.json';
import { Character } from '../../../_models/character';
import { Weapon } from '../../../_models/weapons';
import { buildDefs } from '../../../_engine/calc/registry';
import { simulate } from '../../../_engine/calc/simulate';
import { columbinaSetup, illugaSetup, testData } from '../../../_engine/calc/test-data';
import { runTimeline } from '../../../_engine/calc/combat/timeline';
import { Action, CharacterAttackData, CharacterDef, Setup } from '../../../_engine/calc/types';
import { KITS } from '../../index';

const ZIBAI = 10000126;
const FLUTE = 11431;

describe('Illuga', () => {
  const data = testData();
  data.characters[ZIBAI] = zibaiJson as unknown as Character;
  data.attacks[ZIBAI] = zibaiAttacks as CharacterAttackData;
  data.weapons[FLUTE] = flute as unknown as Weapon;

  function solo(constellation: number, actions: Action[]): Setup {
    return {
      team: [{ ...illugaSetup(), constellation }],
      enemy: { level: 100, resistance: {} },
      duration: 1500,
      actions,
    };
  }

  const cast = (ability: string, member = 0): Action => ({
    type: 'ability',
    member,
    ability,
  });

  const wait = (frames: number): Action => ({ type: 'wait', frames });

  function run(setup: Setup) {
    const { defs } = buildDefs(setup, data, KITS);
    const { log, warnings } = runTimeline(setup, defs, {}, data.icdGroups);
    return { events: simulate(setup, data, defs).events, log, warnings };
  }

  it('waits for the burst cooldown before the second burst', () => {
    const { log, warnings } = run(solo(0, [cast('burst'), wait(600), cast('burst')]));

    expect(log.filter((e) => e.type === 'ability').map((e) => e.frame)).toEqual([0, 900]);
    expect(warnings.some((w) => w.includes('burst is on cooldown'))).toBe(true);
  });

  it('starts Nightingale’s Song after the burst hit', () => {
    const { events } = run(solo(0, [cast('burst'), wait(100), cast('skill')]));

    expect(events.map((e) => e.activeEffects)).toEqual([[], ['illuga.song']]);
  });

  it('does not summon Aedon before 7 Song stacks', () => {
    // the Song counts Geo hits, and a rotation reaches only 3: the burst and the skill twice (15s cooldown)
    const { events, log } = run(
      solo(2, [cast('burst'), wait(100), cast('skill'), wait(900), cast('skill')])
    );

    expect(events.length).toBe(3);
    expect(events.filter((e) => e.label === 'illuga.c2 aedon').length).toBe(0);
    const ended = log.flatMap((e) => (e.type === 'effectEnd' ? [`${e.effectId} ${e.reason}`] : []));
    expect(ended).not.toContain('illuga.song charges');
  });

  it('summons Aedon on the 7th Song charge, with Zibai’s Geo hits using charges too', () => {
    // the burst hit is before the Song starts, so it does not count: Stride 2 (both hits Geo), Stance normals 1 + 1 + 2 (n3 has two hits) + 1
    const setup: Setup = {
      team: [
        { ...illugaSetup(), constellation: 2 },
        {
          ...illugaSetup(),
          characterId: ZIBAI,
          weapon: { weaponId: FLUTE, level: 90, ascension: 6, refinement: 1 },
          artifacts: [],
        },
      ],
      enemy: { level: 100, resistance: {} },
      duration: 1500,
      actions: [
        cast('burst'),
        wait(100),
        { type: 'swap', member: 1 },
        wait(20),
        cast('skill', 1),
        wait(80),
        cast('skill', 1),
        wait(100),
        cast('n1', 1),
        wait(60),
        cast('n2', 1),
        wait(60),
        cast('n3', 1),
        wait(60),
        cast('n1', 1),
      ],
    };
    const { events, log } = run(setup);

    expect(log.filter((e) => e.type === 'chargeUsed').length).toBe(7);
    expect(events.filter((e) => e.label === 'illuga.c2 aedon').length).toBe(1);
  });

  it('gives the Oath to the other members only', () => {
    const [def] = buildDefs(solo(6, []), data, KITS).defs;
    const other: CharacterDef = {
      abilities: [
        {
          id: 'geo',
          frames: { default: 0 },
          hits: [{ offset: 0, attackType: 'skill', element: 'geo', scaling: [] }],
          effects: [],
        },
      ],
      effects: [],
    };
    const setup = solo(6, [
      cast('skill'),
      wait(40),
      { type: 'swap', member: 1 },
      wait(10),
      cast('geo', 1),
    ]);
    setup.team.push(columbinaSetup());
    const [own, theirs] = simulate(setup, data, [def, other]).events;

    expect(own.activeEffects).not.toContain('illuga.oath');
    expect(theirs.activeEffects).toContain('illuga.oath');
  });
});
