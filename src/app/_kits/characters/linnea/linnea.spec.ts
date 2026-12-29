import { buildDefs } from '../../../_engine/calc/registry';
import { simulate } from '../../../_engine/calc/simulate';
import { FAVONIUS_WARBOW, LINNEA, illugaSetup, testData } from '../../../_engine/calc/test-data';
import { runTimeline } from '../../../_engine/calc/combat/timeline';
import { Action, ArtifactSetup, MemberSetup, Setup } from '../../../_engine/calc/types';
import { KITS } from '../../index';

describe('Linnea', () => {
  const data = testData();

  function linneaSetup(constellation: number, artifacts: ArtifactSetup[] = []): MemberSetup {
    return {
      ...illugaSetup(),
      characterId: LINNEA,
      constellation,
      weapon: { weaponId: FAVONIUS_WARBOW, level: 90, ascension: 6, refinement: 1 },
      artifacts,
    };
  }

  const cast = (ability: string, member = 0): Action => ({
    type: 'ability',
    member,
    ability,
  });

  const wait = (frames: number): Action => ({ type: 'wait', frames });

  function run(member: MemberSetup, actions: Action[], others: MemberSetup[] = []) {
    const setup: Setup = {
      team: [member, ...others],
      enemy: { level: 100, resistance: {} },
      duration: 1500,
      actions,
    };
    const { defs } = buildDefs(setup, data, KITS);
    const { log } = runTimeline(setup, defs, {}, data.icdGroups);
    return { events: simulate(setup, data, defs).events, log };
  }

  const frames = (events: { frame: number; label: string }[], label: string) =>
    events.filter((e) => e.label.startsWith(label)).map((e) => e.frame);

  it('attacks with Lumi and replaces it on a new cast', () => {
    const { events } = run(linneaSetup(0), [cast('skill'), wait(400), cast('skill')]);

    // summoned at 62, the first hammer 122 frames later, the old Lumi stops at 400
    expect(frames(events, 'linnea.lumi').slice(0, 7)).toEqual([184, 246, 267, 368, 389, 584, 646]);
  });

  it('keeps the Standard Power Form when the burst follows Million Ton Crush', () => {
    const { events } = run(linneaSetup(0), [cast('skill.ultimate'), wait(300), cast('burst')]);

    expect(frames(events, 'skill.ultimate')).toEqual([123]);
    // pounds every 120 frames: from 92 + 79, then from the burst's summon at 392 + 48
    expect(frames(events, 'linnea.lumi.standard #').slice(0, 2)).toEqual([171, 192]);
    expect(frames(events, 'linnea.lumi.standard.burst').slice(0, 2)).toEqual([440, 461]);
  });

  it('adds Field Catalog damage to Lunar hits and causes Moondrift Harmony at C2', () => {
    const actions = [cast('skill.ultimate')];
    const geo = [{ ...illugaSetup(), constellation: 0 }];
    const million = (constellation: number) =>
      run(linneaSetup(constellation), actions, geo).events.find(
        (e) => e.label === 'skill.ultimate'
      )!;

    expect(million(0).activeEffects).not.toContain('linnea.c1.bonus');
    expect(million(6).activeEffects).toContain('linnea.c1.bonus');
    const harmony = run(linneaSetup(2), actions, geo).events.find(
      (e) => e.label === 'lunar-crystallize'
    )!;

    expect(harmony.activeEffects).toContain('linnea.c1.reaction');
  });

  it('keeps the reaction Field Catalog bonus off direct Lunar hits', () => {
    const setup: Setup = {
      team: [linneaSetup(0)],
      enemy: { level: 100, resistance: {} },
      duration: 300,
      actions: [cast('skill.ultimate')],
    };
    const { defs } = buildDefs(setup, data, KITS);
    const million = () =>
      simulate(setup, data, defs).events.find((e) => e.label === 'skill.ultimate')!.damage[0]
        .nonCrit;
    const without = million();
    // as if a Harmony hit had put it up in the same frame, without its duration of 1 frame
    defs[0].effects = defs[0].effects.map((e) =>
      e.id === 'linnea.c1.reaction' ? { ...e, duration: undefined } : e
    );
    defs[0].permanent = [...(defs[0].permanent ?? []), 'linnea.c1.reaction'];

    expect(million()).toBeCloseTo(without, 6);
  });
});
