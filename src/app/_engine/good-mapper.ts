/**
 * Converts between the calculator inventory and GOOD v3 documents.
 * Covers characters, weapons, artifacts and materials.
 * On import, craftable weapons are also added to the craftables at their imported refine.
 */
import { ArtifactSet } from '../_models/artifacts';
import { CharacterProfile } from '../_models/character';
import {
  AETHER_ID,
  ArtifactProgressEntry,
  ArtifactSubstat,
  CalculatorInventory,
  CharacterEntryKey,
  CharacterProgressEntry,
  CraftableProgressEntry,
  createDefaultCharacterProgress,
  createDefaultCraftableProgress,
  createDefaultWeaponProgress,
  createInstanceId,
  getAscensionFromLevel,
  getAscensionRange,
  LEVEL_CAP_BY_ASCENSION,
  MAX_REFINE,
  TRAVELER_ID,
  WeaponProgressEntry,
} from '../_models/calculator';
import { ArtifactType, ElementType, ElementTypeLabel, StatType, WeaponType } from '../_models/enum';
import {
  GOOD_FORMAT,
  GOOD_VERSION,
  GoodArtifact,
  GoodArtifactSlotKey,
  GoodCharacter,
  GoodData,
  GoodMainStatKey,
  GoodSubstat,
  GoodSubstatKey,
  GoodWeapon,
} from '../_models/good';
import { Material } from '../_models/materials';
import { getMaxAscension, Weapon } from '../_models/weapons';
import { HIDDEN_WEAPON_ID } from '../_services/weapon.service';

export type GoodCatalog = {
  characters: CharacterProfile[];
  weapons: Weapon[];
  artifactSets: ArtifactSet[];
  craftableWeaponIds: Set<number>;
  materials: Material[];
};

export type GoodConversion<T> = {
  data: T;
  warnings: string[];
};

export type ImportedInventory = Pick<
  CalculatorInventory,
  'characters' | 'weapons' | 'artifacts' | 'ownedMaterials'
> & {
  craftables: CraftableProgressEntry[];
};

const MAX_CHARACTER_LEVEL = 90;
const MAX_TALENT = 10;
const MAX_CONSTELLATION = 6;
const MAX_ARTIFACT_LEVEL = 20;
/** Upper bound of GOOD 3 totalRolls (includes starting rolls) */
const MAX_ARTIFACT_ROLLS = 9;
/** Talent goal used when importing, so imported characters stay upgradeable */
const DEFAULT_GOAL_TALENT = 9;

const GOOD_STAT_KEY: Record<StatType, GoodMainStatKey> = {
  [StatType.HP]: 'hp',
  [StatType.HP_P]: 'hp_',
  [StatType.ATK]: 'atk',
  [StatType.ATK_P]: 'atk_',
  [StatType.DEF]: 'def',
  [StatType.DEF_P]: 'def_',
  [StatType.ER]: 'enerRech_',
  [StatType.EM]: 'eleMas',
  [StatType.CR]: 'critRate_',
  [StatType.CD]: 'critDMG_',
  [StatType.HB]: 'heal_',
  [StatType.PHYS_P]: 'physical_dmg_',
  [StatType.ANEMO_P]: 'anemo_dmg_',
  [StatType.GEO_P]: 'geo_dmg_',
  [StatType.ELECTRO_P]: 'electro_dmg_',
  [StatType.HYDRO_P]: 'hydro_dmg_',
  [StatType.PYRO_P]: 'pyro_dmg_',
  [StatType.CRYO_P]: 'cryo_dmg_',
  [StatType.DENDRO_P]: 'dendro_dmg_',
};

const STAT_BY_GOOD_KEY = new Map<string, StatType>(
  Object.entries(GOOD_STAT_KEY).map(([stat, key]): [string, StatType] => [key, stat as StatType])
);

