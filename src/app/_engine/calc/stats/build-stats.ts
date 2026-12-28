/** The part of a member that is always on: character, weapon and artifact stats */
import { getAscensionFromLevel } from '../../../_models/calculator';
import { Character } from '../../../_models/character';
import { ElementType, StatType } from '../../../_models/enum';
import { GameData, MAX_ARTIFACT_LEVEL } from '../setup';
import { ArtifactSetup, Element, MemberSetup, Modifier, Stat, TalentLevels } from '../types';

const BASE_CRIT_RATE = 0.05;
const BASE_CRIT_DAMAGE = 0.5;
const BASE_ENERGY_RECHARGE = 1;
const MAX_TALENT_LEVEL = 15;

const STATS: Partial<Record<StatType, Stat>> = {
  [StatType.HP]: 'hpFlat',
  [StatType.HP_P]: 'hpPct',
  [StatType.ATK]: 'atkFlat',
  [StatType.ATK_P]: 'atkPct',
  [StatType.DEF]: 'defFlat',
  [StatType.DEF_P]: 'defPct',
  [StatType.EM]: 'em',
  [StatType.ER]: 'er',
  [StatType.CR]: 'cr',
  [StatType.CD]: 'cd',
  [StatType.HB]: 'healing',
};

const DMG_BONUS_ELEMENTS: Partial<Record<StatType, Element>> = {
  [StatType.PHYS_P]: 'physical',
  [StatType.PYRO_P]: 'pyro',
  [StatType.HYDRO_P]: 'hydro',
  [StatType.ELECTRO_P]: 'electro',
  [StatType.CRYO_P]: 'cryo',
  [StatType.ANEMO_P]: 'anemo',
  [StatType.GEO_P]: 'geo',
  [StatType.DENDRO_P]: 'dendro',
};

export const ELEMENT_TYPES: Record<Element, ElementType> = {
  physical: ElementType.NONE,
  pyro: ElementType.PYRO,
  hydro: ElementType.HYDRO,
  electro: ElementType.ELECTRO,
  cryo: ElementType.CRYO,
  anemo: ElementType.ANEMO,
  geo: ElementType.GEO,
  dendro: ElementType.DENDRO,
};

/** Substats the inventory stores in percent */
const PERCENT_SUBSTATS: StatType[] = [
  StatType.HP_P,
  StatType.ATK_P,
  StatType.DEF_P,
  StatType.ER,
  StatType.CR,
  StatType.CD,
];

export type MemberBuild = {
  element: Element;
  /** Including the bonuses from constellations */
  talents: TalentLevels;
  /** Pieces worn, by artifact set id */
  sets: Record<number, number>;
  /** Stats from the character, weapon and artifacts. Passives and set bonuses come from kits */
  modifiers: Modifier[];
};

/** Totals as the character screen shows them, percentages as fractions */
export type StatSheet = {
  hp: number;
  atk: number;
  def: number;
  em: number;
  er: number;
  cr: number;
  cd: number;
  healing: number;
  dmgBonus: Partial<Record<Element, number>>;
};

function statModifier(stat: StatType, value: number): Modifier {
  const element = DMG_BONUS_ELEMENTS[stat];
  if (element) {
    return { stat: 'dmgBonus', value, only: { elements: [element] } };
  }
  return { stat: STATS[stat]!, value };
}

/** A level at an ascension cap has a second entry, `<level>+`, for after ascending */
function statsAt<T>(stats: Record<string, T>, level: number, ascension: number): T {
  const ascended = ascension > getAscensionFromLevel(level);
  return (ascended ? stats[`${level}+`] : undefined) ?? stats[String(level)];
}

function memberElement(member: MemberSetup, character: Character): Element {
  if (member.element) {
    return member.element;
  }
  const entry = Object.entries(ELEMENT_TYPES).find(
    ([, type]) => type === character.profile.elementType
  );
  return entry![0] as Element;
}

/** C3 and C5 each raise the talent named in their text by 3 */
function talentLevels(member: MemberSetup, character: Character): TalentLevels {
  const variant =
    member.element && character.variants?.[ELEMENT_TYPES[member.element] as ElementType];
  const skills = variant ? variant.skills : character.skills;
  const constellation = variant ? variant.constellation : character.constellation;
  const levels = { ...member.talents };
  if (!skills || !constellation) {
    return levels;
  }
  const talents = [
    ['normal', skills.combat1.name],
    ['skill', skills.combat2.name],
    ['burst', skills.combat3.name],
  ] as const;
  for (const [unlockedAt, key] of [
    [3, 'c3'],
    [5, 'c5'],
  ] as const) {
    if (member.constellation < unlockedAt) {
      continue;
    }
    const text = constellation[key].descriptionRaw.replace(/<[^>]*>|\{[^}]*\}/g, '');
    for (const [talent, name] of talents) {
      if (text.includes(name)) {
        levels[talent] = Math.min(levels[talent] + 3, MAX_TALENT_LEVEL);
      }
    }
  }
  return levels;
}

