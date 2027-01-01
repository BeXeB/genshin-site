/**
 * Team damage calculator types. Setup is what the user enters, definitions never change, state
 * changes while the actions run and the result is what comes out. Time is in frames.
 */
import { ArtifactProgressEntry } from '../../_models/calculator';
import { Character } from '../../_models/character';
import { Weapon } from '../../_models/weapons';
import type { Aura } from './combat/aura';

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
/** Lunar and Stellar reactions share one damage formula. Only the Stellar ones are Glimmer */
export type LunarStellarReaction = LunarReaction | StellarReaction;
/** Reactions listed only because passives can react to them */
export type NonDamagingReaction = 'crystallize' | 'frozen' | 'quicken';
export type Reaction =
  HitReaction | TransformativeReaction | LunarStellarReaction | NonDamagingReaction;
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
  | 'atkSpd'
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
  /** Chance of one extra hit per hit of a Moondrift Harmony */
  | 'extraHitChance'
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

// Game data, as the extractor exports it

/** One entry of `assets/json/attacks/<character>.json`: how an attack applies its element */
export type AttackData = {
  element: Element;
  /** Elemental gauge units, 0 applies nothing */
  gauge: number;
  /** Empty when the attack has no internal cooldown */
  icdTag: string;
  icdGroup: string;
  /** Blunt hits shatter frozen enemies */
  blunt: boolean;
};

export type ParticleElement = Exclude<Element, 'physical'> | 'neutral';

export type CharacterAttackData = {
  /** By the animation event, modifier or ability name in the game files */
  attacks: Record<string, AttackData>;
  /** How many particles the game can drop, chances and cooldowns are in the kits */
  particles: { key: string; element: ParticleElement; count: number }[];
};

/** One entry of `assets/json/icd-groups.json` */
export type IcdGroup = {
  /** Seconds until the hit count starts over */
  reset: number;
  /** Share of the gauge the n-th hit applies, the last entry counts for the rest */
  element: number[];
  /** Same, for the damage of reactions */
  damage: number[];
};

// Setup

