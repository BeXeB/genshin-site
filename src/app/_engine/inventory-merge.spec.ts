import {
  ArtifactProgressEntry,
  CalculatorInventory,
  CharacterProgressEntry,
  createDefaultCharacterProgress,
  createDefaultWeaponProgress,
  CraftableProgressEntry,
  WeaponProgressEntry,
} from '../_models/calculator';
import { ImportedInventory } from './good-mapper';
import { mergeImportedInventory } from './inventory-merge';

const HU_TAO_ID = 1001;
const OTHER_ID = 1002;
const HOMA_ID = 2001;
const SHIELD_ID = 2002;

const EMPTY: CalculatorInventory = {
  characters: [],
  weapons: [],
  artifacts: [],
  ownedMaterials: {},
  craftables: [],
};

function imported(overrides: Partial<ImportedInventory>): ImportedInventory {
  return {
    characters: [],
    weapons: [],
    artifacts: [],
    ownedMaterials: {},
    craftables: [],
    ...overrides,
  };
}

function craftable(overrides: Partial<CraftableProgressEntry>): CraftableProgressEntry {
  return { instanceId: 'c', weaponId: HOMA_ID, currentRefine: 1, goalRefine: 3, ...overrides };
}

describe('mergeImportedInventory', () => {
  it('updates an existing character but keeps its goals when the import is lower', () => {
    const existing: CharacterProgressEntry = {
      ...createDefaultCharacterProgress(HU_TAO_ID),
      currentLevel: 50,
      currentAscension: 2,
      goalLevel: 80,
      goalAscension: 5,
      normalSkillLevel: 3,
      goalNormalSkillLevel: 8,
    };
    const incoming: CharacterProgressEntry = {
      ...createDefaultCharacterProgress(HU_TAO_ID),
      currentLevel: 60,
      currentAscension: 3,
      constellation: 1,
      normalSkillLevel: 4,
      goalNormalSkillLevel: 9,
    };

    const result = mergeImportedInventory(
      { ...EMPTY, characters: [existing] },
      imported({ characters: [incoming] })
    );

    expect(result.characters).toEqual([
      jasmine.objectContaining({
        currentLevel: 60,
        currentAscension: 3,
        constellation: 1,
        normalSkillLevel: 4,
        goalLevel: 80,
        goalAscension: 5,
        goalNormalSkillLevel: 8,
      }),
    ]);
  });

  it('raises the goals of an existing character when the import is higher', () => {
    const existing: CharacterProgressEntry = {
      ...createDefaultCharacterProgress(HU_TAO_ID),
      goalLevel: 70,
      goalAscension: 4,
    };
    const incoming: CharacterProgressEntry = {
      ...createDefaultCharacterProgress(HU_TAO_ID),
      currentLevel: 85,
      currentAscension: 5,
      burstLevel: 10,
    };

    const [merged] = mergeImportedInventory(
      { ...EMPTY, characters: [existing] },
      imported({ characters: [incoming] })
    ).characters;

    expect(merged.goalLevel).toBe(85);
    expect(merged.goalAscension).toBe(6);
    expect(merged.goalBurstLevel).toBe(10);
  });

  it('never raises a goal above level 90', () => {
    const [merged] = mergeImportedInventory(
      { ...EMPTY, characters: [createDefaultCharacterProgress(HU_TAO_ID)] },
      imported({
        characters: [
          {
            ...createDefaultCharacterProgress(HU_TAO_ID),
            currentLevel: 95,
            currentAscension: 6,
          },
        ],
      })
    ).characters;

    expect(merged.currentLevel).toBe(95);
    expect(merged.goalLevel).toBe(90);
  });

  it('keeps characters missing from the import and adds new ones', () => {
    const kept = createDefaultCharacterProgress(OTHER_ID);
    const added = createDefaultCharacterProgress(HU_TAO_ID);

    const result = mergeImportedInventory(
      { ...EMPTY, characters: [kept] },
      imported({ characters: [added] })
    );

    expect(result.characters.map((c) => c.characterId)).toEqual([OTHER_ID, HU_TAO_ID]);
  });

  it('matches a weapon by weapon and equipped character, and keeps its goals', () => {
    const existing: WeaponProgressEntry = {
      ...createDefaultWeaponProgress(HOMA_ID, 90),
      instanceId: 'owned',
      currentLevel: 20,
      goalLevel: 90,
      goalAscension: 6,
      location: { characterId: HU_TAO_ID },
    };
    const incoming: WeaponProgressEntry = {
      ...createDefaultWeaponProgress(HOMA_ID, 90),
      currentLevel: 70,
      currentAscension: 4,
      refinement: 3,
      lock: true,
      location: { characterId: HU_TAO_ID },
    };

    const result = mergeImportedInventory(
      { ...EMPTY, weapons: [existing] },
      imported({ weapons: [incoming] })
    );

    expect(result.weapons).toEqual([
      jasmine.objectContaining({
        instanceId: 'owned',
        currentLevel: 70,
        currentAscension: 4,
        refinement: 3,
        lock: true,
        goalLevel: 90,
        goalAscension: 6,
      }),
    ]);
  });

  it('does not match a weapon equipped differently, and matches each owned copy only once', () => {
    const equipped: WeaponProgressEntry = {
      ...createDefaultWeaponProgress(HOMA_ID, 90),
      instanceId: 'equipped',
      location: { characterId: HU_TAO_ID },
    };
    const free: WeaponProgressEntry = {
      ...createDefaultWeaponProgress(HOMA_ID, 90),
      instanceId: 'free',
    };
    const incoming = createDefaultWeaponProgress(HOMA_ID, 90);

    const result = mergeImportedInventory(
      { ...EMPTY, weapons: [equipped, free] },
      imported({
        weapons: [
          { ...incoming, instanceId: 'a' },
          { ...incoming, instanceId: 'b' },
        ],
      })
    );

    expect(result.weapons.map((w) => w.instanceId)).toEqual(['equipped', 'free', 'b']);
  });

  it('updates craftable refine and keeps the goal unless the import is higher', () => {
    const result = mergeImportedInventory(
      { ...EMPTY, craftables: [craftable({})] },
      imported({ craftables: [craftable({ instanceId: 'new', currentRefine: 2, goalRefine: 2 })] })
    );

    expect(result.craftables).toEqual([
      jasmine.objectContaining({ instanceId: 'c', currentRefine: 2, goalRefine: 3 }),
    ]);
  });

  it('raises a craftable goal when the imported refine is higher, and adds missing craftables', () => {
    const result = mergeImportedInventory(
      { ...EMPTY, craftables: [craftable({})] },
      imported({
        craftables: [
          craftable({ currentRefine: 5, goalRefine: 5 }),
          craftable({ instanceId: 'shield', weaponId: SHIELD_ID, currentRefine: 1, goalRefine: 1 }),
        ],
      })
    );

    expect(result.craftables).toEqual([
      jasmine.objectContaining({ instanceId: 'c', currentRefine: 5, goalRefine: 5 }),
      jasmine.objectContaining({ instanceId: 'shield', weaponId: SHIELD_ID }),
    ]);
  });

  it('replaces artifacts and owned materials with the imported ones', () => {
    const oldArtifact = { instanceId: 'old' } as ArtifactProgressEntry;

    const result = mergeImportedInventory(
      { ...EMPTY, artifacts: [oldArtifact], ownedMaterials: { 1: 5, 2: 3 } },
      imported({ ownedMaterials: { 2: 7 } })
    );

    expect(result.artifacts).toEqual([]);
    expect(result.ownedMaterials).toEqual({ 2: 7 });
  });
});
