/**
 * Reads a `.team` file: a team, the enemy and the action list. This checks the syntax, unrolls the
 * loops and the swaps. Names are turned into ids and game data in `load.ts`.
 */
import { ArtifactType, StatType } from '../../../_models/enum';
import { ARTIFACT_TYPE_BY_SLOT, STAT_BY_GOOD_KEY } from '../../good-mapper';
import { Element, FRAMES_PER_SECOND, Frame, TalentLevels } from '../types';

/** `line` is 1-based, errors about the whole file have none */
export type ConfigError = { line?: number; message: string };

export type ConfigPiece = {
  line: number;
  slot: ArtifactType;
  setKey: string;
  rarity: number;
  level: number;
  mainStat: StatType;
  /** Percent stats are in percent, 10.5 is 10.5% */
  substats: { stat: StatType; value: number }[];
};

export type ConfigWeapon = {
  line: number;
  key: string;
  level: number;
  ascension: number;
  refinement: number;
};

export type ConfigMember = {
  line: number;
  name: string;
  element?: Element;
  level: number;
  ascension: number;
  constellation: number;
  talents: TalentLevels;
  weapon: ConfigWeapon;
  pieces: ConfigPiece[];
};

/** `member` is an index into the members, `line` is where the action was written */
export type ConfigAction = { line: number } & (
  | { type: 'wait'; frames: Frame }
  | { type: 'swap' | 'dash'; member: number }
  | { type: 'ability'; member: number; ability: string; headshot?: boolean }
);

export type TeamConfig = {
  enemy: { level: number; resistance: Partial<Record<Element, number>> };
  /** Where the enemy level was written, for the errors the engine finds in it */
  enemyLine: number;
  members: ConfigMember[];
  actions: ConfigAction[];
};

export type ParseResult = { config?: TeamConfig; errors: ConfigError[] };

/** Limits against runaway loops */
const MAX_ACTIONS = 10_000;
const MAX_STEPS = 100_000;

const ELEMENTS: readonly string[] = [
  'physical',
  'pyro',
  'hydro',
  'electro',
  'cryo',
  'anemo',
  'geo',
  'dendro',
] satisfies Element[];

const SECTIONS = ['settings', 'team', 'actions'] as const;
type Section = (typeof SECTIONS)[number];

/** Names become file names, so only letters and digits */
const NAME = /^[A-Za-z0-9]+$/;

type Block = { kind: 'repeat' | 'every' | 'on'; count: number; line: number; body: Node[] };
type Node = Block | ConfigAction;

type MemberDraft = Partial<Omit<ConfigMember, 'line' | 'name' | 'pieces'>> &
  Pick<ConfigMember, 'line' | 'name' | 'pieces'> & { lines: Set<string> };

export function parseTeam(text: string): ParseResult {
  return new Parser().parse(text);
}

class Parser {
  private readonly errors: ConfigError[] = [];
  private line = 0;
  private section?: Section;
  private readonly seen = new Set<Section>();
  private enemyLevel?: number;
  private enemyLine = 0;
  private readonly resistance: Partial<Record<Element, number>> = {};
  private readonly members: MemberDraft[] = [];
  private readonly nodes: Node[] = [];
  private readonly open: Block[] = [];

