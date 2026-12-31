/** Real game data and a small valid setup for the calculator specs */
import mainStats from '../../../assets/json/artifact-main-stats.json';
import substatRolls from '../../../assets/json/artifact-substat-rolls.json';
import columbina from '../../../assets/json/characters/columbina.json';
import illuga from '../../../assets/json/characters/illuga.json';
import linnea from '../../../assets/json/characters/linnea.json';
import columbinaAttacks from '../../../assets/json/attacks/columbina.json';
import illugaAttacks from '../../../assets/json/attacks/illuga.json';
import linneaAttacks from '../../../assets/json/attacks/linnea.json';
import icdGroups from '../../../assets/json/icd-groups.json';
import dragonsBane from '../../../assets/json/weapons/dragonsbane.json';
import favoniusWarbow from '../../../assets/json/weapons/favoniuswarbow.json';
import prototypeAmber from '../../../assets/json/weapons/prototypeamber.json';
import { Character } from '../../_models/character';
import { ArtifactType, StatType } from '../../_models/enum';
import { Weapon } from '../../_models/weapons';
import { GameData } from './setup';
import { CharacterAttackData, MemberSetup, Setup } from './types';

export const ILLUGA = 10000127;
export const COLUMBINA = 10000125;
export const LINNEA = 10000130;
export const DRAGONS_BANE = 13401;
export const PROTOTYPE_AMBER = 14406;
export const FAVONIUS_WARBOW = 15401;

export function testData(): GameData {
  return {
    characters: {
      [ILLUGA]: illuga as unknown as Character,
      [COLUMBINA]: columbina as unknown as Character,
      [LINNEA]: linnea as unknown as Character,
    },
    weapons: {
      [DRAGONS_BANE]: dragonsBane as unknown as Weapon,
      [PROTOTYPE_AMBER]: prototypeAmber as unknown as Weapon,
      [FAVONIUS_WARBOW]: favoniusWarbow as unknown as Weapon,
    },
    artifactMainStats: mainStats as GameData['artifactMainStats'],
    artifactSubstatRolls: substatRolls as GameData['artifactSubstatRolls'],
    attacks: {
      [ILLUGA]: illugaAttacks as CharacterAttackData,
      [COLUMBINA]: columbinaAttacks as CharacterAttackData,
      [LINNEA]: linneaAttacks as CharacterAttackData,
    },
    icdGroups,
  };
}

export function illugaSetup(): MemberSetup {
  return {
    characterId: ILLUGA,
    level: 90,
    ascension: 6,
    constellation: 0,
    talents: { normal: 9, skill: 9, burst: 9 },
    weapon: { weaponId: DRAGONS_BANE, level: 90, ascension: 6, refinement: 5 },
    artifacts: [
      {
        setId: 15042,
        slot: ArtifactType.FLOWER,
        rarity: 5,
        level: 20,
        mainStat: StatType.HP,
        substats: [
          { stat: StatType.CR, value: 10 },
          { stat: StatType.EM, value: 40 },
        ],
      },
    ],
  };
}

export function columbinaSetup(): MemberSetup {
  return {
    characterId: COLUMBINA,
    level: 90,
    ascension: 6,
    constellation: 0,
    talents: { normal: 9, skill: 9, burst: 9 },
    weapon: { weaponId: PROTOTYPE_AMBER, level: 90, ascension: 6, refinement: 1 },
    artifacts: [],
  };
}

export function teamSetup(): Setup {
  return {
    team: [illugaSetup(), columbinaSetup()],
    enemy: { level: 100, resistance: {} },
    duration: 1080,
    actions: [
      { frame: 0, type: 'ability', member: 0, ability: 'burst' },
      { frame: 100, type: 'swap', member: 1 },
      { frame: 110, type: 'ability', member: 1, ability: 'skill' },
    ],
  };
}
