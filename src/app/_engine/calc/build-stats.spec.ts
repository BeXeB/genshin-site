import { ArtifactType, StatType } from '../../_models/enum';
import { buildMember, statSheet } from './build-stats';
import { FAVONIUS_WARBOW, LINNEA, illugaSetup, testData } from './test-data';

describe('buildMember', () => {
  const data = testData();

  it('adds up character, weapon and artifact stats', () => {
    const sheet = statSheet(buildMember(illugaSetup(), data).modifiers);

    // character 191.16 + Dragon's Bane 454.36
    expect(sheet.atk).toBeCloseTo(645.52, 1);
    // 11962.41 + the +20 flower
    expect(sheet.hp).toBeCloseTo(16742.41, 1);
    expect(sheet.def).toBeCloseTo(813.57, 1);
    // ascension 96 + Dragon's Bane 220.5 + substat 40
    expect(sheet.em).toBeCloseTo(356.51, 1);
    // base 5% + substat 10%
    expect(sheet.cr).toBeCloseTo(0.15, 5);
    expect(sheet.cd).toBeCloseTo(0.5, 5);
    expect(sheet.er).toBe(1);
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
