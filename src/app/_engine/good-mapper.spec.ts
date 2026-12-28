import { ArtifactSet } from '../_models/artifacts';
import { CharacterProfile } from '../_models/character';
import {
  ArtifactProgressEntry,
  CalculatorInventory,
  CharacterProgressEntry,
  createDefaultCharacterProgress,
  createDefaultWeaponProgress,
  TRAVELER_ID,
} from '../_models/calculator';
import { ArtifactType, ElementType, StatType, WeaponType } from '../_models/enum';
import { GOOD_FORMAT, GOOD_VERSION } from '../_models/good';
import { Material } from '../_models/materials';
import { Weapon } from '../_models/weapons';
import { fromGood, GoodCatalog, toGood, toGoodKey } from './good-mapper';

const HU_TAO_ID = 1001;
const HOMA_ID = 2001;
const SET_ID = 3001;
const HERO_WIT_ID = 4001;
const MORA_ID = 4002;

/** Test fixtures only set the fields the mapper reads */
function stub<T>(value: Partial<T>): T {
  return value as T;
}

const WEAPON_COSTS: Weapon['costs'] = {
  ascend1: [],
  ascend2: [],
  ascend3: [],
  ascend4: [],
  ascend5: [],
  ascend6: [],
};

const catalog: GoodCatalog = {
  characters: [
    stub<CharacterProfile>({ id: HU_TAO_ID, name: 'Hu Tao', weaponType: WeaponType.POLE }),
  ],
  weapons: [
    stub<Weapon>({
      id: HOMA_ID,
      name: 'Staff of Homa',
      weaponType: WeaponType.POLE,
      costs: WEAPON_COSTS,
    }),
    stub<Weapon>({
      id: 2002,
      name: "Wolf's Gravestone",
      weaponType: WeaponType.CLAYMORE,
      costs: WEAPON_COSTS,
    }),
    stub<Weapon>({
      id: 2003,
      name: 'Prized Isshin Blade',
      weaponType: WeaponType.SWORD_ONE_HAND,
      costs: WEAPON_COSTS,
    }),
    stub<Weapon>({
      id: 2004,
      name: 'Exaiphanes Blade',
      weaponType: WeaponType.SWORD_ONE_HAND,
      rarity: 5,
      costs: {} as Weapon['costs'],
    }),
  ],
  artifactSets: [stub<ArtifactSet>({ id: SET_ID, name: "Gladiator's Finale" })],
  craftableWeaponIds: new Set([HOMA_ID]),
  materials: [
    stub<Material>({ id: HERO_WIT_ID, name: "Hero's Wit" }),
    stub<Material>({ id: MORA_ID, name: 'Mora' }),
  ],
};

function inventory(overrides: Partial<CalculatorInventory> = {}): CalculatorInventory {
  return { characters: [], weapons: [], artifacts: [], ownedMaterials: {}, ...overrides };
}

function artifact(overrides: Partial<ArtifactProgressEntry> = {}): ArtifactProgressEntry {
  return {
    instanceId: 'artifact-1',
    setId: SET_ID,
    slot: ArtifactType.FLOWER,
    rarity: 5,
    level: 20,
    mainStat: StatType.HP,
    substats: [{ stat: StatType.CR, value: 3.9 }],
    lock: false,
    ...overrides,
  };
}

function goodDoc(overrides: Record<string, unknown> = {}): unknown {
  return {
    format: GOOD_FORMAT,
    source: 'test',
    version: GOOD_VERSION,
    characters: [],
    weapons: [],
    artifacts: [],
    ...overrides,
  };
}

const huTao: CharacterProgressEntry = {
  ...createDefaultCharacterProgress(HU_TAO_ID),
  constellation: 1,
  currentLevel: 80,
  currentAscension: 5,
  normalSkillLevel: 6,
  elementalSkillLevel: 7,
  burstLevel: 8,
};