function characterModifiers(member: MemberSetup, character: Character): Modifier[] {
  const stats = statsAt(character.stats, member.level, member.ascension);
  const { substatType } = character.profile;
  const modifiers: Modifier[] = [
    { stat: 'baseHp', value: stats.hp ?? 0 },
    { stat: 'baseAtk', value: stats.attack ?? 0 },
    { stat: 'baseDef', value: stats.defense ?? 0 },
    { stat: 'er', value: BASE_ENERGY_RECHARGE },
  ];
  // the ascension value of a crit stat already includes the base
  if (substatType !== StatType.CR) {
    modifiers.push({ stat: 'cr', value: BASE_CRIT_RATE });
  }
  if (substatType !== StatType.CD) {
    modifiers.push({ stat: 'cd', value: BASE_CRIT_DAMAGE });
  }
  if (stats.specialized) {
    modifiers.push(statModifier(substatType, stats.specialized));
  }
  return modifiers;
}

function weaponModifiers(member: MemberSetup, data: GameData): Modifier[] {
  const weapon = data.weapons[member.weapon.weaponId];
  const stats = statsAt(weapon.stats, member.weapon.level, member.weapon.ascension);
  const modifiers: Modifier[] = [{ stat: 'baseAtk', value: stats.attack ?? 0 }];
  if (weapon.mainStatType && stats.specialized) {
    modifiers.push(statModifier(weapon.mainStatType, stats.specialized));
  }
  return modifiers;
}

/**
 * The inventory stores substats rounded as the game shows them, but the game adds up the exact
 * roll values. This finds the sums of 1 to `maxRolls` rolls that show as `shown`. A few roll
 * combinations show the same number while differing by up to 0.03, their average is used then.
 * A value no combination makes is kept as it is.
 */
export function exactSubstat(
  shown: number,
  tiers: number[],
  maxRolls: number,
  decimals: number
): number {
  // both neighbours of an exact half count
  const tolerance = 0.5 / 10 ** decimals + 1e-6;
  const sums = new Set<number>();
  const roll = (sum: number, count: number, from: number) => {
    if (count && Math.abs(sum - shown) <= tolerance) {
      sums.add(Math.round(sum * 1e4) / 1e4);
    }
    if (count < maxRolls) {
      for (let tier = from; tier < tiers.length; tier++) {
        roll(sum + tiers[tier], count + 1, tier);
      }
    }
  };
  roll(0, 0, 0);
  return sums.size ? [...sums].reduce((a, b) => a + b) / sums.size : shown;
}

function substatValue(
  { rarity, level }: ArtifactSetup,
  { stat, value }: ArtifactSetup['substats'][number],
  data: GameData
): number {
  const percent = PERCENT_SUBSTATS.includes(stat);
  const scale = percent ? 100 : 1;
  const tiers = data.artifactSubstatRolls[rarity]?.[stat] ?? [];
  // the roll it starts with, plus one for every upgrade that rolls a substat
  const maxRolls = 1 + Math.floor(level / 4);
  return (
    exactSubstat(
      value,
      tiers.map((tier) => tier * scale),
      maxRolls,
      percent ? 1 : 0
    ) / scale
  );
}

function artifactModifiers(artifact: ArtifactSetup, data: GameData): Modifier[] {
  const mainValue = data.artifactMainStats[artifact.rarity][artifact.mainStat]![artifact.level];
  return [
    statModifier(artifact.mainStat, mainValue),
    ...artifact.substats.map((substat) =>
      statModifier(substat.stat, substatValue(artifact, substat, data))
    ),
  ];
}

/** Expects a setup that passed `validateSetup` */
export function buildMember(member: MemberSetup, data: GameData): MemberBuild {
  const character = data.characters[member.characterId];
  const sets: Record<number, number> = {};
  for (const { setId } of member.artifacts) {
    sets[setId] = (sets[setId] ?? 0) + 1;
  }
  return {
    element: memberElement(member, character),
    talents: talentLevels(member, character),
    sets,
    modifiers: [
      ...characterModifiers(member, character),
      ...weaponModifiers(member, data),
      ...member.artifacts.flatMap((artifact) => artifactModifiers(artifact, data)),
    ],
  };
}

export function statSheet(modifiers: Modifier[]): StatSheet {
  const sum = (stat: Stat) =>
    modifiers.reduce(
      (total, m) =>
        m.stat === stat && !m.only && typeof m.value === 'number' ? total + m.value : total,
      0
    );
  const dmgBonus: StatSheet['dmgBonus'] = {};
  for (const { stat, value, only } of modifiers) {
    if (stat === 'dmgBonus' && typeof value === 'number') {
      for (const element of only?.elements ?? []) {
        dmgBonus[element] = (dmgBonus[element] ?? 0) + value;
      }
    }
  }
  return {
    hp: sum('baseHp') * (1 + sum('hpPct')) + sum('hpFlat'),
    atk: sum('baseAtk') * (1 + sum('atkPct')) + sum('atkFlat'),
    def: sum('baseDef') * (1 + sum('defPct')) + sum('defFlat'),
    em: sum('em'),
    er: sum('er'),
    cr: sum('cr'),
    cd: sum('cd'),
    healing: sum('healing'),
    dmgBonus,
  };
}
