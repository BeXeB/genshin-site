/**
 * Team damage calculator types. Setup is what the user enters, definitions never change, state
 * changes while the actions run and the result is what comes out. Time is in frames.
 */
import { ArtifactProgressEntry } from '../../_models/calculator';

export type Frame = number;
export const FRAMES_PER_SECOND = 60;

export type Element =
  'physical' | 'pyro' | 'hydro' | 'electro' | 'cryo' | 'anemo' | 'geo' | 'dendro';

export type AttackType = 'normal' | 'charged' | 'plunge' | 'skill' | 'burst' | 'other';

export type AmplifyingReaction = 'vaporize' | 'melt';
export type CatalyzeReaction = 'aggravate' | 'spread';
/** Reactions a hit can trigger on top of its own damage */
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
export type Reaction = HitReaction | TransformativeReaction | GlimmerReaction;
/** Reactions that deal damage on their own, without a character hit */
export type StandaloneReaction =
  TransformativeReaction | 'lunar-charged' | 'lunar-crystallize' | 'stellar-swirl';
export type SwirlStage = 'initial' | 'lv1' | 'lv2';

export type ScalingStat = 'hp' | 'atk' | 'def' | 'em';

/** Stats that belong to a team member at any time */
export type MemberStat =
  | ScalingStat
  | 'baseHp'
  | 'baseAtk'
  | 'baseDef'
  | 'hpPct'
  | 'hpFlat'
  | 'atkPct'
  | 'atkFlat'
  | 'defPct'
  | 'defFlat'
  | 'er'
  | 'cr'
  | 'cd'
  | 'healing';

/**
 * Stats that only matter when damage is dealt. `defReduction`, `resReduction` and `dmgReduction`
 * belong to the enemy, the rest to the attacker. Names follow the wiki's Damage page.
 */
export type HitStat =
  /** Additive bucket of the DMG Bonus multiplier */
  | 'dmgBonus'
  /** Every scaling part of the hit is multiplied by (1 + sum) */
  | 'baseMultiplier'
  /** Added to the base of normal, amplifying and catalyze hits */
  | 'flatDmg'
  /** Added to the EM bonus of reactions */
  | 'reactionBonus'
  /** Added to the base of reaction damage */
  | 'reactionAdditive'
  /** Lunar and Stellar only: (1 + sum) factor outside the EM bracket */
  | 'baseDmgBonus'
  /** Final (1 + sum) factor of direct, amplifying, catalyze, Lunar and Stellar damage */
  | 'elevation'
  /** Transformative reactions only crit through these */
  | 'reactionCr'
  | 'reactionCd'
  | 'defIgnore'
  | 'defReduction'
  | 'resReduction'
  | 'dmgReduction';

export type Stat = MemberStat | HitStat;

// Setup

export type Setup = {
  /** 1-4 members, actions refer to them by index. The first one starts on the field */
  team: MemberSetup[];
  enemy: Enemy;
  /** Sorted by frame */
  actions: Action[];
  /** Damage after this frame is not counted, DPS is the total divided by it */
  duration: Frame;
};

export type Enemy = {
  level: number;
  /** Missing elements have 10% */
  resistance: Partial<Record<Element, number>>;
};

export type TalentLevels = { normal: number; skill: number; burst: number };

export type MemberSetup = {
  characterId: number;
  /** Travelers only */
  element?: Element;
  level: number;
  ascension: number;
  constellation: number;
  /** Without the bonuses from constellations */
  talents: TalentLevels;
  weapon: { weaponId: number; level: number; ascension: number; refinement: number };
  /** At most one per slot */
  artifacts: ArtifactSetup[];
};

/**
 * Same fields as the inventory, so imported artifacts plug in. Percent substats are in percent
 * (10.5 is 10.5%), as the inventory stores them.
 */
export type ArtifactSetup = Pick<
  ArtifactProgressEntry,
  'setId' | 'slot' | 'rarity' | 'level' | 'mainStat' | 'substats'
>;

// Action space

export type SwapAction = { frame: Frame; type: 'swap'; member: number };

export type AbilityAction = {
  frame: Frame;
  type: 'ability';
  member: number;
  ability: string;
  /** One per hit, in hit order */
  reactions?: (HitReaction | null)[];
};

export type ReactionAction = {
  frame: Frame;
  type: 'reaction';
  reaction: StandaloneReaction;
  /** Lunar and Stellar reactions rank several members, the others have one */
  contributors: number[];
  /** The element a swirl spreads */
  element?: Element;
  /** Stellar Swirl only */
  stage?: SwirlStage;
  /** Swirl and burning can chain into these, Stellar Swirl into melt */
  chain?: HitReaction;
};

export type Action = SwapAction | AbilityAction | ReactionAction;

// Definitions

export type CharacterDef = {
  abilities: AbilityDef[];
  effects: EffectDef[];
  /** Effects that are on from the start */
  permanent?: string[];
};

export type AbilityDef = {
  id: string;
  /** Effect that must be active on the caster. An ability id can have a version with and without */
  requires?: string;
  hits: HitDef[];
  effects: { offset: Frame; effectId: string }[];
};

export type HitDef = {
  /** Frames after the cast */
  offset: Frame;
  attackType: AttackType;
  element: Element;
  scaling: { stat: ScalingStat; multiplier: number }[];
  /** Damage dealt directly as a Lunar or Stellar reaction: ignores DEF and the DMG Bonus */
  direct?: GlimmerReaction;
  /** Lost if the member is swapped out before it lands */
  onFieldOnly?: boolean;
};

export type EffectTarget = 'self' | 'team' | 'others' | 'onField' | 'enemy';

export type EffectDef = {
  /** The same id is the same effect, so it refreshes instead of doubling */
  id: string;
  appliesTo: EffectTarget;
  /** Permanent without it */
  duration?: Frame;
  /** Each application adds a stack up to this, 1 by default */
  maxStacks?: number;
  /** Number of hits it boosts before it ends */
  charges?: number;
  modifiers: Modifier[];
};

export type Modifier = {
  stat: Stat;
  /** A number, or a share of one of the source member's stats */
  value: number | { fromStat: Stat; ratio: number; cap?: number };
  /** The value is fixed when the effect is applied */
  snapshot?: boolean;
  /** Restricts the modifier to some hits, every given field has to match */
  only?: { elements?: Element[]; attackTypes?: AttackType[]; reactions?: Reaction[] };
};

// State

export type GameState = {
  frame: Frame;
  activeMember: number;
  effects: ActiveEffect[];
  /** Hits and effects still to happen */
  pending: PendingEvent[];
};

export type ActiveEffect = {
  effectId: string;
  /** Member whose definition and stats the effect comes from */
  source: number;
  start: Frame;
  /** First frame it is no longer active, Infinity when permanent */
  end: Frame;
  stacks: number;
  chargesLeft?: number;
  /** Values of the snapshot modifiers, by modifier index */
  snapshot?: (number | undefined)[];
};

export type PendingHit = {
  frame: Frame;
  member: number;
  hit: HitDef;
  label: string;
  reaction?: HitReaction;
};

export type PendingEffect = { frame: Frame; member: number; effectId: string };

export type PendingEvent = PendingHit | PendingEffect;

// Output

export type DamageEvent = {
  frame: Frame;
  label: string;
  /** Several members share some reactions */
  damage: { member: number; expected: number }[];
  /** Ids of the effects active at the time, for uptime tracking */
  activeEffects: string[];
};

export type SimulationResult = {
  events: DamageEvent[];
  totalDamage: number;
  dps: number;
  perMember: { characterId: number; damage: number; dps: number; share: number }[];
  warnings: string[];
};
