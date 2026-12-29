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

  it('leaves the stance after the last Stride and warns without Radiance', () => {
    // C1 enters with full Radiance and has five Strides, C0 has to build 70 first
    const strides = Array.from({ length: 5 }, () => [wait(100), cast('skill')]).flat();
    const c1 = run(1, [cast('skill'), ...strides, wait(200), cast('n1')]);
    const n1 = c1.events.find((e) => e.label === 'n1')!;

    expect(c1.events.filter((e) => e.label.startsWith('skill #2')).length).toBe(5);
    expect(n1).toBeDefined();
    expect(c1.log.some((e) => e.type === 'effectEnd' && e.effectId === 'zibai.stance')).toBeTrue();
    expect(run(0, [cast('skill'), wait(100), cast('skill')]).warnings[0]).toContain('needs 70');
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