export type Setup = {
  /** 1-4 members, actions refer to them by index. The first one starts on the field */
  team: MemberSetup[];
  enemy: Enemy;
  /** Run in order. Each one starts once the previous cast's cancel frames and cooldowns have passed */
  actions: Action[];
  /**
   * Damage after this frame is not counted, DPS is the total divided by it. Without it the window
   * ends at the last hit of the last cast, or at the end of a trailing wait. Later hits, like
   * summon ticks, are not counted
   */
  duration?: Frame;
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
  /** Energy at the start of the rotation, a full burst without it */
  energy?: number;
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

export type SwapAction = { type: 'swap'; member: number };

export type AbilityAction = {
  type: 'ability';
  member: number;
  ability: string;
  /** The hits land on the enemy's weakspot. Only matters for hits with headshot-only hitlag */
  headshot?: boolean;
};

/** The member on the field dashes. It is not an ability, so it has its own cooldown */
export type DashAction = { type: 'dash'; member: number };

/** Passes time without doing anything, for example to let a cooldown or an effect run out */
export type WaitAction = { type: 'wait'; frames: Frame };

/** Reactions come from the auras, so they are not listed */
export type Action = SwapAction | AbilityAction | DashAction | WaitAction;

// Reaction damage

/** One instance of damage that a reaction deals on its own */
export type ReactionHit = {
  reaction: StandaloneReaction;
  /** Lunar and Stellar reactions rank several members, the others have one */
  contributors: number[];
  /** The member whose hit it counts as, the first contributor without it */
  owner?: number;
  /** The element a swirl spreads */
  element?: Element;
  /** Stellar Swirl only */
  stage?: SwirlStage;
  /** Burning can trigger these with its own Pyro, Stellar Swirl melt with its Cryo */
  chain?: HitReaction;
};

/** How reaction damage hits: its ICD and the element it applies itself */
export type ReactionDamageOptions = {
  icd?: { tag: string; group: string };
  apply?: { element: Element; gauge: number };
  /** Runs when the damage lands and is not wiped out by the ICD */
  onLand?: () => void;
};

// Definitions

/** What a character's passives and constellations, a weapon or an artifact set bring */
export type PassiveDef = {
  effects: EffectDef[];
  /** Effects that are on from the start */
  permanent?: string[];
  listeners?: Listener[];
};

export type CharacterDef = PassiveDef & {
  abilities: AbilityDef[];
  /** Lunar and Stellar reactions this character turns the normal ones into */
  enables?: (LunarReaction | StellarReaction)[];
  /** For the energy from particles, another element without it */
  element?: Element;
};

// Kits: the hand-written code that turns a build into definitions

export type Party = {
  elements: Element[];
  /** Number of Moonsign members */
  moonsign: number;
  /** Number of Hexerei members */
  hexerei: number;
};

export type KitInput = {
  party: Party;
};

export type CharacterKitInput = KitInput & {
  data: Character;
  attacks: CharacterAttackData;
  element: Element;
  /** With the bonuses from constellations */
  talents: TalentLevels;
  constellation: number;
  ascension: number;
};

export type CharacterKit = (input: CharacterKitInput) => CharacterDef;
export type WeaponKit = (input: KitInput & { data: Weapon; refinement: number }) => PassiveDef;
export type SetKit = (input: KitInput & { pieces: number }) => PassiveDef;

export type KitRegistry = {
  /** By character id. `constellations` is the highest one the kit models, 6 by default */
  characters: Record<
    number,
    { kit: CharacterKit; moonsign?: boolean; hexerei?: boolean; constellations?: number }
  >;
  /** By weapon id */
  weapons: Record<number, WeaponKit>;
  /** By artifact set id */
  sets: Record<number, SetKit>;
};

// Events

export type GameEvent =
  /** Before the damage is calculated, so effects applied now count for this hit */
  | { type: 'hit'; member: number; hit: HitDef; reaction?: HitReaction }
  /**
   * After the damage is calculated, so effects applied now miss this hit. `critRate` is the
   * chance the hit was a CRIT, 0 when it dealt no damage
   */
  | { type: 'damage'; member: number; hit: HitDef; reaction?: HitReaction; critRate: number }
  | { type: 'reaction'; reaction: Reaction; contributors: number[]; element?: Element }
  /** Three Lunar-Crystallize hits are on their way */
  | { type: 'harmony'; contributors: number[] }
  /** Before reaction damage is calculated */
  | { type: 'reactionDamage'; reaction: StandaloneReaction; contributors: number[] }
  /** After reaction damage is calculated. It is one hit of its owner, `member` */
  | { type: 'reactionDamaged'; member: number; reaction: StandaloneReaction; critRate: number }
  | { type: 'ability'; member: number; ability: string; kind?: AbilityKind }
  | { type: 'swap'; from: number; to: number }
  /** A hit of `member` used a charge of an effect that `source` provides */
  | { type: 'chargeUsed'; effectId: string; source: number; member: number }
  /** An effect ran out, used its last charge or was removed. A refresh does not end it */
  | { type: 'effectEnd'; effectId: string; source: number };

export type ListenerContext = {
  /** Member whose passive, weapon or set is listening */
  owner: number;
  state: Readonly<GameState>;
  /**
   * Applies one of the effects defined next to the listener. With `stacks` the effect gets
   * exactly that many, fractions included
   */
  apply(effectId: string, stacks?: number): void;
  /** Ends an effect of the owner, along with its hits that have not landed */
  remove(effectId: string): void;
  /** Makes an active effect of the owner last longer */
  extend(effectId: string, duration: Frame): void;
  isActive(effectId: string): boolean;
  /** Whether Moondrifts from Lunar-Crystallize are on the field */
  moondrifts(): boolean;
  /** Whether a shield from Crystallize or a kit is up */
  shielded(): boolean;
  /** Puts up a shield of the team for `duration` frames, from now */
  shield(duration: Frame): void;
  queueHit(hit: HitDef, delay: Frame, label: string): void;
  /** A Moondrift Harmony the kit causes by itself */
  harmony(contributors: number[]): void;
  /** Particles that reach the team after `delay` frames (100 by default) */
  particles(count: number, element: ParticleElement, delay?: Frame): void;
  /** Flat energy for the owner or `member`, which Energy Recharge does not change */
  energy(amount: number, member?: number): void;
  /** Runs `run` after `delay` frames */
  later(delay: Frame, run: (context: ListenerContext) => void): void;
  /** Adds `amount` (1 by default) to a counter of the owner and returns the new total */
  count(key: string, amount?: number): number;
  resetCount(key: string): void;
  /** True when the cooldown of the owner is ready, which also starts it */
  offCooldown(key: string, duration: Frame): boolean;
  /**
   * A cooldown that only starts when a `chance` of it succeeds. Returns the probability that it
   * triggers now, so multiply what it grants by that
   */
  chanceCooldown(key: string, duration: Frame, chance: number): number;
  warn(message: string): void;
};

/**
 * Code that runs when something happens. Nothing is random: chance and crit conditions count as
 * met whenever the cooldown is ready, unless the listener weighs them with `chanceCooldown`.
 */
export type Listener = {
  [Type in GameEvent['type']]: {
    on: Type;
    run(event: Extract<GameEvent, { type: Type }>, context: ListenerContext): void;
  };
}[GameEvent['type']];

/** What an ability is in the game, whatever its id is */
export type AbilityKind = 'normal' | 'skill' | 'burst';

export type AbilityDef = {
  id: string;
  /** Set on normal attacks, the skill and the burst, so listeners need not match ids. Attack speed shortens normal attacks */
  kind?: AbilityKind;
  /** Effect that must be active on the caster. An ability id can have a version with and without */
  requires?: string;
  hits: HitDef[];
  effects: { offset: Frame; effectId: string }[];
  /** Frames until a follow-up can start, by the next ability id or `swap`. `default` covers the rest */
  frames: { default: Frame; [next: string]: Frame };
  /** Replaces some of `frames` while `effectId` is not active on the caster when the follow-up comes */
  framesWithout?: { effectId: string; frames: { [next: string]: Frame } };
  /** Energy the ability uses, the highest cost is also the most a member can hold */
  energyCost?: number;
  /** Frames the skill stays on cooldown after a cast. Casts wait for it, and versions of a kind share it */
  cooldown?: Frame;
  /** A counter of the caster that must reach `amount` first. Casts wait for it, like a cooldown */
  needs?: { counter: string; amount: number };
};

export type HitDef = {
  /** The hitmark: frames after the cast, or after the effect is applied */
  offset: Frame;
  attackType: AttackType;
  element: Element;
  scaling: { stat: ScalingStat; multiplier: number }[];
  /** Damage dealt directly as a Lunar or Stellar reaction: ignores DEF and the DMG Bonus */
  direct?: LunarStellarReaction;
  /** Lost if the member is swapped out before it lands */
  onFieldOnly?: boolean;
  /** Names a particular hit, so modifiers and listeners can pick it out */
  tag?: string;
  /** Elemental gauge units, none applies nothing */
  gauge?: number;
  icd?: { tag: string; group: string };
  blunt?: boolean;
  /**
   * Halts the enemy and, unless the hit belongs to an effect, the attacker. `time` (in seconds)
   * and `scale` are the game's hitHaltTime and hitHaltTimeScale. With `headshotOnly`, only a
   * headshot halts the enemy, the attacker still halts
   */
  hitlag?: { time: number; scale: number; defenseHalt?: boolean; headshotOnly?: boolean };
};

export type EffectTarget = 'self' | 'team' | 'others' | 'onField' | 'offField' | 'enemy';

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
  /** Only counts while an effect of one of these ids is on the field, from any source */
  while?: string | string[];
  /**
   * Its duration stops while the one holding it is halted by hitlag: the enemy for a debuff,
   * otherwise the source member
   */
  hitlag?: boolean;
  modifiers: Modifier[];
  /**
   * Hits that belong to the effect, such as a summon's. Applying it again replaces the ones that
   * have not landed
   */
  hits?: HitDef[];
};

