import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import {
  AETHER_ID,
  CalculatorInventory,
  CharacterEntryKey,
  CharacterProgressEntry,
  CraftableProgressEntry,
  clampAscension,
  createInstanceId,
  TRAVELER_ID,
  WeaponProgressEntry,
  isSameEntry,
} from '../_models/calculator';
import { CalculatorStorageService } from './calculator-storage.service';

const EMPTY_INVENTORY: CalculatorInventory = {
  characters: [],
  weapons: [],
  artifacts: [],
  ownedMaterials: {},
};

/** Gives weapon and craftable entries saved before instance IDs existed one each */
function assignInstanceIds(inventory: CalculatorInventory): CalculatorInventory {
  return {
    ...inventory,
    weapons: inventory.weapons.map((w) =>
      w.instanceId ? w : { ...w, instanceId: createInstanceId() }
    ),
    craftables: inventory.craftables?.map((c) =>
      c.instanceId ? c : { ...c, instanceId: createInstanceId() }
    ),
  };
}

/** Copies the Traveler's shared level and ascensions; talents stay per element */
function withSharedLevel(
  entry: CharacterProgressEntry,
  source: CharacterProgressEntry
): CharacterProgressEntry {
  return {
    ...entry,
    currentLevel: source.currentLevel,
    goalLevel: source.goalLevel,
    currentAscension: source.currentAscension,
    goalAscension: source.goalAscension,
  };
}

/** Maps saved Aether entries onto the merged Traveler, keeping one entry per element */
function mergeTravelerEntries(inventory: CalculatorInventory): CalculatorInventory {
  const characters: CharacterProgressEntry[] = [];
  for (const entry of inventory.characters) {
    const migrated =
      entry.characterId === AETHER_ID ? { ...entry, characterId: TRAVELER_ID } : entry;
    if (!characters.some((c) => isSameEntry(c, migrated))) {
      characters.push(migrated);
    }
  }
  const shared = characters.find((c) => c.characterId === TRAVELER_ID);
  return {
    ...inventory,
    characters: shared
      ? characters.map((c) => (c.characterId === TRAVELER_ID ? withSharedLevel(c, shared) : c))
      : characters,
  };
}

@Injectable({
  providedIn: 'root',
})
export class CalculatorStateService {
  private inventorySubject = new BehaviorSubject<CalculatorInventory>(EMPTY_INVENTORY);
  public inventory$ = this.inventorySubject.asObservable();

  constructor(private storageService: CalculatorStorageService) {
    this.loadInventory();
  }

  /**
   * Load inventory from storage
   */
  private loadInventory(): void {
    const stored = this.storageService.loadInventory();
    if (stored) {
      this.inventorySubject.next(assignInstanceIds(mergeTravelerEntries(stored)));
    }
  }

  /**
   * Get current inventory synchronously
   */
  getCurrentInventory(): CalculatorInventory {
    return this.inventorySubject.value;
  }

  /**
   * Add a character to the inventory
   */
  addCharacter(characterEntry: CharacterProgressEntry): void {
    const current = this.getCurrentInventory();
    // Avoid duplicates
    if (current.characters.some((c) => isSameEntry(c, characterEntry))) {
      console.warn(`Character with ID ${characterEntry.characterId} already in inventory`);
      return;
    }
    const sharedTraveler = current.characters.find((c) => c.characterId === TRAVELER_ID);
    const joining =
      characterEntry.characterId === TRAVELER_ID && sharedTraveler
        ? withSharedLevel(characterEntry, sharedTraveler)
        : characterEntry;
    // Keep each ascension valid for its level
    const entryWithAscensions: CharacterProgressEntry = {
      ...joining,
      currentAscension: clampAscension(joining.currentLevel, joining.currentAscension),
      goalAscension: clampAscension(joining.goalLevel, joining.goalAscension),
    };
    const updated: CalculatorInventory = {
      ...current,
      characters: [...current.characters, entryWithAscensions],
    };
    this.updateInventory(updated);
  }

  /**
   * Remove a character from inventory
   */
  removeCharacter(entry: CharacterEntryKey): void {
    const current = this.getCurrentInventory();
    const updated: CalculatorInventory = {
      ...current,
      characters: current.characters.filter((c) => !isSameEntry(c, entry)),
    };
    this.updateInventory(updated);
  }

  /**
   * Update a character's progress
   */
  updateCharacterProgress(
    entry: CharacterEntryKey,
    updates: Partial<CharacterProgressEntry>
  ): void {
    const current = this.getCurrentInventory();
    const characters: CharacterProgressEntry[] = current.characters.map((c) => {
      if (isSameEntry(c, entry)) {
        const merged = { ...c, ...updates };
        // Keep each ascension valid for its level; explicit ascensions from the dropdown are kept
        return {
          ...merged,
          currentAscension: clampAscension(merged.currentLevel, merged.currentAscension),
          goalAscension: clampAscension(merged.goalLevel, merged.goalAscension),
        };
      }
      return c;
    });
    const edited = characters.find((c) => isSameEntry(c, entry));
    const updated: CalculatorInventory = {
      ...current,
      characters:
        edited && edited.characterId === TRAVELER_ID
          ? characters.map((c) => (c.characterId === TRAVELER_ID ? withSharedLevel(c, edited) : c))
          : characters,
    };
    this.updateInventory(updated);
  }

