/** A team setup from the calculator inventory, so imported characters can be simulated */
import { CalculatorInventory, CharacterEntryKey, isSameEntry } from '../../_models/calculator';
import { ELEMENT_TYPES } from './stats/build-stats';
import { Element, MemberSetup } from './types';

export type OwnedGear = Pick<CalculatorInventory, 'characters' | 'weapons' | 'artifacts'>;

/** The character as it is now, with what it has equipped */
export function memberFromInventory(inventory: OwnedGear, key: CharacterEntryKey): MemberSetup {
  const equippedHere = ({ location }: { location?: CharacterEntryKey }) =>
    !!location && isSameEntry(location, key);

  const character = inventory.characters.find((entry) => isSameEntry(entry, key));
  if (!character) {
    throw new Error(`Character ${key.characterId} is not in the inventory`);
  }
  const weapon = inventory.weapons.find(equippedHere);
  if (!weapon) {
    throw new Error(`Character ${key.characterId} has no weapon equipped`);
  }
  const element = Object.entries(ELEMENT_TYPES).find(([, type]) => type === key.element);

  return {
    characterId: character.characterId,
    ...(element ? { element: element[0] as Element } : {}),
    level: character.currentLevel,
    ascension: character.currentAscension,
    constellation: character.constellation,
    talents: {
      normal: character.normalSkillLevel,
      skill: character.elementalSkillLevel,
      burst: character.burstLevel,
    },
    weapon: {
      weaponId: weapon.weaponId,
      level: weapon.currentLevel,
      ascension: weapon.currentAscension,
      refinement: weapon.refinement,
    },
    artifacts: inventory.artifacts
      .filter(equippedHere)
      .map(({ setId, slot, rarity, level, mainStat, substats }) => ({
        setId,
        slot,
        rarity,
        level,
        mainStat,
        substats,
      })),
  };
}
