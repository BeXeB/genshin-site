import zibaiJson from '../../../../assets/json/characters/zibai.json';
import zibaiAttacks from '../../../../assets/json/attacks/zibai.json';
import flute from '../../../../assets/json/weapons/fluteofezpitzal.json';
import { Character } from '../../../_models/character';
import { Weapon } from '../../../_models/weapons';
import { buildDefs } from '../../../_engine/calc/registry';
import { GameData } from '../../../_engine/calc/setup';
import { simulate } from '../../../_engine/calc/simulate';
import { illugaSetup, testData } from '../../../_engine/calc/test-data';
import { runTimeline } from '../../../_engine/calc/combat/timeline';
import { Action, CharacterAttackData, MemberSetup, Setup } from '../../../_engine/calc/types';
import { KITS } from '../../index';

const ZIBAI = 10000126;
const FLUTE = 11431;

describe('Zibai', () => {
  const data: GameData = testData();
  data.characters[ZIBAI] = zibaiJson as unknown as Character;
  data.weapons[FLUTE] = flute as unknown as Weapon;
  data.attacks[ZIBAI] = zibaiAttacks as CharacterAttackData;

  const zibaiSetup = (constellation: number): MemberSetup => ({
    ...illugaSetup(),
    characterId: ZIBAI,
    constellation,
    weapon: { weaponId: FLUTE, level: 90, ascension: 6, refinement: 1 },
    artifacts: [],
  });

  const cast = (ability: string): Action => ({
    type: 'ability',
    member: 0,
    ability,
  });

  const wait = (frames: number): Action => ({ type: 'wait', frames });

  function run(constellation: number, actions: Action[]) {
    const setup: Setup = {
      team: [zibaiSetup(constellation), { ...illugaSetup(), constellation: 0 }],
      enemy: { level: 100, resistance: {} },
      duration: 1500,
      actions,
    };
    const { defs } = buildDefs(setup, data, KITS);
    const timeline = runTimeline(setup, defs, {}, data.icdGroups);
    return { events: simulate(setup, data, defs).events, ...timeline };
  }

  it('uses the Phase Shift attacks and Stride only inside the stance', () => {
    const { events } = run(0, [cast('n1'), wait(40), cast('skill'), wait(60), cast('n4')]);

    expect(events.map((e) => e.label)).toEqual(['n1', 'n4 #1', 'n4 #2']);
  });

  it('starts a C1 Stride at once from its 100 starting Radiance', () => {
    // C1 enters with 100 Radiance, so its first Stride does not wait for the gate
    const { log, warnings } = run(1, [cast('skill'), wait(100), cast('skill')]);

    expect(log.some((e) => e.type === 'hit' && e.label === 'skill #1')).toBeTrue();
    expect(warnings.some((w) => w.includes('needs 70 radiance'))).toBeFalse();
  });

  it('ends the stance when its time runs out', () => {
    const { log } = run(1, [cast('skill')]);

    expect(log.some((e) => e.type === 'effectEnd' && e.effectId === 'zibai.stance')).toBeTrue();
  });

  it('waits for 70 Radiance before a Stride, the first one too', () => {
    // Radiance gains 1 on entry and then 1 every 6 frames, so 70 comes at frame 18 + 69 * 6
    const { log, warnings } = run(0, [cast('skill'), cast('skill')]);

    const first = log.find((e) => e.type === 'hit' && e.label === 'skill #1');

    expect(first?.frame).toBe(462);
    expect(warnings).toEqual(['actions[1]: skill needs 70 radiance, so it waits 404 frames']);
  });

  it('boosts the next Lunar 4th hit after a Stride at C4', () => {
    const lunar = (constellation: number) =>
      run(constellation, [
        cast('skill'),
        wait(100),
        cast('skill'),
        wait(100),
        cast('n4'),
      ]).events.find((e) => e.label === 'n4 #2')!;

    expect(lunar(4).activeEffects).toContain('zibai.c4');
    expect(lunar(3).activeEffects).not.toContain('zibai.c4');
  });

  it('ends the stance on leaving the field', () => {
    const { log } = run(2, [cast('skill'), wait(100), { type: 'swap', member: 1 }]);
    const removed = log.flatMap((e) =>
      e.type === 'effectEnd' && e.reason === 'removed' ? [e.effectId] : []
    );

    expect(removed).toContain('zibai.stance');
    expect(removed).toContain('zibai.c2');
  });
});
