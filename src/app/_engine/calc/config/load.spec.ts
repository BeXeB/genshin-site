import emblem from '../../../../assets/json/artifacts/emblemofseveredfate.json';
import silken from '../../../../assets/json/artifacts/silkenmoonsserenade.json';
import columbinaAttacks from '../../../../assets/json/attacks/columbina.json';
import illugaAttacks from '../../../../assets/json/attacks/illuga.json';
import columbina from '../../../../assets/json/characters/columbina.json';
import illuga from '../../../../assets/json/characters/illuga.json';
import dragonsBane from '../../../../assets/json/weapons/dragonsbane.json';
import prototypeAmber from '../../../../assets/json/weapons/prototypeamber.json';
import { KITS } from '../../../_kits';
import { simulateTeam } from '../registry';
import { testData } from '../test-data';
import { ReadJson, TeamConfigError, loadTeam } from './load';

const readJson: ReadJson = async (path) => {
  const { artifactMainStats, artifactSubstatRolls, icdGroups } = testData();
  const files: Record<string, unknown> = {
    'artifact-main-stats.json': artifactMainStats,
    'artifact-substat-rolls.json': artifactSubstatRolls,
    'icd-groups.json': icdGroups,
    'artifacts/emblemofseveredfate.json': emblem,
    'artifacts/silkenmoonsserenade.json': silken,
    'attacks/columbina.json': columbinaAttacks,
    'attacks/illuga.json': illugaAttacks,
    'characters/columbina.json': columbina,
    'characters/illuga.json': illuga,
    'weapons/dragonsbane.json': dragonsBane,
    'weapons/prototypeamber.json': prototypeAmber,
  };
  return files[path];
};

const TEAM = `settings
  enemy level 100
team
  member illuga
    level 90 ascension 6 constellation 0
    talents 9 9 9
    weapon DragonsBane level 90 ascension 6 refinement 5
    piece flower SilkenMoonsSerenade 5 20 hp | critRate_=10
    piece sands EmblemOfSeveredFate 5 20 eleMas
  member Columbina
    level 90 ascension 6 constellation 0
    talents 9 9 9
    weapon PrototypeAmber level 90 ascension 6 refinement 1
actions
  Illuga burst
  swap Columbina
  Columbina skill
`;

const load = (text: string) => loadTeam(text, 'x.team', KITS, readJson);

async function failure(text: string): Promise<string[]> {
  try {
    await load(text);
  } catch (error) {
    expect(error).toBeInstanceOf(TeamConfigError);
    return (error as TeamConfigError).message.split('\n');
  }
  return [];
}

describe('loadTeam', () => {
  it('builds a setup that simulates', async () => {
    const { setup, data, locate } = await load(TEAM);
    const result = simulateTeam(setup, data, KITS);

    expect(setup.duration).toBeUndefined();
    expect(setup.team[0].artifacts.map((a) => a.setId)).toEqual([15042, 15020]);
    expect(result.totalDamage).toBeGreaterThan(0);
    expect(locate('actions[1]: member 1 waits')).toBe('x.team:16: Columbina waits');
  });

  it('points at the line of unknown names', async () => {
    const text = TEAM.replace(/illuga/gi, 'Nobody')
      .replace('PrototypeAmber', 'NoBow')
      .replace('EmblemOfSeveredFate', 'NoSet');

    expect(await failure(text)).toEqual([
      "x.team:4: unknown character 'Nobody'",
      "x.team:9: unknown artifact set 'NoSet'",
      "x.team:13: unknown weapon 'NoBow'",
    ]);
  });

  it('rejects what would skew the result silently', async () => {
    const text = TEAM.replace('SilkenMoonsSerenade', 'EmblemOfSeveredFate');

    expect(await failure(text)).toEqual([
      'x.team:9: the bonus of EmblemOfSeveredFate is not modelled yet',
    ]);
  });

  it('points engine problems and unknown abilities at their lines', async () => {
    expect(await failure(TEAM.replace('talents 9 9 9', 'talents 9 11 9'))).toEqual([
      'x.team:4: illuga: skill talent level must be between 1 and 10',
    ]);
    expect(await failure(TEAM.replace('Columbina skill', 'Columbina n9'))).toEqual([
      "x.team:17: Columbina has no ability 'n9'",
    ]);
    expect(await failure(TEAM.replace('enemy level 100', 'enemy level 0'))).toEqual([
      'x.team:2: enemy: level must be a positive whole number',
    ]);
  });

  it('returns the warnings of the team at their lines', async () => {
    const { warnings } = await load(TEAM);

    expect(warnings).toContain("x.team:7: illuga: the passive of Dragon's Bane is not modelled");
  });
});
