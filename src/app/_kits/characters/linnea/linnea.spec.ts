import { buildDefs } from '../../../_engine/calc/registry';
import { simulate } from '../../../_engine/calc/simulate';
import {
  FAVONIUS_WARBOW,
  LINNEA,
  columbinaSetup,
  illugaSetup,
  testData,
} from '../../../_engine/calc/test-data';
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

  const swap = (member: number): Action => ({ type: 'swap', member });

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

  /** Hits of Lumi's Super Power Form, the pounds and heavies */
  const superFrames = (events: { frame: number; label: string }[]) =>
    events.filter((e) => e.label === 'linnea.lumi').map((e) => e.frame);

  it('lands the aimed shots at their hitmarks, 25 and 96 frames after the cast', () => {
    expect(frames(run(linneaSetup(0), [cast('aimed')]).events, 'aimed')).toEqual([25]);
    expect(frames(run(linneaSetup(0), [cast('aimed.full')]).events, 'aimed.full')).toEqual([96]);
  });

  it('attacks with Lumi and replaces it on a new cast', () => {
    // the second cast waits for the 18s cooldown, then summons the new Lumi at 1080 + 62
    const { events } = run(linneaSetup(0), [cast('skill'), wait(400), cast('skill')]);
    const lumi = superFrames(events);

    // summoned at 62, the first pound 122 frames later, then pounds every 122 frames
    expect(lumi.slice(0, 6)).toEqual([184, 205, 306, 327, 428, 449]);
    expect(lumi.filter((f) => f >= 1080).slice(0, 3)).toEqual([1264, 1285, 1386]);
  });

  it('follows gcsim: two pounds, then a heavy, while Moondrifts are on the field', () => {
    // Columbina's Hydro is the Hydro application that makes Lunar-Crystallize and Moondrifts
    const actions = [swap(2), cast('skill', 2), swap(0), cast('skill.ultimate'), cast('skill')];
    const { events } = run(linneaSetup(0), actions, [illugaSetup(), columbinaSetup()]);

    // the ultimate at 26 puts the shared skill cooldown on, so the last skill waits until 1106
    // with Moondrifts the first attack is the heavy, then two pounds, then the heavy again
    expect(superFrames(events).slice(0, 5)).toEqual([1290, 1352, 1373, 1474, 1495]);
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