/** Substats GOOD allows; anything else (for example element DMG) cannot be represented */
const SUBSTAT_STATS: StatType[] = [
  StatType.HP,
  StatType.HP_P,
  StatType.ATK,
  StatType.ATK_P,
  StatType.DEF,
  StatType.DEF_P,
  StatType.ER,
  StatType.EM,
  StatType.CR,
  StatType.CD,
];

const SLOT_BY_ARTIFACT_TYPE: Record<ArtifactType, GoodArtifactSlotKey> = {
  [ArtifactType.FLOWER]: 'flower',
  [ArtifactType.PLUME]: 'plume',
  [ArtifactType.SANDS]: 'sands',
  [ArtifactType.GOBLET]: 'goblet',
  [ArtifactType.CIRCLET]: 'circlet',
};

const ARTIFACT_TYPE_BY_SLOT = new Map<string, ArtifactType>(
  Object.entries(SLOT_BY_ARTIFACT_TYPE).map(([type, slot]): [string, ArtifactType] => [
    slot,
    type as ArtifactType,
  ])
);

const MAIN_STATS_BY_SLOT: Record<ArtifactType, StatType[]> = {
  [ArtifactType.FLOWER]: [StatType.HP],
  [ArtifactType.PLUME]: [StatType.ATK],
  [ArtifactType.SANDS]: [StatType.HP_P, StatType.DEF_P, StatType.ATK_P, StatType.EM, StatType.ER],
  [ArtifactType.GOBLET]: [
    StatType.HP_P,
    StatType.DEF_P,
    StatType.ATK_P,
    StatType.EM,
    StatType.PHYS_P,
    StatType.ANEMO_P,
    StatType.GEO_P,
    StatType.ELECTRO_P,
    StatType.HYDRO_P,
    StatType.PYRO_P,
    StatType.CRYO_P,
    StatType.DENDRO_P,
  ],
  [ArtifactType.CIRCLET]: [
    StatType.HP_P,
    StatType.DEF_P,
    StatType.ATK_P,
    StatType.EM,
    StatType.CR,
    StatType.CD,
    StatType.HB,
  ],
};

/** Weapon names whose GOOD key is not derivable from the display name. */
const WEAPON_KEY_OVERRIDES: Readonly<Record<string, string>> = {
  'Prized Isshin Blade': 'KagotsurubeIsshin',
};

/** Converts a weapon name to its GOOD key, applying the overrides for names that do not map directly. */
function weaponKey(name: string): string {
  return WEAPON_KEY_OVERRIDES[name] ?? toGoodKey(name);
}

/** Converts a display name to a GOOD key by capitalizing each word and removing punctuation,
 * e.g. "Hu Tao" -> "HuTao", "Wolf's Gravestone" -> "WolfsGravestone".
 */
export function toGoodKey(name: string): string {
  return name
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-z0-9]/g, ''))
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
}