export type Modifier = {
  stat: Stat;
  /** A number, or a share of one of the source member's stats */
  value: number | { fromStat: Stat; ratio: number; cap?: number };
  /** The value is fixed when the effect is applied */
  snapshot?: boolean;
  /** Restricts the modifier to some hits, every given field has to match */
  only?: {
    elements?: Element[];
    attackTypes?: AttackType[];
    reactions?: Reaction[];
    tags?: string[];
  };
};

// State

export type GameState = {
  frame: Frame;
  activeMember: number;
  effects: ActiveEffect[];
  /** Hits and effects still to happen */
  pending: PendingEvent[];
  /** By member */
  members: MemberState[];
  /** The elements on the enemy */
  aura: Aura;
  /** Last frame the enemy is halted by hitlag, its aura does not decay until then */
  enemyFrozenUntil: Frame;
};

/** What the listeners of a member remember, by a key they choose */
export type MemberState = {
  counters: Record<string, number>;
  /** Frame each cooldown is ready again */
  cooldowns: Record<string, Frame>;
  /** By key, the probability of each started cooldown still running */
  chanceCooldowns: Record<string, { until: Frame; mass: number }[]>;
  energy: number;
  /** All energy received, including what did not fit */
  received: number;
  /** Frame the member can act again after hitlag */
  frozenUntil: Frame;
  /** The dash cooldown. It only counts down while the member is on the field, like gcsim's */
  dash: { left: Frame; lockout: boolean };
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
  /** For a team or others effect with hitlag, the member this copy is on. Each holder has its own copy */
  holder?: number;
  /** Values of the snapshot modifiers, by modifier index */
  snapshot?: (number | undefined)[];
};

