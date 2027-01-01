/** The damage formulas applied to resolved stats: hits and reaction damage */
import {
  AMPLIFY_MULTIPLIER,
  CATALYZE,
  DIRECT_COEFFICIENT,
  INDIRECT_REACTION,
  LUNAR_STELLAR_CONTRIBUTOR_WEIGHTS,
  MAX_DAMAGE_PER_INSTANCE,
  STELLAR_SWIRL_STAGE,
  TRANSFORMATIVE,
} from '../constants';
import {
  amplifyingMasteryBonus,
  cappedExpectedDamage,
  catalyzeMasteryBonus,
  damageBonusMultiplier,
  defenseMultiplier,
  lunarStellarDamage,
  reactionLevelBase,
  resistanceMultiplier,
  transformativeMasteryBonus,
} from './formulas';
import { StatResolver } from './stats';
import { HitInfo } from '../combat/timeline';
import {
  AmplifyingReaction,
  CatalyzeReaction,
  Element,
  Enemy,
  HitDef,
  HitReaction,
  Reaction,
  ReactionHit,
  TransformativeReaction,
} from '../types';

const DEFAULT_RESISTANCE = 0.1;

export type Damage = { nonCrit: number; crit: number; expected: number };

/** Stats at this moment for a hit */
export type Resolve = (hit: HitInfo) => StatResolver;

function withCrit(nonCrit: number, critRate: number, critDamage: number): Damage {
  return {
    nonCrit: Math.min(nonCrit, MAX_DAMAGE_PER_INSTANCE),
    crit: Math.min(nonCrit * (1 + critDamage), MAX_DAMAGE_PER_INSTANCE),
    expected: cappedExpectedDamage(nonCrit, critRate, critDamage, MAX_DAMAGE_PER_INSTANCE),
  };
}

function resMultiplier(enemy: Enemy, stats: StatResolver, element: Element): number {
  const base = enemy.resistance[element] ?? DEFAULT_RESISTANCE;
  return resistanceMultiplier(base - stats.stat('enemy', 'resReduction'));
}

function isAmplifying(reaction?: Reaction): reaction is AmplifyingReaction {
  return reaction === 'vaporize' || reaction === 'melt';
}

function isCatalyze(reaction?: Reaction): reaction is CatalyzeReaction {
  return reaction === 'aggravate' || reaction === 'spread';
}

function amplifyingMultiplier(
  stats: StatResolver,
  member: number,
  reaction: AmplifyingReaction,
  element: Element
): number {
  const coefficient = AMPLIFY_MULTIPLIER[reaction][element];
  if (coefficient === undefined) {
    throw new Error(`${element} cannot trigger ${reaction}`);
  }
  return (
    coefficient *
    (1 + amplifyingMasteryBonus(stats.stat(member, 'em')) + stats.stat(member, 'reactionBonus'))
  );
}

/** What a catalyze reaction adds to the base of the hit that triggers it */
function catalyzeBonus(
  stats: StatResolver,
  member: number,
  level: number,
  reaction: CatalyzeReaction,
  element: Element
): number {
  const { multiplier, element: required } = CATALYZE[reaction];
  if (element !== required) {
    throw new Error(`${reaction} needs a ${required} hit, got ${element}`);
  }
  return (
    multiplier *
    reactionLevelBase(level) *
    (1 + catalyzeMasteryBonus(stats.stat(member, 'em')) + stats.stat(member, 'reactionBonus'))
  );
}