/** Converts the inventory to GOOD. Entries that cannot be represented are skipped with a warning. */
export function toGood(
  inventory: CalculatorInventory,
  catalog: GoodCatalog,
  source: string
): GoodConversion<Required<GoodData>> {
  const warnings: string[] = [];
  const profiles = indexBy(catalog.characters, (profile) => profile.id);
  const weapons = indexBy(catalog.weapons, (weapon) => weapon.id);
  const sets = indexBy(catalog.artifactSets, (set) => set.id);

  const characters: GoodCharacter[] = [];
  const exportedKeys = new Map<string, string>();
  for (const entry of inventory.characters) {
    const profile = profiles.get(entry.characterId);
    const key = isTravelerId(entry.characterId)
      ? travelerKey(entry.element)
      : profile && toGoodKey(profile.name);
    if (!key) {
      warnings.push(`Karakter (${entry.characterId}) nincs GOOD kulccsal, ezért kihagyva.`);
      continue;
    }
    exportedKeys.set(entryMapKey(entry), key);
    characters.push({
      key,
      level: entry.currentLevel,
      constellation: entry.constellation,
      ascension: entry.currentAscension,
      talent: {
        auto: entry.normalSkillLevel,
        skill: entry.elementalSkillLevel,
        burst: entry.burstLevel,
      },
    });
  }

  const exportedWeapons: GoodWeapon[] = [];
  for (const entry of inventory.weapons) {
    if (entry.weaponId === HIDDEN_WEAPON_ID) {
      continue;
    }
    const weapon = weapons.get(entry.weaponId);
    if (!weapon) {
      warnings.push(`Fegyver (${entry.weaponId}) nincs a katalógusban, ezért kihagyva.`);
      continue;
    }
    exportedWeapons.push({
      key: weaponKey(weapon.name),
      level: entry.currentLevel,
      ascension: entry.currentAscension,
      refinement: entry.refinement,
      location: resolveExportLocation(entry.location, exportedKeys),
      lock: entry.lock,
    });
  }

  const exportedArtifacts: GoodArtifact[] = [];
  for (const entry of inventory.artifacts) {
    const set = sets.get(entry.setId);
    const problem = artifactExportProblem(entry);
    if (!set || problem) {
      warnings.push(
        `Artifakt (${entry.instanceId}) kihagyva: ${problem ?? 'a szettje nincs a katalógusban'}.`
      );
      continue;
    }
    exportedArtifacts.push({
      setKey: toGoodKey(set.name),
      slotKey: SLOT_BY_ARTIFACT_TYPE[entry.slot],
      level: entry.level,
      rarity: entry.rarity,
      mainStatKey: GOOD_STAT_KEY[entry.mainStat],
      location: resolveExportLocation(entry.location, exportedKeys),
      lock: entry.lock,
      substats: entry.substats.map(toGoodSubstat),
      ...gameOnlyArtifactFields(entry),
    });
  }

  const materialNames = indexBy(catalog.materials, (material) => material.id);
  const exportedMaterials: Record<string, number> = {};
  for (const [id, count] of Object.entries(inventory.ownedMaterials)) {
    if (count <= 0) {
      continue;
    }
    const material = materialNames.get(Number(id));
    if (!material) {
      warnings.push(`Anyag (${id}) nincs a katalógusban, ezért kihagyva.`);
      continue;
    }
    exportedMaterials[toGoodKey(material.name)] = count;
  }

  return {
    data: {
      format: GOOD_FORMAT,
      source,
      version: GOOD_VERSION,
      characters,
      weapons: exportedWeapons,
      artifacts: exportedArtifacts,
      materials: exportedMaterials,
    },
    warnings,
  };
}

/**
 * Reads a GOOD v3 document into the calculator inventory.
 * Throws when the document is not GOOD v3; other problems are reported as warnings.
 */
export function fromGood(input: unknown, catalog: GoodCatalog): GoodConversion<ImportedInventory> {
  const root: RawGood = isRecord(input) ? input : {};
  if (root.format !== GOOD_FORMAT || root.version !== GOOD_VERSION) {
    throw new Error(`Nem támogatott fájl: ${GOOD_FORMAT} v${GOOD_VERSION} formátum szükséges.`);
  }
  const warnings: string[] = [];
  const lookup = buildLookup(catalog);
  const { entries: characters, imported } = importCharacters(
    readList<RawCharacter>(root.characters, 'karakterek', warnings),
    lookup,
    warnings
  );
  const weapons = importWeapons(
    readList<RawWeapon>(root.weapons, 'fegyverek', warnings),
    lookup,
    imported,
    warnings
  );
  const artifacts = importArtifacts(
    readList<RawArtifact>(root.artifacts, 'artifaktok', warnings),
    lookup,
    imported,
    warnings
  );
  const craftables = weapons
    .filter((weapon) => catalog.craftableWeaponIds.has(weapon.weaponId))
    .map((weapon) => ({
      ...createDefaultCraftableProgress(weapon.weaponId),
      currentRefine: weapon.refinement,
      goalRefine: weapon.refinement,
    }));
  const ownedMaterials = importMaterials(root.materials, lookup, warnings);
  return { data: { characters, weapons, artifacts, craftables, ownedMaterials }, warnings };
}