export type PendingHit = {
  frame: Frame;
  member: number;
  hit: HitDef;
  label: string;
  /** Set for the hits of an effect */
  effectId?: string;
  /** Queued by the member's own cast, so their hitlag delays it */
  ownClock?: boolean;
  /** The cast's `headshot` flag */
  headshot?: boolean;
};

export type PendingEffect = { frame: Frame; member: number; effectId: string; ownClock?: boolean };

export type PendingReaction = {
  frame: Frame;
  reaction: ReactionHit;
  options: ReactionDamageOptions;
};

export type PendingCallback = {
  frame: Frame;
  member: number;
  run: (context: ListenerContext) => void;
  /** Runs on the enemy's clock, so an enemy halt delays it */
  enemyClock?: boolean;
};

export type PendingEvent = PendingHit | PendingEffect | PendingReaction | PendingCallback;

// Output

export type DamageEvent = {
  frame: Frame;
  label: string;
  /** The amplifying or catalyze reaction of the hit */
  reaction?: HitReaction;
  /**
   * Several members share some reactions. `nonCrit` and `crit` are the two numbers the game can
   * show, `expected` averages them by CRIT Rate
   */
  damage: { member: number; nonCrit: number; crit: number; expected: number }[];
  /** Ids of the effects active at the time, for uptime tracking */
  activeEffects: string[];
};

export type SimulationResult = {
  events: DamageEvent[];
  totalDamage: number;
  dps: number;
  /** The damage window the DPS is over, in frames */
  duration: Frame;
  perMember: {
    characterId: number;
    damage: number;
    dps: number;
    share: number;
    /** `received` includes what did not fit, so compare it with the bursts used */
    energy: { start: number; received: number; end: number };
  }[];
  warnings: string[];
};
