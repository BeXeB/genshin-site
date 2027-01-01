/**
 * Turns the text of a `.team` file into a setup and the game data it needs. Errors point at the
 * line they come from.
 */
import { AETHER_ID, TRAVELER_ID } from '../../../_models/calculator';
import { Character } from '../../../_models/character';
import { Weapon } from '../../../_models/weapons';
import { WEAPON_KEY_OVERRIDES } from '../../good-mapper';
import { buildDefs } from '../registry';
import { GameData, validateSetup } from '../setup';
import { CharacterAttackData, KitRegistry, Setup } from '../types';
import { ConfigError, ConfigMember, TeamConfig, parseTeam } from './parse';

/** Reads a file of `assets/json`, `undefined` when there is none */
export type ReadJson = (path: string) => Promise<unknown>;

export type LoadedTeam = {
  setup: Setup;
  data: GameData;
  /** Engine warnings of the team, each pointing at its line like the errors */
  warnings: string[];
  /** Points an error or warning of the engine at the line of the file */
  locate: (message: string) => string;
};

export class TeamConfigError extends Error {
  constructor(
    readonly errors: ConfigError[],
    file: string
  ) {
    super(errors.map((error) => format(file, error)).join('\n'));
    this.name = 'TeamConfigError';
  }
}

export async function loadTeam(
  text: string,
  file: string,
  registry: KitRegistry,
  readJson: ReadJson
): Promise<LoadedTeam> {
  const { config, errors } = parseTeam(text);
  if (!config) {
    throw new TeamConfigError(errors, file);
  }
  const { setup, data } = await resolve(config, file, registry, readJson);
  const locate = (message: string) => format(file, toError(config, message));
  const fail = (failures: ConfigError[]) => {
    if (failures.length) {
      throw new TeamConfigError(failures, file);
    }
  };

  fail(validateSetup(setup, data).map((message) => toError(config, message)));

  const { defs, warnings } = buildDefs(setup, data, registry);
  fail(
    config.actions.flatMap((action) => {
      if (action.type !== 'ability') {
        return [];
      }
      if (defs[action.member].abilities.some((ability) => ability.id === action.ability)) {
        return [];
      }
      const { name } = config.members[action.member];
      return [{ line: action.line, message: `${name} has no ability '${action.ability}'` }];
    })
  );
  return { setup, data, warnings: warnings.map(locate), locate };
}

/** `weapons/<name>.json` of a GOOD weapon key */
function weaponFile(key: string): string {
  const renamed = Object.entries(WEAPON_KEY_OVERRIDES).find(
    ([, good]) => good.toLowerCase() === key.toLowerCase()
  );
  const stem = renamed ? renamed[0].replace(/[^A-Za-z0-9]/g, '') : key;
  return `weapons/${stem.toLowerCase()}.json`;
}

/** Reads the files the team needs and turns names into ids */
async function resolve(
  config: TeamConfig,
  file: string,
  registry: KitRegistry,
  readJson: ReadJson
): Promise<{ setup: Setup; data: GameData }> {
  const errors: ConfigError[] = [];
  const read = async <T>(path: string) => (await readJson(path)) as T | undefined;
  const required = async <T>(path: string) => {
    const json = await read<T>(path);
    if (json === undefined) {
      throw new Error(`${path} is missing`);
    }
    return json;
  };

  const data: GameData = {
    characters: {},
    weapons: {},
    artifactMainStats: await required('artifact-main-stats.json'),
    artifactSubstatRolls: await required('artifact-substat-rolls.json'),
    attacks: {},
    icdGroups: await required('icd-groups.json'),
  };

  const loadMember = async (member: ConfigMember) => {
    const { name, weapon } = member;
    const setKeys = [...new Set(member.pieces.map((piece) => piece.setKey.toLowerCase()))];
    const [character, weaponData, ...sets] = await Promise.all([
      read<Character>(`characters/${name.toLowerCase()}.json`),
      read<Weapon>(weaponFile(weapon.key)),
      ...setKeys.map((key) => read<{ id: number }>(`artifacts/${key}.json`)),
    ]);
    const setIds = new Map(setKeys.map((key, i) => [key, sets[i]?.id]));

    // characters/profiles.json is a list of profiles, not a character
    const profile = character?.profile;
    if (!profile) {
      errors.push({ line: member.line, message: `unknown character '${name}'` });
    } else {
      data.characters[profile.id] = character;
      if (!registry.characters[profile.id]) {
        errors.push({ line: member.line, message: `there is no kit for ${profile.name} yet` });
      }
      if (member.element && profile.id !== TRAVELER_ID && profile.id !== AETHER_ID) {
        errors.push({ line: member.line, message: `${profile.name} cannot change element` });
      }
      const attacks = await read<CharacterAttackData>(`attacks/${profile.normalizedName}.json`);
      if (attacks) {
        data.attacks[profile.id] = attacks;
      }
    }

    if (!weaponData) {
      errors.push({ line: weapon.line, message: `unknown weapon '${weapon.key}'` });
    } else {
      data.weapons[weaponData.id] = weaponData;
    }

    const artifacts = member.pieces.map(({ line, setKey, ...piece }) => {
      const setId = setIds.get(setKey.toLowerCase());
      if (setId === undefined) {
        errors.push({ line, message: `unknown artifact set '${setKey}'` });
      } else {
        const same = member.pieces.filter((p) => p.setKey.toLowerCase() === setKey.toLowerCase());
        // a bonus that would be active but does nothing would skew the result silently
        if (!registry.sets[setId] && same[1]?.line === line) {
          errors.push({ line, message: `the bonus of ${setKey} is not modelled yet` });
        }
      }
      return { ...piece, setId: setId ?? 0 };
    });

    const { element, level, ascension, constellation, talents } = member;
    return {
      characterId: profile?.id ?? 0,
      ...(element && { element }),
      level,
      ascension,
      constellation,
      talents,
      weapon: {
        weaponId: weaponData?.id ?? 0,
        level: weapon.level,
        ascension: weapon.ascension,
        refinement: weapon.refinement,
      },
      artifacts,
    };
  };

  const team = await Promise.all(config.members.map(loadMember));
  if (errors.length) {
    errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
    throw new TeamConfigError(errors, file);
  }
  const actions = config.actions.map(({ line, ...action }) => action);
  return { setup: { team, enemy: config.enemy, actions }, data };
}

/** Rewrites the `team[i]` and `actions[i]` places of engine messages to lines */
function toError({ members, actions, enemyLine }: TeamConfig, message: string): ConfigError {
  if (message.startsWith('enemy: ')) {
    return { line: enemyLine, message };
  }
  const named = message.replace(/\bmember (\d+)\b/g, (text, i) => members[+i]?.name ?? text);
  const action = /^actions\[(\d+)\]: /.exec(named);
  if (action) {
    return { line: actions[+action[1]]?.line, message: named.slice(action[0].length) };
  }
  const place = /^team\[(\d+)\](?:\.(weapon)|\.artifacts\[(\d+)\])?: /.exec(named);
  const member = place && members[+place[1]];
  if (!place || !member) {
    return { message: named };
  }
  const [prefix, , weapon, piece] = place;
  const at = weapon ? member.weapon : piece ? member.pieces[+piece] : member;
  return { line: at.line, message: `${member.name}: ${named.slice(prefix.length)}` };
}

function format(file: string, { line, message }: ConfigError): string {
  return line === undefined ? `${file}: ${message}` : `${file}:${line}: ${message}`;
}
