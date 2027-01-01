import { ArtifactType, StatType } from '../../_models/enum';
import { validateSetup } from './setup';
import { teamSetup, testData } from './test-data';

describe('validateSetup', () => {
  const data = testData();

  it('accepts a team with a timestamped action list', () => {
    expect(validateSetup(teamSetup(), data)).toEqual([]);
  });

  it('rejects builds the game does not allow', () => {
    const setup = teamSetup();
    setup.team[0].ascension = 2;
    setup.team[0].talents.burst = 12;
    setup.team[1].weapon.weaponId = setup.team[0].weapon.weaponId;
    setup.team[1].artifacts = [
      {
        setId: 15043,
        slot: ArtifactType.PLUME,
        rarity: 4,
        level: 20,
        mainStat: StatType.CR,
        substats: [],
      },
    ];

    expect(validateSetup(setup, data)).toEqual([
      'team[0]: ascension 2 is not possible at level 90',
      'team[0]: burst talent level must be between 1 and 10',
      "team[1]: Columbina cannot use Dragon's Bane",
      'team[1].artifacts[0]: level 20 is not between 0 and 16',
      `team[1].artifacts[0]: ${StatType.CR} cannot be the main stat of ${ArtifactType.PLUME}`,
    ]);
  });

  it('rejects actions that cannot happen', () => {
    const setup = teamSetup();
    setup.actions = [
      { frame: 50, type: 'ability', member: 1, ability: 'skill' },
      { frame: 10, type: 'swap', member: 1 },
      { frame: 60, type: 'reaction', reaction: 'swirl', contributors: [0, 1] },
      { frame: 2000, type: 'swap', member: 3 },
    ];

    expect(validateSetup(setup, data)).toEqual([
      'actions[0]: member 1 is not on the field, swap first',
      'actions[1]: frame 10 is before the previous action',
      'actions[2]: swirl has exactly one contributor',
      'actions[2]: swirl needs pyro, hydro, electro or cryo to spread',
      'actions[3]: frame 2000 is outside of the duration',
      'actions[3]: there is no member 3',
    ]);
  });
});
