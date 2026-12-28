import { getLevelOptionValue, getLevelUpdates } from './level-options';

describe('getLevelUpdates', () => {
  it('sets the ascended position for a "+" option', () => {
    const updates = getLevelUpdates(
      { currentLevel: 1, currentAscension: 0, goalLevel: 1, goalAscension: 0 },
      'currentLevel',
      '20+'
    );

    expect(updates).toEqual({
      currentLevel: 20,
      currentAscension: 1,
      goalLevel: 20,
      goalAscension: 1,
    });
  });

  it('keeps the goal when a plain level is chosen and the goal is still ahead', () => {
    const updates = getLevelUpdates(
      { currentLevel: 10, currentAscension: 0, goalLevel: 40, goalAscension: 1 },
      'currentLevel',
      '20'
    );

    expect(updates).toEqual({ currentLevel: 20, currentAscension: 0 });
  });

  it('moves a goal below the current position up to it', () => {
    const updates = getLevelUpdates(
      { currentLevel: 40, currentAscension: 1, goalLevel: 50, goalAscension: 0 },
      'goalLevel',
      '20+'
    );

    expect(updates).toEqual({ goalLevel: 40, goalAscension: 1 });
  });

  it('keeps the goal at 90 for a current level above it', () => {
    const progress = { currentLevel: 80, currentAscension: 6, goalLevel: 90, goalAscension: 6 };

    expect(getLevelUpdates(progress, 'currentLevel', '95')).toEqual({
      currentLevel: 95,
      currentAscension: 6,
    });
    expect(
      getLevelUpdates({ ...progress, goalLevel: 80, goalAscension: 5 }, 'currentLevel', '100')
    ).toEqual({ currentLevel: 100, currentAscension: 6, goalLevel: 90, goalAscension: 6 });
    expect(getLevelUpdates({ ...progress, currentLevel: 95 }, 'goalLevel', '50')).toEqual({
      goalLevel: 90,
      goalAscension: 6,
    });
  });
});

describe('getLevelOptionValue', () => {
  it('shows the ascended option of a cap level with a "+"', () => {
    expect(getLevelOptionValue(20, 1)).toBe('20+');
    expect(getLevelOptionValue(20, 0)).toBe('20');
  });
});