describe('good-mapper', () => {
  it('builds GOOD keys from display names', () => {
    expect(toGoodKey('Hu Tao')).toBe('HuTao');
    expect(toGoodKey("Wolf's Gravestone")).toBe('WolfsGravestone');
  });

  it('exports characters, weapons and artifacts with GOOD keys and equipment', () => {
    const { data, warnings } = toGood(
      inventory({
        characters: [huTao, { ...createDefaultCharacterProgress(TRAVELER_ID, ElementType.GEO) }],
        weapons: [
          {
            ...createDefaultWeaponProgress(HOMA_ID, 90),
            currentLevel: 90,
            currentAscension: 6,
            refinement: 2,
            location: { characterId: HU_TAO_ID },
            lock: true,
          },
        ],
        artifacts: [artifact({ location: { characterId: HU_TAO_ID } })],
      }),
      catalog,
      'test'
    );

    expect(warnings).toEqual([]);
    expect(data.characters.map((character) => character.key)).toEqual(['HuTao', 'TravelerGeo']);
    expect(data.characters[0]).toEqual({
      key: 'HuTao',
      level: 80,
      constellation: 1,
      ascension: 5,
      talent: { auto: 6, skill: 7, burst: 8 },
    });
    expect(data.weapons[0]).toEqual(
      jasmine.objectContaining({
        key: 'StaffOfHoma',
        level: 90,
        refinement: 2,
        location: 'HuTao',
        lock: true,
      })
    );
    expect(data.artifacts[0]).toEqual(
      jasmine.objectContaining({
        setKey: 'GladiatorsFinale',
        slotKey: 'flower',
        mainStatKey: 'hp',
        location: 'HuTao',
        substats: [{ key: 'critRate_', value: 3.9 }],
      })
    );
  });

  it('imports an exported document back to the same inventory', () => {
    const exported = toGood(
      inventory({
        characters: [huTao],
        weapons: [
          {
            ...createDefaultWeaponProgress(HOMA_ID, 90),
            currentLevel: 90,
            currentAscension: 6,
            refinement: 2,
            location: { characterId: HU_TAO_ID },
            lock: true,
          },
        ],
        artifacts: [artifact({ location: { characterId: HU_TAO_ID } })],
      }),
      catalog,
      'test'
    ).data;

    const { data, warnings } = fromGood(JSON.parse(JSON.stringify(exported)), catalog);

    expect(warnings).toEqual([]);
    expect(data.characters[0]).toEqual(
      jasmine.objectContaining({
        characterId: HU_TAO_ID,
        currentLevel: 80,
        currentAscension: 5,
        constellation: 1,
        normalSkillLevel: 6,
        burstLevel: 8,
      })
    );
    expect(data.weapons[0]).toEqual(
      jasmine.objectContaining({ weaponId: HOMA_ID, currentLevel: 90, refinement: 2, lock: true })
    );
    expect(data.weapons[0].location?.characterId).toBe(HU_TAO_ID);
    expect(data.artifacts[0]).toEqual(
      jasmine.objectContaining({
        setId: SET_ID,
        slot: ArtifactType.FLOWER,
        mainStat: StatType.HP,
        level: 20,
        substats: [{ stat: StatType.CR, value: 3.9 }],
      })
    );
    expect(data.artifacts[0].location?.characterId).toBe(HU_TAO_ID);
  });

  it('imports Travelers at the highest level and ascension and warns', () => {
    const { data, warnings } = fromGood(
      goodDoc({
        characters: [
          {
            key: 'TravelerGeo',
            level: 40,
            constellation: 0,
            ascension: 1,
            talent: { auto: 1, skill: 1, burst: 1 },
          },
          {
            key: 'TravelerAnemo',
            level: 80,
            constellation: 0,
            ascension: 5,
            talent: { auto: 1, skill: 1, burst: 1 },
          },
        ],
      }),
      catalog
    );

    expect(data.characters.map((character) => character.element)).toEqual([
      ElementType.GEO,
      ElementType.ANEMO,
    ]);
    expect(data.characters.map((character) => character.currentLevel)).toEqual([80, 80]);
    expect(data.characters.map((character) => character.currentAscension)).toEqual([5, 5]);
    expect(warnings.length).toBe(1);
  });

  it('keeps character levels above 90 with a goal of 90', () => {
    const imported = [95, 100, 93].map((level) => {
      const { data } = fromGood(
        goodDoc({
          characters: [
            {
              key: 'HuTao',
              level,
              constellation: 0,
              ascension: 6,
              talent: { auto: 1, skill: 1, burst: 1 },
            },
          ],
        }),
        catalog
      );
      return data.characters[0];
    });

    expect(imported.map((c) => c.currentLevel)).toEqual([95, 100, 90]);
    expect(imported.map((c) => c.currentAscension)).toEqual([6, 6, 6]);
    expect(imported.map((c) => c.goalLevel)).toEqual([90, 90, 90]);
  });

  it('exports owned materials by GOOD key and skips empty counts', () => {
    const { data, warnings } = toGood(
      inventory({ ownedMaterials: { [HERO_WIT_ID]: 12, [MORA_ID]: 0 } }),
      catalog,
      'test'
    );

    expect(warnings).toEqual([]);
    expect(data.materials).toEqual({ HerosWit: 12 });
  });

  it('imports owned materials by GOOD key and silently skips unknown keys', () => {
    const { data, warnings } = fromGood(
      goodDoc({ materials: { HerosWit: 5, Mora: 0, NotAMaterial: 3 } }),
      catalog
    );

    expect(data.ownedMaterials).toEqual({ [HERO_WIT_ID]: 5 });
    expect(warnings).toEqual([]);
  });

  it('maps Prized Isshin Blade to its GOOD key in both directions', () => {
    const exported = toGood(
      inventory({
        weapons: [{ ...createDefaultWeaponProgress(2003, 90), currentLevel: 90 }],
      }),
      catalog,
      'test'
    );
    expect(exported.data.weapons.map((weapon) => weapon.key)).toEqual(['KagotsurubeIsshin']);

    const imported = fromGood(
      goodDoc({
        weapons: [
          {
            key: 'KagotsurubeIsshin',
            level: 90,
            ascension: 6,
            refinement: 1,
            location: '',
            lock: false,
          },
        ],
      }),
      catalog
    );
    expect(imported.warnings).toEqual([]);
    expect(imported.data.weapons.map((weapon) => weapon.weaponId)).toEqual([2003]);
  });

  it('imports a 5-star quest weapon without cost data up to level 90', () => {
    const { data, warnings } = fromGood(
      goodDoc({
        weapons: [
          {
            key: 'ExaiphanesBlade',
            level: 90,
            ascension: 6,
            refinement: 1,
            location: '',
            lock: false,
          },
        ],
      }),
      catalog
    );

    expect(warnings).toEqual([]);
    expect(data.weapons[0]).toEqual(
      jasmine.objectContaining({
        weaponId: 2004,
        currentLevel: 90,
        currentAscension: 6,
        goalAscension: 6,
      })
    );
  });

  it('adds an imported craftable weapon to the craftables at its refine', () => {
    const { data, warnings } = fromGood(
      goodDoc({
        weapons: [
          { key: 'StaffOfHoma', level: 1, ascension: 0, refinement: 3, location: '', lock: false },
          {
            key: 'WolfsGravestone',
            level: 1,
            ascension: 0,
            refinement: 1,
            location: '',
            lock: false,
          },
        ],
      }),
      catalog
    );

    expect(warnings).toEqual([]);
    expect(data.weapons.map((weapon) => weapon.weaponId)).toEqual([HOMA_ID, 2002]);
    expect(data.craftables).toEqual([
      jasmine.objectContaining({ weaponId: HOMA_ID, currentRefine: 3, goalRefine: 3 }),
    ]);
  });

  it('leaves a weapon unequipped when its owner cannot use it', () => {
    const { data, warnings } = fromGood(
      goodDoc({
        characters: [
          {
            key: 'HuTao',
            level: 1,
            constellation: 0,
            ascension: 0,
            talent: { auto: 1, skill: 1, burst: 1 },
          },
        ],
        weapons: [
          {
            key: 'WolfsGravestone',
            level: 1,
            ascension: 0,
            refinement: 1,
            location: 'HuTao',
            lock: false,
          },
        ],
      }),
      catalog
    );

    expect(data.weapons[0].location).toBeUndefined();
    expect(warnings.join('\n')).toContain('nem használható');
  });

  it('rejects documents that are not GOOD v3', () => {
    expect(() => fromGood(goodDoc({ version: 2 }), catalog)).toThrowError(/GOOD v3/);
  });

  it('skips unknown entries with a warning instead of failing', () => {
    const { data, warnings } = fromGood(
      goodDoc({
        characters: [
          {
            key: 'Nobody',
            level: 1,
            constellation: 0,
            ascension: 0,
            talent: { auto: 1, skill: 1, burst: 1 },
          },
        ],
        weapons: [{ key: 'NotAWeapon', level: 1, ascension: 0, refinement: 1, lock: false }],
        artifacts: [
          {
            setKey: 'NotASet',
            slotKey: 'flower',
            mainStatKey: 'hp',
            rarity: 5,
            level: 20,
            substats: [],
          },
        ],
      }),
      catalog
    );

    expect(data).toEqual({
      characters: [],
      weapons: [],
      artifacts: [],
      craftables: [],
      ownedMaterials: {},
    });
    expect(warnings.length).toBe(3);
  });

  it('skips artifacts with a substat GOOD cannot represent, in both directions', () => {
    const exported = toGood(
      inventory({ artifacts: [artifact({ substats: [{ stat: StatType.PYRO_P, value: 46.6 }] })] }),
      catalog,
      'test'
    );
    expect(exported.data.artifacts).toEqual([]);
    expect(exported.warnings.length).toBe(1);

    const imported = fromGood(
      goodDoc({
        artifacts: [
          {
            setKey: 'GladiatorsFinale',
            slotKey: 'flower',
            mainStatKey: 'hp',
            rarity: 5,
            level: 20,
            substats: [{ key: 'pyro_dmg_', value: 46.6 }],
          },
        ],
      }),
      catalog
    );
    expect(imported.data.artifacts).toEqual([]);
    expect(imported.warnings.length).toBe(1);
  });

  it('keeps GOOD 3 artifact fields and substat initial values through export and import', () => {
    const original = artifact({
      totalRolls: 6,
      astralMark: true,
      elixirCrafted: false,
      substats: [{ stat: StatType.CR, value: 7.8, initialValue: 3.9 }],
      unactivatedSubstats: [{ stat: StatType.ER, value: 5.8 }],
    });
    const exported = toGood(inventory({ artifacts: [original] }), catalog, 'test');
    expect(exported.data.artifacts[0].unactivatedSubstats).toEqual([
      { key: 'enerRech_', value: 5.8 },
    ]);

    const [entry] = fromGood(exported.data, catalog).data.artifacts;
    expect(entry.totalRolls).toBe(6);
    expect(entry.astralMark).toBe(true);
    expect(entry.elixirCrafted).toBe(false);
    expect(entry.substats[0].initialValue).toBe(3.9);
    expect(entry.unactivatedSubstats).toEqual([{ stat: StatType.ER, value: 5.8 }]);
  });

  it('skips artifacts whose unactivated substat GOOD cannot represent', () => {
    const exported = toGood(
      inventory({
        artifacts: [artifact({ unactivatedSubstats: [{ stat: StatType.PYRO_P, value: 46.6 }] })],
      }),
      catalog,
      'test'
    );
    expect(exported.data.artifacts).toEqual([]);
    expect(exported.warnings.length).toBe(1);
  });

  it('keeps the file ascension when valid for the level, and clamps it otherwise', () => {
    const importedAscension = (level: number, ascension: number): number => {
      const { data } = fromGood(
        goodDoc({
          characters: [
            {
              key: 'HuTao',
              level,
              ascension,
              constellation: 0,
              talent: { auto: 1, skill: 1, burst: 1 },
            },
          ],
        }),
        catalog
      );
      return data.characters[0].currentAscension;
    };

    expect(importedAscension(20, 1)).toBe(1);
    expect(importedAscension(20, 0)).toBe(0);
    expect(importedAscension(20, 5)).toBe(1);
    expect(importedAscension(30, 0)).toBe(1);
  });
});
