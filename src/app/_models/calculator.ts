/**
 * Material Calculator Models
 * Phase 1: Leveling and Ascension tracking
 * Phase 2: Talent upgrade tracking
 */

import { ArtifactType, ElementType, StatType } from './enum';

/** Lumine's profile ID; Lumine and Aether are merged into one Traveler */
export const TRAVELER_ID = 10000007;
/** Aether's profile ID, used only to migrate saved entries */
export const AETHER_ID = 10000005;
/** Level cap for each ascension (index = ascension), e.g. ascension 1 caps at level 40 */
export const LEVEL_CAP_BY_ASCENSION = [20, 40, 50, 60, 70, 80, 90];
/** Highest level that can be set as a goal */
export const MAX_GOAL_LEVEL = 90;
/** Levels a character (not a weapon) can be raised to above 90; there is nothing in between */
export const CHARACTER_LEVELS_ABOVE_90 = [95, 100];

/** The closest level a character can actually have, rounding down above 90 */
export function clampCharacterLevel(level: number): number {
  const rounded = Math.max(Math.round(level), 1);
  if (rounded <= MAX_GOAL_LEVEL) {
    return rounded;
  }
  const reached = CHARACTER_LEVELS_ABOVE_90.filter((above) => above <= rounded);
  return reached.at(-1) ?? MAX_GOAL_LEVEL;
}

export type CharacterProgressEntry = {
  characterId: number;
  element?: ElementType; // Travelers only: one entry per element
  constellation: number; // 0-6
  currentLevel: number; // 1-90, 95 or 100
  currentAscension: number; // 0-6
  goalLevel: number; // 1-90
  goalAscension: number; // 0-6
  normalSkillLevel: number; // 1-10
  elementalSkillLevel: number; // 1-10
  burstLevel: number; // 1-10
  goalNormalSkillLevel: number; // 1-10
  goalElementalSkillLevel: number; // 1-10
  goalBurstLevel: number; // 1-10
};

/**
 * Identifies an entry: character ID, plus element for Travelers
 */
export type CharacterEntryKey = Pick<CharacterProgressEntry, 'characterId' | 'element'>;

export function isSameEntry(a: CharacterEntryKey, b: CharacterEntryKey): boolean {
  return a.characterId === b.characterId && a.element === b.element;
}

/**
 * Travelers share one level and ascension, so only the first Traveler entry carries
 * that cost. Other Traveler elements add only their own talents.
 */
export function includesSharedLeveling(
  entry: CharacterEntryKey,
  entries: CharacterEntryKey[]
): boolean {
  if (entry.characterId !== TRAVELER_ID) {
    return true;
  }
  const firstTraveler = entries.find((c) => c.characterId === TRAVELER_ID);
  return !firstTraveler || isSameEntry(entry, firstTraveler);
}

/**
 * Lowest ascension a character or weapon can have at this level.
 * Phases: 0 (1-20), 1 (21-40), 2 (41-50), 3 (51-60), 4 (61-70), 5 (71-80), 6 (81-90)
 * Ascension caps at: 20, 40, 50, 60, 70, 80, 90
 */
export function getAscensionFromLevel(level: number): number {
  if (level <= 20) return 0;
  if (level <= 40) return 1;
  if (level <= 50) return 2;
  if (level <= 60) return 3;
  if (level <= 70) return 4;
  if (level <= 80) return 5;
  return 6;
}

/** Ascensions valid at this level; at a cap level (20, 40, ...) the next ascension is valid too */
export function getAscensionRange(level: number): { min: number; max: number } {
  const min = getAscensionFromLevel(level);
  const max = min < 6 && level === LEVEL_CAP_BY_ASCENSION[min] ? min + 1 : min;
  return { min, max };
}

/** Keeps an ascension if it is valid for the level; otherwise moves it into the valid range */
export function clampAscension(level: number, ascension: number): number {
  const { min, max } = getAscensionRange(level);
  return Math.min(Math.max(Math.round(ascension), min), max);
}

/**
 * Create a new character progress entry with default values
 * (level 1 -> 90, ascension 0 -> 6, talents 1 -> 9)
 */