/** One instance of a character's hit: the general formula, or the direct Lunar / Stellar one */
export function hitDamage(
  member: number,
  level: number,
  hit: HitDef,
  reaction: HitReaction | undefined,
  resolve: Resolve,
  enemy: Enemy
): Damage {
  if (reaction && hit.direct) {
    throw new Error(`A direct ${hit.direct} hit cannot trigger ${reaction}`);
  }
  const { element, attackType, tag } = hit;
  const stats = resolve({ element, attackType, reaction: hit.direct ?? reaction, tag });

  const baseMultiplier = 1 + stats.stat(member, 'baseMultiplier');
  let base = hit.scaling.reduce(
    (sum, part) => sum + stats.stat(member, part.stat) * part.multiplier * baseMultiplier,
    0
  );
  const res = resMultiplier(enemy, stats, element);
  const elevation = stats.stat(member, 'elevation');

  let nonCrit: number;
  if (hit.direct) {
    nonCrit =
      lunarStellarDamage(
        DIRECT_COEFFICIENT[hit.direct] * base,
        stats.stat(member, 'em'),
        stats.stat(member, 'reactionBonus'),
        stats.stat(member, 'baseDmgBonus'),
        stats.stat(member, 'reactionAdditive'),
        elevation
      ) * res;
  } else {
    base += stats.stat(member, 'flatDmg');
    if (isCatalyze(reaction)) {
      base += catalyzeBonus(stats, member, level, reaction, element);
    }
    const amplify = isAmplifying(reaction)
      ? amplifyingMultiplier(stats, member, reaction, element)
      : 1;
    const bonus = damageBonusMultiplier(
      stats.stat(member, 'dmgBonus'),
      stats.stat('enemy', 'dmgReduction')
    );
    const def = defenseMultiplier(
      level,
      enemy.level,
      stats.stat('enemy', 'defReduction'),
      stats.stat(member, 'defIgnore')
    );
    nonCrit = base * bonus * (1 + elevation) * def * res * amplify;
  }
  return withCrit(nonCrit, stats.stat(member, 'cr'), stats.stat(member, 'cd'));
}

/**
 * Transformative damage of the triggering member. Swirl and burning can chain into an amplifying
 * reaction (multiplies) or a catalyze reaction (adds to the base). It only crits through the
 * reaction CRIT stats.
 */
function transformativeDamage(
  reaction: TransformativeReaction,
  action: ReactionHit,
  level: number,
  resolve: Resolve,
  enemy: Enemy
): Damage {
  const [member] = action.contributors;
  const { multiplier, element: fixed } = TRANSFORMATIVE[reaction];
  const element = fixed ?? action.element!;
  const { chain } = action;
  if (chain && reaction !== 'swirl' && reaction !== 'burning') {
    throw new Error(`${reaction} cannot chain into ${chain}`);
  }

  const stats = resolve({ element, attackType: 'other', reaction });
  const chainStats = resolve({ element, attackType: 'other', reaction: chain });
  let additive = stats.stat(member, 'reactionAdditive');
  if (isCatalyze(chain)) {
    additive += catalyzeBonus(chainStats, member, level, chain, element);
  }
  const base =
    reactionLevelBase(level) *
      multiplier *
      (1 +
        transformativeMasteryBonus(stats.stat(member, 'em')) +
        stats.stat(member, 'reactionBonus')) +
    additive;
  const amplify = isAmplifying(chain)
    ? amplifyingMultiplier(chainStats, member, chain, element)
    : 1;

  return withCrit(
    base * resMultiplier(enemy, stats, element) * amplify,
    stats.stat(member, 'reactionCr'),
    stats.stat(member, 'reactionCd')
  );
}

/**
 * The chance that the highest of the contributions, each rolling its own CRIT, is a CRIT. The
 * reaction damage counts as a CRIT then
 */
function topCritRate(contributions: { damage: Damage; critRate: number }[]): number {
  let total = 0;
  for (let crits = 0; crits < 1 << contributions.length; crits++) {
    let probability = 1;
    let top = { damage: 0, crit: false };
    contributions.forEach(({ damage, critRate }, i) => {
      const crit = !!(crits & (1 << i));
      const rate = Math.min(Math.max(critRate, 0), 1);
      probability *= crit ? rate : 1 - rate;
      const dealt = crit ? damage.crit : damage.nonCrit;
      if (dealt > top.damage) {
        top = { damage: dealt, crit };
      }
    });
    total += top.crit ? probability : 0;
  }
  return total;
}

