/**
 * Calculation engine types (V1: attack rows with explicit buffs).
 *
 * A rotation is a list of attack rows. Each row says which hit is dealt, how many times, which
 * buffs are active while it happens and which reaction it triggers. Everything random (crits,
 * partial uptimes, reaction rates) is replaced by its expected value.
 * The engine is pure TypeScript: no Angular, no I/O, so it runs in the browser, a Web Worker or Node.
 */

export type Element =
  'physical' | 'pyro' | 'hydro' | 'electro' | 'cryo' | 'anemo' | 'geo' | 'dendro';

export type AttackType = 'normal' | 'charged' | 'plunge' | 'skill' | 'burst' | 'other';

export type AmplifyingReaction = 'vaporize' | 'melt';
export type CatalyzeReaction = 'aggravate' | 'spread';
/** Reactions a single hit can trigger on top of its own damage */
export type HitReaction = AmplifyingReaction | CatalyzeReaction;
export type TransformativeReaction =
  | 'overloaded'
  | 'electro-charged'
  | 'superconduct'
  | 'swirl'
  | 'shatter'
  | 'burning'
  | 'bloom'
  | 'hyperbloom'
  | 'burgeon';
export type LunarReaction = 'lunar-charged' | 'lunar-crystallize' | 'lunar-bloom';
export type StellarReaction = 'stellar-conduct' | 'stellar-swirl';
/** Lunar and Stellar Glimmer reactions share one damage formula */
export type GlimmerReaction = LunarReaction | StellarReaction;
export type AnyReaction = HitReaction | TransformativeReaction | GlimmerReaction;

/** Stats resolved per team member */
export type MemberStat =
  | 'baseHp'
  | 'baseAtk'
  | 'baseDef'
  | 'hpPct'
  | 'hpFlat'
  | 'atkPct'
  | 'atkFlat'
  | 'defPct'
  | 'defFlat'
  | 'hp'
  | 'atk'
  | 'def'
  | 'em'
  | 'er'
  | 'cr'
  | 'cd'
  | 'healing';

/**
 * Stats that only matter when a damage instance is dealt.
 * `defReduction`, `resReduction` and `dmgReduction` are collected on the enemy,
 * the rest on the attacker. Names follow the wiki's Damage page.
 */
export type HitStat =
  /** DMG Bonus: additive bucket of the DMG Bonus Multiplier (1 + bonus - enemy DMG reduction) */
  | 'dmgBonus'
  /** Base DMG Multiplier: every component of the hit is multiplied by (1 + sum) */
  | 'baseMultiplier'
  /** Additive Base DMG Bonus: added to the base of normal hits, amplifying and catalyze hits */
  | 'flatDmg'
  /** Reaction DMG Bonus: adds to the EM bonus of amplifying, catalyze, transformative, Lunar and Stellar */
  | 'reactionBonus'
  /** Reaction Additive Base DMG Bonus: added to the base of reaction damage (not catalyze hits) */
  | 'reactionAdditive'
  /** Reaction Base DMG Bonus (Lunar and Stellar only): (1 + x) factor outside the EM bracket */
  | 'baseDmgBonus'
  /** Elevation Multiplier: final (1 + sum) factor of normal, amplifying, catalyze, Lunar and Stellar */
  | 'elevation'
  /** Transformative Reaction CRIT: fixed, starts at 0, ignores the member's own CRIT */
  | 'reactionCr'
  | 'reactionCd'
  | 'defIgnore'
  | 'defReduction'
  | 'resReduction'
  /** Enemy DMG reduction, subtracted from the DMG Bonus */
  | 'dmgReduction';

export type StatKey = MemberStat | HitStat;

/** Restricts a modifier to some hits. Every given field has to match (any value inside a list) */
export type HitFilter = {
  elements?: Element[];
  attackTypes?: AttackType[];
  reactions?: AnyReaction[];
  tags?: string[];
};

/** A value derived from another stat of the buff's owner: `ratio * stat`, optionally capped */
export type Scaling = {
  stat: MemberStat;
  ratio: number;
  cap?: number | { stat: MemberStat; ratio: number };
};

export type Modifier = {
  stat: StatKey;
  value: number | Scaling;
  filter?: HitFilter;
};

export type BuffTarget = 'self' | 'allies' | 'team' | 'enemy';

/** A named bundle of modifiers: a passive, a constellation, a skill buff, a weapon or set effect */
export type Buff = {
  /** Unique within the team */
  id: string;
  label?: string;
  target: BuffTarget;
  modifiers: Modifier[];
  /** Converts the element of infusible hits (normal attack infusions) */
  infusion?: Element;
};