  /**
   * Get a specific character from inventory
   */
  getCharacter(entry: CharacterEntryKey): CharacterProgressEntry | undefined {
    return this.getCurrentInventory().characters.find((c) => isSameEntry(c, entry));
  }

  /**
   * Add a weapon to the inventory; the same weapon can be added more than once
   */
  addWeapon(weaponEntry: WeaponProgressEntry): void {
    const current = this.getCurrentInventory();
    // Keep each ascension valid for its level
    const entryWithAscensions: WeaponProgressEntry = {
      ...weaponEntry,
      currentAscension: clampAscension(weaponEntry.currentLevel, weaponEntry.currentAscension),
      goalAscension: clampAscension(weaponEntry.goalLevel, weaponEntry.goalAscension),
    };
    const updated: CalculatorInventory = {
      ...current,
      weapons: [...current.weapons, entryWithAscensions],
    };
    this.updateInventory(updated);
  }

  /**
   * Remove one weapon copy from inventory
   */
  removeWeapon(instanceId: string): void {
    const current = this.getCurrentInventory();
    const updated: CalculatorInventory = {
      ...current,
      weapons: current.weapons.filter((w) => w.instanceId !== instanceId),
    };
    this.updateInventory(updated);
  }

  /**
   * Update one weapon copy's progress
   */
  updateWeaponProgress(instanceId: string, updates: Partial<WeaponProgressEntry>): void {
    const current = this.getCurrentInventory();
    const updated: CalculatorInventory = {
      ...current,
      weapons: current.weapons.map((w) => {
        if (w.instanceId !== instanceId) return w;
        const merged = { ...w, ...updates };
        // Keep each ascension valid for its level; explicit ascensions from the dropdown are kept
        return {
          ...merged,
          currentAscension: clampAscension(merged.currentLevel, merged.currentAscension),
          goalAscension: clampAscension(merged.goalLevel, merged.goalAscension),
        };
      }),
    };
    this.updateInventory(updated);
  }

  /**
   * Get one weapon copy from inventory
   */
  getWeapon(instanceId: string): WeaponProgressEntry | undefined {
    return this.getCurrentInventory().weapons.find((w) => w.instanceId === instanceId);
  }

  /**
   * Track a craftable weapon; it starts at the default refine progress
   */
  addCraftable(entry: CraftableProgressEntry): void {
    const current = this.getCurrentInventory();
    const craftables = current.craftables ?? [];
    this.updateInventory({ ...current, craftables: [...craftables, entry] });
  }

  /**
   * Stop tracking one craftable weapon copy
   */
  removeCraftable(instanceId: string): void {
    const current = this.getCurrentInventory();
    this.updateInventory({
      ...current,
      craftables: (current.craftables ?? []).filter((c) => c.instanceId !== instanceId),
    });
  }

  /**
   * Update refine progress for one tracked craftable weapon copy
   */
  updateCraftableProgress(
    instanceId: string,
    updates: Partial<Omit<CraftableProgressEntry, 'instanceId' | 'weaponId'>>
  ): void {
    const current = this.getCurrentInventory();
    this.updateInventory({
      ...current,
      craftables: (current.craftables ?? []).map((c) =>
        c.instanceId === instanceId ? { ...c, ...updates } : c
      ),
    });
  }

  /**
   * Set how many of a material are owned; zero removes the entry
   */
  setOwnedMaterial(materialId: number, quantity: number): void {
    const current = this.getCurrentInventory();
    const amount = Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 0;
    const ownedMaterials = { ...current.ownedMaterials };
    if (amount > 0) {
      ownedMaterials[materialId] = amount;
    } else {
      delete ownedMaterials[materialId];
    }
    this.updateInventory({ ...current, ownedMaterials });
  }

  /**
   * Clear entire inventory
   */
  clearInventory(): void {
    this.updateInventory(EMPTY_INVENTORY);
    this.storageService.clearInventory();
  }

  /**
   * Replace the owned characters, weapons, and artifacts (e.g. on GOOD import).
   * Owned materials are kept. Imported craftables replace the existing craftables
   * for the same weapons; other craftables are kept.
   */
  replaceOwnedEntries(
    owned: Pick<CalculatorInventory, 'characters' | 'weapons' | 'artifacts' | 'craftables'>
  ): void {
    const current = this.getCurrentInventory();
    const imported = owned.craftables ?? [];
    const importedWeaponIds = new Set(imported.map((entry) => entry.weaponId));
    const craftables = [
      ...(current.craftables ?? []).filter((entry) => !importedWeaponIds.has(entry.weaponId)),
      ...imported,
    ];
    this.updateInventory({ ...current, ...owned, craftables });
  }

  /**
   * Internal method to update inventory and persist
   */
  private updateInventory(inventory: CalculatorInventory): void {
    this.inventorySubject.next(inventory);
    this.storageService.saveInventory(inventory);
  }
}
