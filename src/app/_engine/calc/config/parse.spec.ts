import { ArtifactType, StatType } from '../../../_models/enum';
import { parseTeam } from './parse';

const MEMBER = `
  member Illuga
    level 90 ascension 6 constellation 0
    talents 9 9 9
    weapon DragonsBane level 90 ascension 6 refinement 5
`;

const team = (actions: string, members = MEMBER, settings = 'enemy level 100') =>
  `settings\n${settings}\nteam\n${members}\nactions\n${actions}`;

/** `line: message` of every error */
const errors = (text: string) => parseTeam(text).errors.map((e) => `${e.line}: ${e.message}`);
const messages = (text: string) => parseTeam(text).errors.map((e) => e.message);

const abilities = (text: string) =>
  parseTeam(text).config?.actions.map((a) => (a.type === 'ability' ? a.ability : a.type));

describe('parseTeam', () => {
  it('reads settings, members and actions', () => {
    const { config, errors } = parseTeam(`
      settings
        enemy level 103   # comment
        resistance geo -10
      team
        member Illuga
          level 90 ascension 6 constellation 2
          talents 1 9 10
          weapon DragonsBane level 90 ascension 6 refinement 5
          piece flower SilkenMoonsSerenade 5 20 hp | critRate_=10.5 eleMas=40
          piece sands SilkenMoonsSerenade 5 20 eleMas
        member Columbina
          level 80 ascension 5 constellation 0
          talents 9 9 9
          weapon PrototypeAmber level 90 ascension 6 refinement 1
      actions
        illuga skill headshot
        illuga dash
        wait 1.5s
        swap COLUMBINA
        wait 7f
        Columbina burst
    `);

    expect(errors).toEqual([]);
    expect(config!.enemy).toEqual({ level: 103, resistance: { geo: -0.1 } });
    const [illuga] = config!.members;
    expect(illuga).toEqual(
      jasmine.objectContaining({
        name: 'Illuga',
        constellation: 2,
        talents: { normal: 1, skill: 9, burst: 10 },
      })
    );
    expect(illuga.pieces[0]).toEqual(
      jasmine.objectContaining({
        slot: ArtifactType.FLOWER,
        setKey: 'SilkenMoonsSerenade',
        mainStat: StatType.HP,
        substats: [
          { stat: StatType.CR, value: 10.5 },
          { stat: StatType.EM, value: 40 },
        ],
      })
    );
    expect(config!.actions.map(({ line, ...action }) => action)).toEqual([
      { type: 'ability', member: 0, ability: 'skill', headshot: true },
      { type: 'dash', member: 0 },
      { type: 'wait', frames: 90 },
      { type: 'swap', member: 1 },
      { type: 'wait', frames: 7 },
      { type: 'ability', member: 1, ability: 'burst' },
    ]);
  });

  it('unrolls nested loops with every and on', () => {
    const text = team(`
      repeat 4
        Illuga a
        every 2
          Illuga b
        end
        on 3
          repeat 2
            Illuga c
            on 2
              Illuga d
            end
          end
        end
      end
    `);

    expect(abilities(text)!.join(' ')).toBe('a a b a c c d a b');
  });

  it('reports each problem with its line', () => {
    const cases: [string, string][] = [
      ['wait 5', `'5' is not a duration with a unit: write 5s or 5f`],
      ['wait 1.5f', `frames must be whole, not '1.5f'`],
      ['swap Zibai', `'Zibai' is not a keyword or a team member`],
      ['jump', `'jump' is not a keyword or a team member`],
      ['Illuga skill fast', 'expected: Illuga <ability> [headshot]'],
      ['every 2\nend', `'every' is only valid inside a 'repeat'`],
      ['repeat 0\nend', `the 'repeat' count must be a positive whole number, not '0'`],
      ['repeat 2\nIlluga skill', `'repeat' without 'end'`],
      ['end', `'end' without a block`],
      ['member Illuga', `'member' cannot come after 'actions'`],
    ];
    const first = team('').split('\n').length;
    for (const [actions, message] of cases) {
      expect(errors(team(`${actions}`))).toContain(`${first}: ${message}`);
    }
  });

  it('rejects a wrong team block', () => {
    const cases: [string, string][] = [
      ['member ../x', 'expected: member <Name>'],
      [`${MEMBER}${MEMBER}`, 'Illuga is already in the team'],
      [`${MEMBER} talents 1 1 1`, `the member already has a 'talents' line`],
      [`${MEMBER} level 90`, `the member already has a 'level' line`],
      ['member Illuga', 'Illuga has no level, talents, weapon line'],
      [`${MEMBER} piece hat X 5 20 hp`, `unknown slot 'hat'`],
      [`${MEMBER} piece flower X 5 20 hp | luck=1`, `unknown stat 'luck'`],
      [
        `${MEMBER} piece flower X 5 20 hp\n piece flower X 5 20 hp`,
        'the flower slot is already filled',
      ],
    ];
    for (const [members, message] of cases) {
      expect(messages(team('Illuga skill', members))).toContain(message);
    }
  });

  it('rejects missing blocks and settings', () => {
    expect(messages('')).toEqual([
      `missing the 'settings' block`,
      'the team has no members',
      'there are no actions',
    ]);
    expect(messages(team('Illuga skill', MEMBER, ''))).toEqual([`missing 'enemy level'`]);
    expect(errors('enemy level 1')).toContain(
      `1: expected 'settings', 'team' or 'actions', not 'enemy'`
    );
  });

  it('asks for a swap before an off-field member acts, once per line', () => {
    const members = MEMBER + MEMBER.replace('Illuga', 'Columbina');
    const text = team('repeat 3\nColumbina skill\nend', members);

    expect(messages(text)).toEqual(['Columbina is not on the field, swap first']);
  });

  it('stops runaway loops', () => {
    const limit = 'the action list is longer than 10000 actions';

    expect(messages(team('repeat 1000000\nIlluga skill\nend'))).toContain(limit);
    expect(messages(team('repeat 999999999\nend\nIlluga skill'))).toContain(limit);
  });
});