export function createDefaultCharacterProgress(
  characterId: number,
  element?: ElementType
): CharacterProgressEntry {
  return {
    characterId,
    element,
    constellation: 0,
    currentLevel: 1,
    currentAscension: 0,
    goalLevel: 90,
    goalAscension: 6,
    normalSkillLevel: 1,
    elementalSkillLevel: 1,
    burstLevel: 1,
    goalNormalSkillLevel: 9,
    goalElementalSkillLevel: 9,
    goalBurstLevel: 9,
  };
}

/**
 * Creates an ID that tells copies of the same weapon apart.
 * Weapons are not unique per account, so one weaponId can appear several times.
 */
export function createInstanceId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export type WeaponProgressEntry = {
  instanceId: string;
  weaponId: number;
  currentLevel: number; // 1-90
  currentAscension: number; // 0-6
  goalLevel: number; // 1-90
  goalAscension: number; // 0-6
  refinement: number; // 1-5
  /** Equipped character; undefined when unequipped */
  location?: CharacterEntryKey;
  lock: boolean;
};

/**
 * Create a new weapon progress entry (level 1 -> the weapon's max level).
 * Ascensions are set to the lowest valid value for their levels.
 */
export function createDefaultWeaponProgress(
  weaponId: number,
  maxLevel: number
): WeaponProgressEntry {
  return {
    instanceId: createInstanceId(),
    weaponId,
    currentLevel: 1,
    currentAscension: 0,
    goalLevel: maxLevel,
    goalAscension: 0,
    refinement: 1,
    lock: false,
  };
}

export type ArtifactSubstat = {
  stat: StatType;
  value: number;
  /** First roll of this substat, when known (GOOD 3) */
  initialValue?: number;
};

export type ArtifactProgressEntry = {
  instanceId: string;
  setId: number;
  slot: ArtifactType;
  rarity: number; // 1-5
  level: number; // 0-20
  mainStat: StatType;
  substats: ArtifactSubstat[];
  /** Equipped character; undefined when unequipped */
  location?: CharacterEntryKey;
  lock: boolean;
  // Game-only artifact data (GOOD 3). Not used by the calculations, kept so imports and exports do not lose it.
  totalRolls?: number;
  astralMark?: boolean;
  elixirCrafted?: boolean;
  unactivatedSubstats?: ArtifactSubstat[];
};

/** Refine progress for a craftable weapon; a craft adds one refine step */
export type CraftableProgressEntry = {
  instanceId: string;
  weaponId: number;
  currentRefine: number; // 0-5
  goalRefine: number; // 0-5
};

/** Highest refine level; each craft adds one refine step */
export const MAX_REFINE = 5;

/** New craftables start at refine 0 with the max refine as the goal */
export function createDefaultCraftableProgress(weaponId: number): CraftableProgressEntry {
  return { instanceId: createInstanceId(), weaponId, currentRefine: 0, goalRefine: MAX_REFINE };
}

/** Crafts needed to reach the goal refine, capped at MAX_REFINE */
export function getCraftsNeeded(entry: CraftableProgressEntry): number {
  return Math.max(0, Math.min(entry.goalRefine, MAX_REFINE) - entry.currentRefine);
}

/**
 * A current refine above the goal raises the goal; a goal below the current refine is clamped
 */
export function getRefineUpdates(
  entry: CraftableProgressEntry,
  field: 'currentRefine' | 'goalRefine',
  value: string
): Partial<CraftableProgressEntry> {
  const refine = Math.min(Math.max(Number(value), 0), MAX_REFINE);
  if (field === 'currentRefine') {
    return { currentRefine: refine, goalRefine: Math.max(entry.goalRefine, refine) };
  }
  return { goalRefine: refine, currentRefine: Math.min(entry.currentRefine, refine) };
}

export type CalculatorInventory = {
  characters: CharacterProgressEntry[];
  weapons: WeaponProgressEntry[];
  artifacts: ArtifactProgressEntry[];
  /** Owned counts by material ID; missing IDs count as zero */
  ownedMaterials: Record<number, number>;
  /** Refine progress for craftable weapons the user chose to track */
  craftables?: CraftableProgressEntry[];
  lastUpdated?: number; // timestamp
};

export type MaterialTotal = {
  materialId: number;
  materialName: string;
  quantity: number;
};

export type LevelingCost = {
  materials: MaterialTotal[];
  totalMora: number;
};