type CharacterTarget = CharacterEntryKey & { weaponType?: WeaponType };

type Lookup = {
  characters: Map<string, CharacterTarget>;
  weapons: Map<string, Weapon>;
  sets: Map<string, ArtifactSet>;
  materials: Map<string, number>;
};

/** Raw GOOD values: every field is unknown until it has been checked */
type RawGood = Partial<Record<keyof GoodData, unknown>>;
type RawCharacter = Partial<Record<keyof GoodCharacter, unknown>>;
type RawTalent = Partial<Record<keyof GoodCharacter['talent'], unknown>>;
type RawWeapon = Partial<Record<keyof GoodWeapon, unknown>>;
type RawArtifact = Partial<Record<keyof GoodArtifact, unknown>>;
type RawSubstat = Partial<Record<keyof GoodSubstat, unknown>>;

function buildLookup(catalog: GoodCatalog): Lookup {
  const characters = new Map<string, CharacterTarget>();
  for (const profile of catalog.characters) {
    if (!isTravelerId(profile.id)) {
      characters.set(toGoodKey(profile.name).toLowerCase(), {
        characterId: profile.id,
        weaponType: profile.weaponType,
      });
    }
  }
  for (const [element, label] of Object.entries(ElementTypeLabel)) {
    if (element !== ElementType.NONE) {
      characters.set(`traveler${label.toLowerCase()}`, {
        characterId: TRAVELER_ID,
        element: element as ElementType,
      });
    }
  }
  return {
    characters,
    weapons: indexBy(
      catalog.weapons.filter((weapon) => weapon.id !== HIDDEN_WEAPON_ID),
      (weapon) => weaponKey(weapon.name).toLowerCase()
    ),
    sets: indexByName(catalog.artifactSets, (set) => set.name),
    materials: new Map<string, number>(
      catalog.materials.map((material): [string, number] => [
        toGoodKey(material.name).toLowerCase(),
        material.id,
      ])
    ),
  };
}

/** Maps GOOD material keys to owned counts. Unknown keys and invalid counts are skipped with a warning. */
function importMaterials(
  value: unknown,
  lookup: Lookup,
  warnings: string[]
): Record<number, number> {
  const owned: Record<number, number> = {};
  if (value === undefined) {
    return owned;
  }
  if (!isRecord(value)) {
    warnings.push('Az anyagok nem olvashatók, ezért kihagyva.');
    return owned;
  }
  for (const [key, count] of Object.entries(value)) {
    const materialId = lookup.materials.get(key.toLowerCase());
    if (materialId === undefined) {
      warnings.push(`Ismeretlen anyag (${key}) kihagyva.`);
    } else if (typeof count !== 'number' || !Number.isFinite(count)) {
      warnings.push(`Az anyag (${key}) mennyisége érvénytelen, ezért kihagyva.`);
    } else if (count >= 1) {
      owned[materialId] = Math.floor(count);
    }
  }
  return owned;
}