  parse(text: string): ParseResult {
    text.split(/\r?\n/).forEach((raw, index) => {
      this.line = index + 1;
      const words = raw.replace(/#.*/, '').match(/\||[^\s|]+/g);
      if (words) {
        this.read(words);
      }
    });

    for (const block of this.open) {
      this.errors.push({ line: block.line, message: `'${block.kind}' without 'end'` });
    }
    const members = this.members.flatMap((draft) => this.finish(draft));
    if (!this.seen.has('settings')) {
      this.errors.push({ message: `missing the 'settings' block` });
    } else if (this.enemyLevel === undefined) {
      this.errors.push({ message: `missing 'enemy level'` });
    }
    if (!this.members.length) {
      this.errors.push({ message: 'the team has no members' });
    }
    const actions = this.unroll();
    if (!actions.length) {
      this.errors.push({ message: 'there are no actions' });
    }
    this.checkField(actions);

    if (this.errors.length) {
      return { errors: unique(this.errors) };
    }
    return {
      config: {
        enemy: { level: this.enemyLevel!, resistance: this.resistance },
        enemyLine: this.enemyLine,
        members,
        actions,
      },
      errors: [],
    };
  }

  private fail(message: string, line = this.line): undefined {
    this.errors.push({ line, message });
    return undefined;
  }

  private read(words: string[]): void {
    const [keyword, ...args] = words;
    const section = SECTIONS.find((s) => s === keyword);
    if (section) {
      if (args.length) {
        this.fail(`'${section}' takes nothing after it`);
      }
      if (this.seen.has(section)) {
        this.fail(`there is already a '${section}' block`);
      }
      this.seen.add(section);
      this.section = section;
      return;
    }
    switch (this.section) {
      case 'settings':
        return this.setting(keyword, args);
      case 'team':
        return this.teamLine(keyword, args);
      case 'actions':
        return this.actionLine(keyword, args);
      default:
        this.fail(`expected 'settings', 'team' or 'actions', not '${keyword}'`);
    }
  }

  private setting(keyword: string, args: string[]): void {
    if (keyword === 'enemy') {
      if (args.length !== 2 || args[0] !== 'level') {
        return this.fail('expected: enemy level <n>');
      }
      if (this.enemyLevel !== undefined) {
        return this.fail(`the enemy level is already set`);
      }
      this.enemyLevel = this.whole(args[1], 'the enemy level');
      this.enemyLine = this.line;
    } else if (keyword === 'resistance') {
      if (args.length !== 2) {
        return this.fail('expected: resistance <element> <percent>');
      }
      const element = this.element(args[0]);
      const value = this.decimal(args[1], 'a resistance');
      if (!element || value === undefined) {
        return;
      }
      if (element in this.resistance) {
        return this.fail(`the ${element} resistance is already set`);
      }
      this.resistance[element] = value / 100;
    } else {
      this.fail(`unknown keyword '${keyword}' in settings`);
    }
  }

  private teamLine(keyword: string, args: string[]): void {
    if (keyword === 'member') {
      const [name] = args;
      if (args.length !== 1 || !NAME.test(name)) {
        return this.fail('expected: member <Name>');
      }
      if (this.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
        this.fail(`${name} is already in the team`);
      }
      this.members.push({ line: this.line, name, pieces: [], lines: new Set() });
      return;
    }
    const member = this.members[this.members.length - 1];
    if (!member) {
      return this.fail(`'${keyword}' needs a 'member' line before it`);
    }
    if (keyword !== 'piece' && member.lines.has(keyword)) {
      return this.fail(`the member already has a '${keyword}' line`);
    }
    member.lines.add(keyword);
    switch (keyword) {
      case 'element':
        if (args.length !== 1) {
          return this.fail('expected: element <element>');
        }
        member.element = this.element(args[0]);
        break;
      case 'level': {
        const values = this.pairs([keyword, ...args], ['level', 'ascension', 'constellation']);
        if (values) {
          [member.level, member.ascension, member.constellation] = values;
        }
        break;
      }
      case 'talents': {
        if (args.length !== 3) {
          return this.fail('expected: talents <normal> <skill> <burst>');
        }
        const [normal, skill, burst] = args.map((arg) => this.whole(arg, 'a talent level'));
        if (normal !== undefined && skill !== undefined && burst !== undefined) {
          member.talents = { normal, skill, burst };
        }
        break;
      }
      case 'weapon': {
        const [key, ...rest] = args;
        if (!key || !NAME.test(key)) {
          return this.fail('expected: weapon <Key> level <n> ascension <n> refinement <n>');
        }
        const keys = ['level', 'ascension', 'refinement'];
        const values = this.pairs(rest, keys, `weapon ${key} `);
        if (values) {
          const [level, ascension, refinement] = values;
          member.weapon = { line: this.line, key, level, ascension, refinement };
        }
        break;
      }
      case 'piece':
        this.piece(member, args);
        break;
      default:
        this.fail(`unknown keyword '${keyword}' in a member`);
    }
  }

  private piece(member: MemberDraft, args: string[]): void {
    const [slotName, setKey, rarityText, levelText, mainKey, bar, ...subs] = args;
    if (args.length < 5 || (bar !== undefined && bar !== '|') || !NAME.test(setKey)) {
      this.fail('expected: piece <slot> <Set> <rarity> <level> <mainStat> | <stat>=<value> ...');
      return;
    }
    const slot = ARTIFACT_TYPE_BY_SLOT.get(slotName);
    if (!slot) {
      this.fail(`unknown slot '${slotName}'`);
    }
    const rarity = this.whole(rarityText, 'the rarity');
    const level = this.whole(levelText, 'the artifact level');
    const mainStat = this.stat(mainKey);
    const substats = subs.map((sub) => {
      const [key, value, ...extra] = sub.split('=');
      if (value === undefined || extra.length) {
        return this.fail(`expected <stat>=<value>, not '${sub}'`);
      }
      const stat = this.stat(key);
      const amount = this.decimal(value, 'a substat value');
      return stat && amount !== undefined ? { stat, value: amount } : undefined;
    });
    if (!slot || rarity === undefined || level === undefined || !mainStat) {
      return;
    }
    if (member.pieces.some((piece) => piece.slot === slot)) {
      this.fail(`the ${slotName} slot is already filled`);
    }
    member.pieces.push({
      line: this.line,
      slot,
      setKey,
      rarity,
      level,
      mainStat,
      substats: substats.filter((s) => s !== undefined),
    });
  }

  private actionLine(keyword: string, args: string[]): void {
    if (keyword === 'member') {
      return this.fail(`'member' cannot come after 'actions'`);
    }
    if (keyword === 'end') {
      if (args.length || !this.open.pop()) {
        this.fail(args.length ? `'end' takes nothing after it` : `'end' without a block`);
      }
      return;
    }
    if (keyword === 'repeat' || keyword === 'every' || keyword === 'on') {
      const count =
        args.length === 1 ? this.positive(args[0], `the '${keyword}' count`) : undefined;
      if (args.length !== 1) {
        this.fail(`expected: ${keyword} <n>`);
      }
      if (keyword !== 'repeat' && !this.open.some((block) => block.kind === 'repeat')) {
        this.fail(`'${keyword}' is only valid inside a 'repeat'`);
      }
      // the block is opened even when the count is wrong, so its 'end' still matches
      const block: Block = { kind: keyword, count: count ?? 1, line: this.line, body: [] };
      this.push(block);
      this.open.push(block);
      return;
    }
    if (keyword === 'wait') {
      if (args.length !== 1) {
        return this.fail('expected: wait <n>s or wait <n>f');
      }
      const frames = this.duration(args[0]);
      if (frames !== undefined) {
        this.push({ line: this.line, type: 'wait', frames });
      }
      return;
    }
    if (keyword === 'swap') {
      const member = args.length === 1 ? this.memberIndex(args[0]) : undefined;
      if (args.length !== 1) {
        return this.fail('expected: swap <Name>');
      }
      if (member !== undefined) {
        this.push({ line: this.line, type: 'swap', member });
      }
      return;
    }

    const member = this.memberIndex(keyword);
    const [ability, flag, ...extra] = args;
    if (member === undefined) {
      return;
    }
    if (!ability || extra.length || (flag !== undefined && flag !== 'headshot')) {
      return this.fail(`expected: ${keyword} <ability> [headshot]`);
    }
    if (ability === 'dash') {
      if (flag) {
        return this.fail('a dash cannot be a headshot');
      }
      this.push({ line: this.line, type: 'dash', member });
    } else {
      const headshot = flag ? { headshot: true } : {};
      this.push({ line: this.line, type: 'ability', member, ability, ...headshot });
    }
  }

  private push(node: Node): void {
    (this.open[this.open.length - 1]?.body ?? this.nodes).push(node);
  }

  /** Loops are expanded here, the engine only sees a flat list */
  private unroll(): ConfigAction[] {
    const actions: ConfigAction[] = [];
    let steps = 0;
    const expand = (nodes: Node[], repeat: number): boolean =>
      nodes.every((node) => {
        if (++steps > MAX_STEPS || actions.length >= MAX_ACTIONS) {
          return false;
        }
        if (!('kind' in node)) {
          actions.push(node);
          return true;
        }
        if (node.kind === 'repeat') {
          for (let i = 1; i <= node.count; i++) {
            if (++steps > MAX_STEPS || !expand(node.body, i)) {
              return false;
            }
          }
          return true;
        }
        const runs = node.kind === 'every' ? repeat % node.count === 0 : repeat === node.count;
        return !runs || expand(node.body, repeat);
      });
    if (!expand(this.nodes, 0)) {
      this.errors.push({ message: `the action list is longer than ${MAX_ACTIONS} actions` });
    }
    return actions;
  }

  /** Only the member on the field can act, the others need a swap first */
  private checkField(actions: ConfigAction[]): void {
    let active = 0;
    for (const action of actions) {
      if (action.type === 'swap') {
        active = action.member;
      } else if (action.type !== 'wait' && action.member !== active) {
        const name = this.members[action.member].name;
        this.fail(`${name} is not on the field, swap first`, action.line);
      }
    }
  }

  /** Empty when a line is missing or wrong, which is already reported */
  private finish({ lines, ...draft }: MemberDraft): ConfigMember[] {
    const missing = ['level', 'talents', 'weapon'].filter((keyword) => !lines.has(keyword));
    if (missing.length) {
      this.fail(`${draft.name} has no ${missing.join(', ')} line`, draft.line);
    }
    const { level, ascension, constellation, talents, weapon } = draft;
    if (level === undefined || !talents || !weapon) {
      return [];
    }
    return [
      {
        ...draft,
        level,
        ascension: ascension!,
        constellation: constellation!,
        talents,
        weapon,
      },
    ];
  }

  private memberIndex(name: string): number | undefined {
    const index = this.members.findIndex((m) => m.name.toLowerCase() === name.toLowerCase());
    return index < 0 ? this.fail(`'${name}' is not a keyword or a team member`) : index;
  }

  /** `level 90 ascension 6 ...`, in this order */
  private pairs(words: string[], keys: string[], prefix = ''): number[] | undefined {
    if (words.length !== keys.length * 2 || keys.some((key, i) => words[i * 2] !== key)) {
      const format = keys.map((key) => `${key} <n>`).join(' ');
      return this.fail(`expected: ${prefix}${format}`);
    }
    const values = keys.map((key, i) => this.whole(words[i * 2 + 1], `the ${key}`));
    return values.every((v) => v !== undefined) ? values : undefined;
  }

  private whole(text: string, what: string): number | undefined {
    return /^\d+$/.test(text)
      ? Number(text)
      : this.fail(`${what} must be a whole number, not '${text}'`);
  }

  private positive(text: string, what: string): number | undefined {
    return /^[1-9]\d*$/.test(text)
      ? Number(text)
      : this.fail(`${what} must be a positive whole number, not '${text}'`);
  }

  private decimal(text: string, what: string): number | undefined {
    return /^-?(\d+(\.\d+)?|\.\d+)$/.test(text)
      ? Number(text)
      : this.fail(`${what} must be a number, not '${text}'`);
  }

  /** A duration needs a unit, so frames and seconds are not mixed up */
  private duration(text: string): Frame | undefined {
    const match = /^(\d+(?:\.\d+)?|\.\d+)([sf])$/.exec(text);
    if (!match) {
      const hint = /^[\d.]+$/.test(text) ? `: write ${text}s or ${text}f` : '';
      return this.fail(`'${text}' is not a duration with a unit${hint}`);
    }
    const [, amount, unit] = match;
    if (unit === 'f' && amount.includes('.')) {
      return this.fail(`frames must be whole, not '${text}'`);
    }
    const frames = Math.round(Number(amount) * (unit === 's' ? FRAMES_PER_SECOND : 1));
    return frames > 0 ? frames : this.fail(`'${text}' is not at least one frame`);
  }

  private element(text: string): Element | undefined {
    return ELEMENTS.includes(text) ? (text as Element) : this.fail(`unknown element '${text}'`);
  }

  private stat(key: string): StatType | undefined {
    return STAT_BY_GOOD_KEY.get(key) ?? this.fail(`unknown stat '${key}'`);
  }
}

function unique(errors: ConfigError[]): ConfigError[] {
  const byText = new Map(errors.map((e) => [`${e.line}:${e.message}`, e]));
  return [...byText.values()].sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
}