/** Activates a buff for a row. Modifiers are multiplied by `stacks` */
export type BuffUse = {
  id: string;
  /** Share of the row during which the buff is up (0-1), the row is split into with and without */
  uptime?: number;
  stacks?: number;
};

export type HitComponent = {
  stat: 'atk' | 'hp' | 'def' | 'em';
  /** Talent multiplier, already resolved for the talent level */
  multiplier: number;
};

export type HitDef = {
  attackType: AttackType;
  element: Element;
  /** The element is replaced by the owner's active infusion, if any */
  infusible?: boolean;
  components: HitComponent[];
  /** Flat base source added to the components (for example a set bonus dealing fixed damage) */
  flat?: number;
  tags?: string[];
  /**
   * Damage dealt directly as a Lunar or Stellar Glimmer reaction: uses the Lunar bracket,
   * ignores DEF and the DMG Bonus
   */
  direct?: GlimmerReaction;
  /** Overrides the base reaction coefficient of a direct hit (Stellar-Conduct scales with hits) */
  coefficient?: number;
  /** True DMG ignores DEF, RES and DMG reduction, and cannot trigger catalyze */
  trueDmg?: boolean;
  /** Bow damage dropoff, multiplies the whole damage (1 = no dropoff) */
  dropoff?: number;
  /** Not used by V1, kept for the ICD and aura layer */
  icd?: { tag: string; group: string; gauge: number };
};

/** Everything the engine needs to know about one team member */
export type MemberSetup = {
  name: string;
  level: number;
  /** Always active: base stats, gear, passives */
  permanent: Buff[];
  /** Buffs a row can switch on */
  buffs: Buff[];
  /** Named hits rows refer to */
  hits: Record<string, HitDef>;
};

export type ReactionSpec = {
  reaction: HitReaction;
  /** Share of the hits that trigger the reaction (0-1) */
  rate: number;
};

export type AttackRow = {
  kind?: 'attack';
  label?: string;
  member: number;
  hit: string;
  count?: number;
  buffs?: BuffUse[];
  reaction?: ReactionSpec;
};

/**
 * Transformative reaction damage, credited to the member that triggers it.
 * Swirl and Burning apply an element and can chain into an amplifying or catalyze reaction.
 */
export type TransformativeRow = {
  kind: 'transformative';
  label?: string;
  member: number;
  reaction: TransformativeReaction;
  /** Required for swirl */
  element?: Element;
  count?: number;
  buffs?: BuffUse[];
  chain?: ReactionSpec;
};

export type SwirlStage = 'initial' | 'lv1' | 'lv2';

/**
 * Indirect Lunar-Charged, Lunar-Crystallize or Stellar Swirl damage: every contributing member
 * is calculated on their own, ranked by damage and combined with fixed shares.
 * Stellar Swirl needs a stage (initial Anemo hit, Lv. 1 or Lv. 2 Cryo vortex) and can chain into melt.
 */
export type GlimmerRow = {
  kind: 'glimmer';
  label?: string;
  reaction: 'lunar-charged' | 'lunar-crystallize' | 'stellar-swirl';
  stage?: SwirlStage;
  contributors: number[];
  count?: number;
  buffs?: BuffUse[];
  chain?: ReactionSpec;
};

export type RotationRow = AttackRow | TransformativeRow | GlimmerRow;

export type Rotation = {
  /** Seconds, DPS is total damage divided by this */
  duration: number;
  /** Active during every row */
  buffs?: BuffUse[];
  rows: RotationRow[];
};

export type Enemy = {
  level: number;
  /** Missing elements default to 0.1 */
  resistance: Partial<Record<Element, number>>;
};

export const DEFAULT_ENEMY: Enemy = { level: 100, resistance: {} };
export const DEFAULT_RESISTANCE = 0.1;

/** One way a row can play out: a combination of buff uptimes and reaction trigger */
export type RowVariant = {
  weight: number;
  reaction: AnyReaction | 'none';
  /** Damage of one instance without crit weighting */
  nonCrit: number;
  /** Expected damage of one instance, crit rate applied */
  expected: number;
};

export type RowResult = {
  index: number;
  label: string;
  /** Member that gets the credit, undefined for shared Lunar rows */
  member?: number;
  count: number;
  /** Expected damage of the whole row */
  damage: number;
  /** Damage per member, differs from `member` only for Lunar rows */
  damageByMember: Record<number, number>;
  variants: RowVariant[];
};

export type TeamResult = {
  duration: number;
  totalDamage: number;
  dps: number;
  perMember: { name: string; damage: number; dps: number; share: number }[];
  rows: RowResult[];
};