function importCharacters(
  items: RawCharacter[],
  lookup: Lookup,
  warnings: string[]
): { entries: CharacterProgressEntry[]; imported: Map<string, CharacterTarget> } {
  const entries: CharacterProgressEntry[] = [];
  const imported = new Map<string, CharacterTarget>();
  const seen = new Set<string>();

  for (const item of items) {
    const key = readString(item.key);
    const normalized = key.toLowerCase();
    const target = lookup.characters.get(normalized);
    if (!target) {
      warnings.push(`Ismeretlen karakter („${key}”) kihagyva.`);
      continue;
    }
    const identity = entryMapKey(target);
    if (seen.has(identity)) {
      warnings.push(`A(z) „${key}” karakter többször szerepel; csak az első bejegyzés maradt meg.`);
      continue;
    }
    seen.add(identity);

    const level = clampInt(readNumber(item.level) ?? 1, 1, MAX_CHARACTER_LEVEL);
    const talent: RawTalent = isRecord(item.talent) ? item.talent : {};
    const normal = clampInt(readNumber(talent.auto) ?? 1, 1, MAX_TALENT);
    const elemental = clampInt(readNumber(talent.skill) ?? 1, 1, MAX_TALENT);
    const burst = clampInt(readNumber(talent.burst) ?? 1, 1, MAX_TALENT);

    entries.push({
      ...createDefaultCharacterProgress(target.characterId, target.element),
      constellation: clampInt(readNumber(item.constellation) ?? 0, 0, MAX_CONSTELLATION),
      currentLevel: level,
      currentAscension: importAscension(item.ascension, level),
      normalSkillLevel: normal,
      elementalSkillLevel: elemental,
      burstLevel: burst,
      goalNormalSkillLevel: Math.max(DEFAULT_GOAL_TALENT, normal),
      goalElementalSkillLevel: Math.max(DEFAULT_GOAL_TALENT, elemental),
      goalBurstLevel: Math.max(DEFAULT_GOAL_TALENT, burst),
    });
    imported.set(normalized, target);
  }

  // Travelers share one level and ascension, so the highest one is used for all of them
  const travelers = entries.filter((entry) => entry.characterId === TRAVELER_ID);
  if (travelers.length > 1) {
    const highest = travelers.reduce((a, b) => (b.currentLevel > a.currentLevel ? b : a));
    if (travelers.some((entry) => entry.currentLevel !== highest.currentLevel)) {
      warnings.push(
        'Az utazók szintje közös: mindegyikhez a legmagasabb utazószint lett használva.'
      );
    }
    for (const entry of travelers) {
      entry.currentLevel = highest.currentLevel;
      entry.currentAscension = highest.currentAscension;
    }
  }

  return { entries, imported };
}

function importWeapons(
  items: RawWeapon[],
  lookup: Lookup,
  imported: Map<string, CharacterTarget>,
  warnings: string[]
): WeaponProgressEntry[] {
  const result: WeaponProgressEntry[] = [];
  for (const item of items) {
    const key = readString(item.key);
    const weapon = lookup.weapons.get(key.toLowerCase());
    if (!weapon) {
      warnings.push(`Ismeretlen fegyver („${key}”) kihagyva.`);
      continue;
    }
    const maxLevel = LEVEL_CAP_BY_ASCENSION[getMaxAscension(weapon)];
    const level = clampInt(readNumber(item.level) ?? 1, 1, maxLevel);
    const owner = findOwner(item.location, weapon.name, imported, warnings);
    const usable = !owner?.weaponType || owner.weaponType === weapon.weaponType;
    if (owner && !usable) {
      warnings.push(
        `„${weapon.name}” nem használható ennél a karakternél (${readString(item.location)}), ezért nincs felszerelve.`
      );
    }

    result.push({
      ...createDefaultWeaponProgress(weapon.id, maxLevel),
      currentLevel: level,
      currentAscension: importAscension(item.ascension, level),
      goalAscension: getAscensionFromLevel(maxLevel),
      refinement: clampInt(readNumber(item.refinement) ?? 1, 1, MAX_REFINE),
      location: usable ? toEntryKey(owner) : undefined,
      lock: item.lock === true,
    });
  }
  return result;
}

function importArtifacts(
  items: RawArtifact[],
  lookup: Lookup,
  imported: Map<string, CharacterTarget>,
  warnings: string[]
): ArtifactProgressEntry[] {
  const result: ArtifactProgressEntry[] = [];
  for (const item of items) {
    const parsed = parseArtifact(item, lookup, imported, warnings);
    if (typeof parsed === 'string') {
      warnings.push(`Artifakt kihagyva: ${parsed}.`);
    } else {
      result.push(parsed);
    }
  }
  return result;
}

