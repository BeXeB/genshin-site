import { ArtifactType, StatType } from '../../../_models/enum';
import { buildMember, exactSubstat, statSheet } from './build-stats';
import { FAVONIUS_WARBOW, LINNEA, illugaSetup, testData } from '../test-data';

describe('buildMember', () => {
  const data = testData();

  it('adds up character, weapon and artifact stats', () => {
    const sheet = statSheet(buildMember(illugaSetup(), data).modifiers);

    // character 191.16 + Dragon's Bane 454.36
    expect(sheet.atk).toBeCloseTo(645.52, 1);
    // 11962.41 + the +20 flower
    expect(sheet.hp).toBeCloseTo(16742.41, 1);
    expect(sheet.def).toBeCloseTo(813.57, 1);
    // ascension 96 + Dragon's Bane 220.5 + substat shown as 40, two rolls that add up to 39.63
    expect(sheet.em).toBeCloseTo(356.14, 1);
    // base 5% + substat 10%
    expect(sheet.cr).toBeCloseTo(0.15, 5);
    expect(sheet.cd).toBeCloseTo(0.5, 5);
    expect(sheet.er).toBe(1);
  });

  it('uses the exact roll values behind the rounded substats', () => {
    const rolls = data.artifactSubstatRolls[5];
    const percentTiers = rolls[StatType.CR]!.map((value) => value * 100);

    // 2.72 + 3.89 + 3.89
    expect(exactSubstat(10.5, percentTiers, 6, 1)).toBeCloseTo(10.5, 4);
    // 4.08 + 4.66 rounds to 8.7
    const atkTiers = rolls[StatType.ATK_P]!.map((value) => value * 100);
    expect(exactSubstat(8.7, atkTiers, 6, 1)).toBeCloseTo(8.74, 4);
    // two combinations show as 37: 37.04 and 37.03
    expect(exactSubstat(37, rolls[StatType.DEF]!, 6, 0)).toBeCloseTo(37.035, 4);
    // no combination shows as 10%
    expect(exactSubstat(10, percentTiers, 6, 1)).toBe(10);
  });

  it('reads percent stats and elemental bonuses from artifacts', () => {
    const member = illugaSetup();
    member.artifacts = [
      {
        setId: 15042,
        slot: ArtifactType.GOBLET,
        rarity: 5,
        level: 20,
        mainStat: StatType.GEO_P,
        substats: [{ stat: StatType.DEF_P, value: 10 }],
      },
    ];
    const sheet = statSheet(buildMember(member, data).modifiers);

    expect(sheet.dmgBonus).toEqual({ geo: 0.466 });
    expect(sheet.def).toBeCloseTo(813.57 * 1.1, 1);
  });

  it('uses the ascended stats at a level cap', () => {
    const atk = (ascension: number) => {
      const member = { ...illugaSetup(), level: 80, ascension };
      return statSheet(buildMember(member, data).modifiers).atk;
    };
    expect(atk(6)).toBeGreaterThan(atk(5));
  });

  it('raises the talents of C3 and C5, however the text is worded', () => {
    const talents = (constellation: number) =>
      buildMember({ ...illugaSetup(), constellation }, data).talents;
    expect(talents(2)).toEqual({ normal: 9, skill: 9, burst: 9 });
    expect(talents(3)).toEqual({ normal: 9, skill: 9, burst: 12 });
    expect(talents(5)).toEqual({ normal: 9, skill: 12, burst: 12 });

    // Linnea's C5 says "increases by 3 Levels"
    const linnea = {
      ...illugaSetup(),
      characterId: LINNEA,
      constellation: 5,
      weapon: { weaponId: FAVONIUS_WARBOW, level: 90, ascension: 6, refinement: 1 },
    };
    expect(buildMember(linnea, data).talents).toEqual({ normal: 9, skill: 12, burst: 12 });
  });

  it('counts the artifact set pieces', () => {
    expect(buildMember(illugaSetup(), data).sets).toEqual({ 15042: 1 });
  });
});
