import {
  getAscensionFromLevel,
  LEVEL_CAP_BY_ASCENSION,
  MAX_GOAL_LEVEL,
} from '../../_models/calculator';

/** Levels where an ascension is required; shown in dropdowns as e.g. "20+" */
const ASCENSION_CAPS = LEVEL_CAP_BY_ASCENSION.slice(0, -1);

/** Level dropdown values from 1 to maxLevel; ascension caps are shown as e.g. "20+" */
export function buildLevelOptions(maxLevel: number): (number | string)[] {
  const options: (number | string)[] = [];
  for (let level = 1; level <= maxLevel; level++) {
    options.push(level);
    if (ASCENSION_CAPS.includes(level) && level < maxLevel) {
      options.push(`${level}+`);
    }
  }
  return options;
}

export type LevelProgress = {
  currentLevel: number;
  currentAscension: number;
  goalLevel: number;
  goalAscension: number;
};

export function isLevelGoalReached(progress: LevelProgress): boolean {
  return (
    progress.currentLevel > progress.goalLevel ||
    (progress.currentLevel === progress.goalLevel &&
      progress.currentAscension >= progress.goalAscension)
  );
}

type LevelPosition = { level: number; ascension: number };

/** Dropdown value for a level and ascension; the ascended option of a cap level is shown as e.g. "20+" */
export function getLevelOptionValue(level: number, ascension: number): string {
  return ascension > getAscensionFromLevel(level) ? `${level}+` : `${level}`;
}

/** A dropdown value is a level; "20+" is level 20 after its ascension, plain "20" is before it */
function parseLevelOption(value: string): LevelPosition {
  const level = parseInt(value, 10);
  return {
    level,
    ascension: getAscensionFromLevel(level) + (value.endsWith('+') ? 1 : 0),
  };
}

function isBefore(a: LevelPosition, b: LevelPosition): boolean {
  return a.level < b.level || (a.level === b.level && a.ascension < b.ascension);
}

/** A level above 90 cannot be a goal, so it becomes level 90 */
function toGoal(position: LevelPosition): LevelPosition {
  return position.level > MAX_GOAL_LEVEL
    ? { level: MAX_GOAL_LEVEL, ascension: position.ascension }
    : position;
}

/**
 * Updates for a level dropdown change: a current level above the goal raises the goal,
 * and a goal below the current level is clamped to it. Goals stop at level 90.
 */
export function getLevelUpdates(
  progress: LevelProgress,
  field: 'currentLevel' | 'goalLevel',
  value: string
): Partial<LevelProgress> {
  const selected = parseLevelOption(value);
  if (field === 'goalLevel') {
    const current = { level: progress.currentLevel, ascension: progress.currentAscension };
    const goal = toGoal(isBefore(selected, current) ? current : selected);
    return { goalLevel: goal.level, goalAscension: goal.ascension };
  }

  const goal = { level: progress.goalLevel, ascension: progress.goalAscension };
  const raised = toGoal(selected);
  return {
    currentLevel: selected.level,
    currentAscension: selected.ascension,
    ...(isBefore(goal, raised) ? { goalLevel: raised.level, goalAscension: raised.ascension } : {}),
  };
}
