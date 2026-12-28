import { buildDefs } from '../../../_engine/calc/registry';
import { simulate } from '../../../_engine/calc/simulate';
import { columbinaSetup, illugaSetup, testData } from '../../../_engine/calc/test-data';
import { Action, AbilityDef, CharacterDef, Element, Setup } from '../../../_engine/calc/types';
import { KITS } from '../../index';

describe('Columbina', () => {
  const data = testData();

  // a second member whose Geo hits cause Lunar-Crystallize and Dendro hits Lunar-Bloom
  const hit = (id: string, element: Element): AbilityDef => ({
    id,
    hits: [{ offset: 0, attackType: 'skill', element, gauge: 1, scaling: [] }],
    effects: [],
  });
  const partner: CharacterDef = {
    abilities: [hit('geo', 'geo'), hit('dendro', 'dendro')],
    effects: [],
  };
  const react = (frame: number, ability = 'geo'): Action => ({
    frame,
    type: 'ability',
    member: 1,
    ability,
  });

  function run(actions: Action[], constellation = 0) {
    const setup: Setup = {
      team: [{ ...columbinaSetup(), constellation }, illugaSetup()],
      enemy: { level: 100, resistance: {} },
      duration: 1500,
      actions,
    };
    const { defs, warnings } = buildDefs(setup, data, KITS);
    return { ...simulate(setup, data, [defs[0], partner]), warnings };
  }

  const cast = (frame: number, ability: string): Action => ({
    frame,
    type: 'ability',
    member: 0,
    ability,
  });
  const skill = cast(0, 'skill');
  const swap: Action = { frame: 25, type: 'swap', member: 1 };

  it('fills gravity into Gravity Interference while Lunar reactions keep coming', () => {
    const { events } = run([skill, swap, ...[30, 130, 230, 330].map((at) => react(at))]);
    const interferences = events.filter((e) => e.label === 'columbina.interference');

    // gathering starts at frame 30, 60 gravity takes 360 frames, the hit lands 43 later
    expect(interferences.map((e) => e.frame)).toEqual([433]);
  });

  it('stops filling 2 s after the last Lunar reaction', () => {
    const { events } = run([skill, swap, react(30)]);

    expect(events.some((e) => e.label === 'columbina.interference')).toBeFalse();
  });

  it('C1 causes an Interference right from the skill', () => {
    const { events } = run([skill], 1);
    const interference = events.find((e) => e.label === 'columbina.interference')!;

    // the strike lands at 21 and the Interference 43 later
    expect(interference.frame).toBe(64);
    expect(interference.activeEffects).toContain('columbina.elevation');
  });

  it('C4 boosts the Interference damage', () => {
    const interference = (constellation: number) =>
      run([skill], constellation).events.find((e) => e.label === 'columbina.interference')!;
    const boosted = interference(4);

    expect(boosted.activeEffects).toContain('columbina.c4');
    expect(boosted.damage[0].expected).toBeGreaterThan(interference(3).damage[0].expected * 1.3);
  });

  it('C2 shares her HP with the active member after an Interference', () => {
    const { events } = run([skill, swap, react(100)], 2);
    const hit = events.find((e) => e.frame === 100)!;

    // no Gravity yet, so the team's Geo makes it a Lunar-Crystallize one
    expect(hit.activeEffects).toContain('columbina.c2.lunar-crystallize');
  });

  it('C6 raises CRIT DMG of the reaction elements in the Lunar Domain', () => {
    const { events } = run([cast(0, 'burst'), swap, react(150), react(160)], 6);
    const hit = events.find((e) => e.frame === 160)!;

    expect(hit.activeEffects).toContain('columbina.c6.geo');
    expect(hit.activeEffects).not.toContain('columbina.c6.electro');
  });

  it('turns a charged attack into Moondew Cleanse while she holds Dew', () => {
    const plain = run([cast(0, 'charged')]).events;
    // one Lunar-Bloom builds a Verdant Dew within 149 frames
    const { events } = run([
      skill,
      swap,
      react(30, 'dendro'),
      { frame: 200, type: 'swap', member: 0 },
      cast(200, 'charged'),
      cast(400, 'charged'),
    ]);

    const labels = events
      .filter((e) => e.label.startsWith('charged'))
      .map((e) => `${e.label} ${e.frame}`);

    expect(plain.map((e) => e.label)).toEqual(['charged']);
    // the Dew is spent, so the second one is a plain charged attack again
    expect(labels).toEqual(['charged #1 250', 'charged #2 258', 'charged #3 280', 'charged 457']);
  });
});