/** Returns the artifact, or the reason it cannot be imported */
function parseArtifact(
  item: RawArtifact,
  lookup: Lookup,
  imported: Map<string, CharacterTarget>,
  warnings: string[]
): ArtifactProgressEntry | string {
  const setKey = readString(item.setKey);
  const set = lookup.sets.get(setKey.toLowerCase());
  if (!set) {
    return `ismeretlen szett („${setKey}”)`;
  }
  const slot = ARTIFACT_TYPE_BY_SLOT.get(readString(item.slotKey));
  if (slot === undefined) {
    return `ismeretlen slot („${readString(item.slotKey)}”)`;
  }
  const mainStat = STAT_BY_GOOD_KEY.get(readString(item.mainStatKey));
  if (mainStat === undefined || !MAIN_STATS_BY_SLOT[slot].includes(mainStat)) {
    return `a(z) „${readString(item.mainStatKey)}” főstat nem illik a(z) ${slot} slotba`;
  }
  const rarity = readNumber(item.rarity);
  if (rarity === undefined || !Number.isInteger(rarity) || rarity < 1 || rarity > 5) {
    return `érvénytelen ritkaság („${setKey}”)`;
  }
  const substats = parseSubstats(item.substats);
  if (!substats) {
    return `„${setKey}” nem támogatott alstatot tartalmaz`;
  }
  const unactivatedSubstats = parseSubstats(item.unactivatedSubstats);
  if (!unactivatedSubstats) {
    return `„${setKey}” nem támogatott aktiválatlan alstatot tartalmaz`;
  }

  const entry: ArtifactProgressEntry = {
    instanceId: createInstanceId(),
    setId: set.id,
    slot,
    rarity,
    level: clampInt(readNumber(item.level) ?? 0, 0, MAX_ARTIFACT_LEVEL),
    mainStat,
    substats,
    location: toEntryKey(findOwner(item.location, setKey, imported, warnings)),
    lock: item.lock === true,
  };
  const totalRolls = readNumber(item.totalRolls);
  if (totalRolls !== undefined) {
    entry.totalRolls = clampInt(totalRolls, 0, MAX_ARTIFACT_ROLLS);
  }
  if (typeof item.astralMark === 'boolean') {
    entry.astralMark = item.astralMark;
  }
  if (typeof item.elixirCrafted === 'boolean') {
    entry.elixirCrafted = item.elixirCrafted;
  }
  if (item.unactivatedSubstats !== undefined) {
    entry.unactivatedSubstats = unactivatedSubstats;
  }
  return entry;
}

function toGoodSubstat(substat: ArtifactSubstat): GoodSubstat {
  return {
    key: GOOD_STAT_KEY[substat.stat] as GoodSubstatKey,
    value: substat.value,
    ...(substat.initialValue !== undefined ? { initialValue: substat.initialValue } : {}),
  };
}

/** GOOD 3 artifact fields, only present when the calculator knows them */
function gameOnlyArtifactFields(entry: ArtifactProgressEntry): Partial<GoodArtifact> {
  const fields: Partial<GoodArtifact> = {};
  if (entry.totalRolls !== undefined) {
    fields.totalRolls = entry.totalRolls;
  }
  if (entry.astralMark !== undefined) {
    fields.astralMark = entry.astralMark;
  }
  if (entry.elixirCrafted !== undefined) {
    fields.elixirCrafted = entry.elixirCrafted;
  }
  if (entry.unactivatedSubstats !== undefined) {
    fields.unactivatedSubstats = entry.unactivatedSubstats.map(toGoodSubstat);
  }
  return fields;
}

/** Returns undefined when a substat cannot be represented */
function parseSubstats(list: unknown): ArtifactSubstat[] | undefined {
  if (list === undefined) {
    return [];
  }
  if (!Array.isArray(list)) {
    return undefined;
  }
  const substats: ArtifactSubstat[] = [];
  for (const raw of list) {
    if (!isRecord(raw)) {
      return undefined;
    }
    const substat: RawSubstat = raw;
    if (substat.key === '') {
      continue;
    }
    const stat = STAT_BY_GOOD_KEY.get(readString(substat.key));
    const value = readNumber(substat.value);
    if (stat === undefined || !SUBSTAT_STATS.includes(stat) || value === undefined) {
      return undefined;
    }
    const parsed: ArtifactSubstat = { stat, value };
    const initialValue = readNumber(substat.initialValue);
    if (initialValue !== undefined) {
      parsed.initialValue = initialValue;
    }
    substats.push(parsed);
  }
  return substats;
}

