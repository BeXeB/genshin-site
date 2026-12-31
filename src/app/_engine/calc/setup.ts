/** Game data the calculator reads and validation of what the user entered */
import { MAIN_STATS_BY_SLOT, SUBSTAT_STATS } from '../../_models/artifacts';
import { AETHER_ID, getAscensionRange, TRAVELER_ID } from '../../_models/calculator';
import { Character } from '../../_models/character';
import { StatType } from '../../_models/enum';
import { Weapon } from '../../_models/weapons';
import {
  ArtifactSetup,
  Element,
  CharacterAttackData,
  IcdGroup,
  MemberSetup,
  ReactionAction,
  Setup,
} from './types';

/** Elements an ordinary Swirl can spread */
const SWIRL_ELEMENTS: Element[] = ['pyro', 'hydro', 'electro', 'cryo'];

export type GameData = {
  /** By character id */
  characters: Record<number, Character>;
  /** By weapon id */
  weapons: Record<number, Weapon>;
  /** `assets/json/artifact-main-stats.json`: values by rarity and stat, indexed by level */
  artifactMainStats: Record<number, Partial<Record<StatType, number[]>>>;
  /** `assets/json/artifact-substat-rolls.json`: the values one substat roll can have */
  artifactSubstatRolls: Record<number, Partial<Record<StatType, number[]>>>;
  /** `assets/json/attacks/<character>.json`, by character id */
  attacks: Record<number, CharacterAttackData>;
  /** `assets/json/icd-groups.json`, by group name */
  icdGroups: Record<string, IcdGroup>;
};

export const MAX_ARTIFACT_LEVEL: Record<number, number> = { 1: 4, 2: 4, 3: 12, 4: 16, 5: 20 };

const RANKED_REACTIONS: ReactionAction['reaction'][] = [
  'lunar-charged',
  'lunar-crystallize',
  'stellar-swirl',
];

