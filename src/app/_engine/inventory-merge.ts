import {
  CalculatorInventory,
  CharacterEntryKey,
  CharacterProgressEntry,
  clampAscension,
  CraftableProgressEntry,
  isSameEntry,
  MAX_GOAL_LEVEL,
  WeaponProgressEntry,
} from '../_models/calculator';
import { ImportedInventory } from './good-mapper';

/**
 * Merges a GOOD import into the current inventory.
 * - Characters and weapons that already exist are updated. Their goals only rise when the imported value is higher.
 * - Craftables only get their current refine updated. Missing ones are added.
 * - Artifacts and owned materials are replaced by the imported ones.
 */
export function mergeImportedInventory(
  current: CalculatorInventory,
  imported: ImportedInventory
): CalculatorInventory {
  return {
    ...current,
    characters: mergeCharacters(current.characters, imported.characters),
    weapons: mergeWeapons(current.weapons, imported.weapons),
    artifacts: imported.artifacts,
    ownedMaterials: imported.ownedMaterials,
    craftables: mergeCraftables(current.craftables ?? [], imported.craftables),
  };
}

function mergeCharacters(
  existing: CharacterProgressEntry[],
  imported: CharacterProgressEntry[]
): CharacterProgressEntry[] {
  const updated = new Map<CharacterProgressEntry, CharacterProgressEntry>();
  const added: CharacterProgressEntry[] = [];
  for (const entry of imported) {
    const old = existing.find((c) => isSameEntry(c, entry));
    if (!old) {
      added.push(entry);
      continue;
    }
    const goalLevel = Math.min(Math.max(old.goalLevel, entry.currentLevel), MAX_GOAL_LEVEL);
    updated.set(old, {
      ...old,
      constellation: entry.constellation,
      currentLevel: entry.currentLevel,
      currentAscension: entry.currentAscension,
      normalSkillLevel: entry.normalSkillLevel,
      elementalSkillLevel: entry.elementalSkillLevel,
      burstLevel: entry.burstLevel,
      goalLevel,
      goalAscension: clampAscension(goalLevel, Math.max(old.goalAscension, entry.currentAscension)),
      goalNormalSkillLevel: Math.max(old.goalNormalSkillLevel, entry.normalSkillLevel),
      goalElementalSkillLevel: Math.max(old.goalElementalSkillLevel, entry.elementalSkillLevel),
      goalBurstLevel: Math.max(old.goalBurstLevel, entry.burstLevel),
    });
  }
  return [...existing.map((c) => updated.get(c) ?? c), ...added];
}

/** A weapon copy matches when it has the same weapon and the same equipped character (or is unequipped in both) */
function mergeWeapons(
  existing: WeaponProgressEntry[],
  imported: WeaponProgressEntry[]
): WeaponProgressEntry[] {
  const updated = new Map<string, WeaponProgressEntry>();
  const matched = new Set<string>();
  const added: WeaponProgressEntry[] = [];
  for (const entry of imported) {
    const old = existing.find(
      (w) =>
        !matched.has(w.instanceId) &&
        w.weaponId === entry.weaponId &&
        isSameLocation(w.location, entry.location)
    );
    if (!old) {
      added.push(entry);
      continue;
    }
    matched.add(old.instanceId);
    const goalLevel = Math.max(old.goalLevel, entry.currentLevel);
    updated.set(old.instanceId, {
      ...old,
      currentLevel: entry.currentLevel,
      currentAscension: entry.currentAscension,
      refinement: entry.refinement,
      lock: entry.lock,
      goalLevel,
      goalAscension: clampAscension(goalLevel, Math.max(old.goalAscension, entry.currentAscension)),
    });
  }
  return [...existing.map((w) => updated.get(w.instanceId) ?? w), ...added];
}

function isSameLocation(a?: CharacterEntryKey, b?: CharacterEntryKey): boolean {
  if (!a || !b) {
    return !a && !b;
  }
  return isSameEntry(a, b);
}

function mergeCraftables(
  existing: CraftableProgressEntry[],
  imported: CraftableProgressEntry[]
): CraftableProgressEntry[] {
  const updated = new Map<string, CraftableProgressEntry>();
  const matched = new Set<string>();
  const added: CraftableProgressEntry[] = [];
  for (const entry of imported) {
    const old = existing.find((c) => !matched.has(c.instanceId) && c.weaponId === entry.weaponId);
    if (!old) {
      added.push(entry);
      continue;
    }
    matched.add(old.instanceId);
    updated.set(old.instanceId, {
      ...old,
      currentRefine: entry.currentRefine,
      goalRefine: Math.max(old.goalRefine, entry.currentRefine),
    });
  }
  return [...existing.map((c) => updated.get(c.instanceId) ?? c), ...added];
}