/** Finds the imported character a weapon or artifact is equipped by */
function findOwner(
  value: unknown,
  itemName: string,
  imported: Map<string, CharacterTarget>,
  warnings: string[]
): CharacterTarget | undefined {
  const key = readString(value);
  if (!key) {
    return undefined;
  }
  const owner = imported.get(key.toLowerCase());
  if (!owner) {
    warnings.push(
      `„${itemName}” a fájlban nem szereplő „${key}” karakternél van felszerelve, ezért nincs felszerelve.`
    );
  }
  return owner;
}

function toEntryKey(owner: CharacterTarget | undefined): CharacterEntryKey | undefined {
  return owner && { characterId: owner.characterId, element: owner.element };
}

function artifactExportProblem(entry: ArtifactProgressEntry): string | undefined {
  if (!MAIN_STATS_BY_SLOT[entry.slot].includes(entry.mainStat)) {
    return 'a főstat nem illik a slotba';
  }
  if (entry.rarity < 3 || entry.rarity > 5) {
    return 'a GOOD csak 3-5 csillagos artifaktokat támogat';
  }
  if (entry.substats.some((substat) => !SUBSTAT_STATS.includes(substat.stat))) {
    return 'a GOOD nem támogat egy alstatot';
  }
  if (entry.unactivatedSubstats?.some((substat) => !SUBSTAT_STATS.includes(substat.stat))) {
    return 'a GOOD nem támogat egy aktiválatlan alstatot';
  }
  return undefined;
}

function resolveExportLocation(
  location: CharacterEntryKey | undefined,
  exportedKeys: Map<string, string>
): string {
  if (!location) {
    return '';
  }
  return exportedKeys.get(entryMapKey(location)) ?? '';
}

function travelerKey(element: ElementType | undefined): string | undefined {
  if (element === undefined || element === ElementType.NONE) {
    return undefined;
  }
  return `Traveler${ElementTypeLabel[element]}`;
}

/** Identity of a character entry; Travelers are identified by element */
function entryMapKey(entry: CharacterEntryKey): string {
  return isTravelerId(entry.characterId)
    ? `traveler:${entry.element ?? ''}`
    : `character:${entry.characterId}`;
}

function isTravelerId(characterId: number): boolean {
  return characterId === TRAVELER_ID || characterId === AETHER_ID;
}

function readList<T extends object>(value: unknown, section: string, warnings: string[]): T[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    warnings.push(`A(z) „${section}” szakasz nem lista, ezért kihagyva.`);
    return [];
  }
  const items: T[] = [];
  for (const item of value) {
    if (isRecord(item)) {
      items.push(item as T);
    } else {
      warnings.push(`Érvénytelen bejegyzés kihagyva ebben: „${section}”.`);
    }
  }
  return items;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(Math.max(Math.round(value), min), max);
}

/** Keeps the file's ascension when it is valid for the level; otherwise clamps it into the range */
function importAscension(value: unknown, level: number): number {
  const { min, max } = getAscensionRange(level);
  return clampInt(readNumber(value) ?? min, min, max);
}

function indexBy<T, K>(items: T[], keyOf: (item: T) => K): Map<K, T> {
  const map = new Map<K, T>();
  for (const item of items) {
    map.set(keyOf(item), item);
  }
  return map;
}

function indexByName<T>(items: T[], nameOf: (item: T) => string): Map<string, T> {
  return indexBy(items, (item) => toGoodKey(nameOf(item)).toLowerCase());
}