function isIntegerIn(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function validateLevel(
  level: number,
  ascension: number,
  stats: object,
  at: string,
  errors: string[]
): void {
  if (!(String(level) in stats)) {
    errors.push(`${at}: there are no stats for level ${level}`);
    return;
  }
  const { min, max } = getAscensionRange(level);
  if (!isIntegerIn(ascension, min, max)) {
    errors.push(`${at}: ascension ${ascension} is not possible at level ${level}`);
  }
}

function validateArtifacts(artifacts: ArtifactSetup[], at: string, errors: string[]): void {
  const slots = new Set<string>();
  artifacts.forEach((artifact, index) => {
    const piece = `${at}.artifacts[${index}]`;
    if (slots.has(artifact.slot)) {
      errors.push(`${piece}: the slot is already used`);
    }
    slots.add(artifact.slot);
    const maxLevel = MAX_ARTIFACT_LEVEL[artifact.rarity];
    if (maxLevel === undefined) {
      errors.push(`${piece}: rarity ${artifact.rarity} does not exist`);
    } else if (!isIntegerIn(artifact.level, 0, maxLevel)) {
      errors.push(`${piece}: level ${artifact.level} is not between 0 and ${maxLevel}`);
    }
    if (!MAIN_STATS_BY_SLOT[artifact.slot]?.includes(artifact.mainStat)) {
      errors.push(`${piece}: ${artifact.mainStat} cannot be the main stat of ${artifact.slot}`);
    }
    for (const substat of artifact.substats) {
      if (!SUBSTAT_STATS.includes(substat.stat) || !Number.isFinite(substat.value)) {
        errors.push(`${piece}: ${substat.stat} ${substat.value} is not a valid substat`);
      }
    }
  });
}

function validateMember(member: MemberSetup, data: GameData, at: string, errors: string[]): void {
  const character = data.characters[member.characterId];
  if (!character) {
    errors.push(`${at}: unknown character ${member.characterId}`);
    return;
  }
  validateLevel(member.level, member.ascension, character.stats, at, errors);
  if (!isIntegerIn(member.constellation, 0, 6)) {
    errors.push(`${at}: constellation must be between 0 and 6`);
  }
  for (const [talent, level] of Object.entries(member.talents)) {
    if (!isIntegerIn(level, 1, 10)) {
      errors.push(`${at}: ${talent} talent level must be between 1 and 10`);
    }
  }
  if (
    (character.profile.id === TRAVELER_ID || character.profile.id === AETHER_ID) &&
    !member.element
  ) {
    errors.push(`${at}: the Traveler needs an element`);
  }

  const { weaponId, level, ascension, refinement } = member.weapon;
  const weapon = data.weapons[weaponId];
  if (!weapon) {
    errors.push(`${at}: unknown weapon ${weaponId}`);
  } else {
    if (weapon.weaponType !== character.profile.weaponType) {
      errors.push(`${at}: ${character.profile.name} cannot use ${weapon.name}`);
    }
    validateLevel(level, ascension, weapon.stats, `${at}.weapon`, errors);
    if (!isIntegerIn(refinement, 1, 5)) {
      errors.push(`${at}.weapon: refinement must be between 1 and 5`);
    }
  }
  validateArtifacts(member.artifacts, at, errors);
}

/** Actions that are out of order or could not be done in game */
export function validateActions(setup: Setup): string[] {
  const errors: string[] = [];
  const isMember = (index: number) => isIntegerIn(index, 0, setup.team.length - 1);
  let activeMember = 0;
  let previousFrame = 0;

  setup.actions.forEach((action, index) => {
    const at = `actions[${index}]`;
    if (!isIntegerIn(action.frame, 0, setup.duration - 1)) {
      errors.push(`${at}: frame ${action.frame} is outside of the duration`);
    } else if (action.frame < previousFrame) {
      errors.push(`${at}: frame ${action.frame} is before the previous action`);
    } else {
      previousFrame = action.frame;
    }

    if (action.type === 'reaction') {
      const { reaction, contributors } = action;
      if (!contributors.length || !contributors.every(isMember)) {
        errors.push(`${at}: contributors must be team members`);
      } else if (new Set(contributors).size !== contributors.length) {
        errors.push(`${at}: contributors must be different members`);
      } else if (!RANKED_REACTIONS.includes(reaction) && contributors.length !== 1) {
        errors.push(`${at}: ${reaction} has exactly one contributor`);
      }
      if (reaction === 'swirl' && !SWIRL_ELEMENTS.includes(action.element!)) {
        errors.push(`${at}: swirl needs pyro, hydro, electro or cryo to spread`);
      }
      if (reaction === 'stellar-swirl' && !action.stage) {
        errors.push(`${at}: stellar-swirl needs a stage`);
      }
    } else if (!isMember(action.member)) {
      errors.push(`${at}: there is no member ${action.member}`);
    } else if (action.type === 'swap') {
      activeMember = action.member;
    } else if (action.member !== activeMember) {
      errors.push(`${at}: member ${action.member} is not on the field, swap first`);
    }
  });
  return errors;
}

/** Problems that make a setup impossible to simulate, empty when it is valid */
export function validateSetup(setup: Setup, data: GameData): string[] {
  const errors: string[] = [];
  if (!isIntegerIn(setup.team.length, 1, 4)) {
    errors.push('team: a team has 1 to 4 members');
  }
  if (new Set(setup.team.map((m) => m.characterId)).size !== setup.team.length) {
    errors.push('team: a character can only be in the team once');
  }
  setup.team.forEach((member, index) => validateMember(member, data, `team[${index}]`, errors));
  if (!isIntegerIn(setup.enemy.level, 1, 200)) {
    errors.push('enemy: level must be a positive whole number');
  }
  if (!Object.values(setup.enemy.resistance).every(Number.isFinite)) {
    errors.push('enemy: resistances must be numbers');
  }
  if (!Number.isInteger(setup.duration) || setup.duration <= 0) {
    errors.push('duration: must be a positive number of frames');
  }
  errors.push(...validateActions(setup));
  return errors;
}