/** The damage of every member in it, and the chance the reaction damage is a CRIT */
export type ReactionDamage = {
  shares: { member: number; damage: Damage }[];
  critRate: number;
};

/**
 * Lunar-Charged, Lunar-Crystallize and Stellar Swirl: every contributor is calculated with their
 * own stats, ranked by damage and weighted 60% / 30% / 5% / 5%. A Stellar Swirl chaining into
 * melt uses the best amplifying multiplier among them.
 */
function rankedDamage(
  reaction: 'lunar-charged' | 'lunar-crystallize' | 'stellar-swirl',
  action: ReactionHit,
  levels: number[],
  resolve: Resolve,
  enemy: Enemy
): ReactionDamage {
  const { coefficient, element } =
    reaction === 'stellar-swirl' ? STELLAR_SWIRL_STAGE[action.stage!] : INDIRECT_REACTION[reaction];
  const { chain } = action;
  if (chain && (reaction !== 'stellar-swirl' || !isAmplifying(chain))) {
    throw new Error(`${reaction} cannot chain into ${chain}`);
  }

  let amplify = 1;
  const contributions = action.contributors.map((member) => {
    const stats = resolve({ element, attackType: 'other', reaction });
    const critRate = stats.stat(member, 'cr');
    const damage = withCrit(
      lunarStellarDamage(
        coefficient * reactionLevelBase(levels[member]),
        stats.stat(member, 'em'),
        stats.stat(member, 'reactionBonus'),
        stats.stat(member, 'baseDmgBonus'),
        stats.stat(member, 'reactionAdditive'),
        stats.stat(member, 'elevation')
      ) * resMultiplier(enemy, stats, element),
      critRate,
      stats.stat(member, 'cd')
    );
    if (isAmplifying(chain)) {
      const chainStats = resolve({ element, attackType: 'other', reaction: chain });
      amplify = Math.max(amplify, amplifyingMultiplier(chainStats, member, chain, element));
    }
    return { member, damage, critRate };
  });

  // a chance of one extra hit from each contributor, summed
  const extraHitStats = resolve({ element, attackType: 'other', reaction });
  const extraHitChance = action.contributors.reduce(
    (total, member) => total + extraHitStats.stat(member, 'extraHitChance'),
    0
  );
  const hits = reaction === 'stellar-swirl' ? 1 : 1 + extraHitChance;

  const critRate = topCritRate(contributions);
  const shares = contributions
    .sort((a, b) => b.damage.expected - a.damage.expected)
    .slice(0, LUNAR_STELLAR_CONTRIBUTOR_WEIGHTS.length)
    .map(({ member, damage }, rank) => {
      const weight = LUNAR_STELLAR_CONTRIBUTOR_WEIGHTS[rank] * amplify * hits;
      return {
        member,
        damage: {
          nonCrit: damage.nonCrit * weight,
          crit: damage.crit * weight,
          expected: damage.expected * weight,
        },
      };
    });
  return { shares, critRate };
}

/** Damage of one instance of reaction damage */
export function reactionDamage(
  action: ReactionHit,
  levels: number[],
  resolve: Resolve,
  enemy: Enemy
): ReactionDamage {
  const { reaction } = action;
  switch (reaction) {
    case 'lunar-charged':
    case 'lunar-crystallize':
    case 'stellar-swirl':
      return rankedDamage(reaction, action, levels, resolve, enemy);
    default: {
      const [member] = action.contributors;
      const damage = transformativeDamage(reaction, action, levels[member], resolve, enemy);
      const stats = resolve({
        element: TRANSFORMATIVE[reaction].element ?? action.element!,
        attackType: 'other',
        reaction,
      });
      return { shares: [{ member, damage }], critRate: stats.stat(member, 'reactionCr') };
    }
  }
}
