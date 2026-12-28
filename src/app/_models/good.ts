/**
 * GOOD (Genshin Open Object Description) v3 types.
 * Field names follow the genshin-optimizer schema (libs/gi/schema).
 */

export const GOOD_FORMAT = 'GOOD';
export const GOOD_VERSION = 3;

export type GoodSubstatKey =
  | 'hp'
  | 'hp_'
  | 'atk'
  | 'atk_'
  | 'def'
  | 'def_'
  | 'eleMas'
  | 'enerRech_'
  | 'critRate_'
  | 'critDMG_';

export type GoodMainStatKey =
  | GoodSubstatKey
  | 'heal_'
  | 'physical_dmg_'
  | 'anemo_dmg_'
  | 'geo_dmg_'
  | 'electro_dmg_'
  | 'hydro_dmg_'
  | 'pyro_dmg_'
  | 'cryo_dmg_'
  | 'dendro_dmg_';

export type GoodArtifactSlotKey = 'flower' | 'plume' | 'sands' | 'goblet' | 'circlet';

export type GoodSubstat = {
  key: GoodSubstatKey | '';
  value: number;
  initialValue?: number; // GOOD 3
};

export type GoodCharacter = {
  key: string;
  level: number; // 1-90, 95 or 100
  constellation: number; // 0-6
  ascension: number; // 0-6
  talent: {
    auto: number;
    skill: number;
    burst: number;
  };
};

export type GoodWeapon = {
  key: string;
  level: number; // 1-90
  ascension: number; // 0-6
  refinement: number; // 1-5
  location: string; // character key, or '' when unequipped
  lock: boolean;
};

export type GoodArtifact = {
  setKey: string;
  slotKey: GoodArtifactSlotKey;
  level: number; // 0-20
  rarity: number; // 1-5
  mainStatKey: GoodMainStatKey;
  location: string; // character key, or '' when unequipped
  lock: boolean;
  substats: GoodSubstat[];
  // GOOD 3 fields
  totalRolls?: number; // 0-9, includes starting rolls
  astralMark?: boolean;
  elixirCrafted?: boolean;
  unactivatedSubstats?: GoodSubstat[];
};

export type GoodData = {
  format: typeof GOOD_FORMAT;
  source: string;
  version: typeof GOOD_VERSION;
  characters?: GoodCharacter[];
  weapons?: GoodWeapon[];
  artifacts?: GoodArtifact[];
  /** Owned counts keyed by GOOD material key, e.g. HerosWit (GOOD 2+) */
  materials?: Record<string, number>;
};
