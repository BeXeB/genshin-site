import {
  AMPLIFY_MULTIPLIER,
  CATALYZE,
  DIRECT_COEFFICIENT,
  GLIMMER_CONTRIBUTOR_WEIGHTS,
  INDIRECT_REACTION,
  MAX_DAMAGE_PER_INSTANCE,
  STELLAR_SWIRL_STAGE,
  TRANSFORMATIVE,
} from './constants';
import {
  amplifyingMasteryBonus,
  cappedExpectedDamage,
  catalyzeMasteryBonus,
  damageBonusMultiplier,
  defenseMultiplier,
  glimmerDamage,
  reactionLevelBase,
  resistanceMultiplier,
  transformativeMasteryBonus,
} from './formulas';
import { ActiveBuff, HitContext, StatContext } from './stat-context';
import {
  AnyReaction,
  DEFAULT_RESISTANCE,
  Element,
  Enemy,
  GlimmerRow,
  HitDef,
  HitReaction,
  MemberSetup,
  TransformativeRow,
} from './types';

/** Damage of one instance: without crit, and with the expected crit applied */
export type Damage = { nonCrit: number; expected: number };

function withCrit(nonCrit: number, critRate: number, critDamage: number): Damage {
  return {
    nonCrit: Math.min(nonCrit, MAX_DAMAGE_PER_INSTANCE),
    expected: cappedExpectedDamage(nonCrit, critRate, critDamage, MAX_DAMAGE_PER_INSTANCE),
  };
}

function resMultiplier(enemy: Enemy, stats: StatContext, element: Element): number {
  const base = enemy.resistance[element] ?? DEFAULT_RESISTANCE;
  return resistanceMultiplier(base - stats.stat('enemy', 'resReduction'));
}

function assertElement(reaction: string, element: Element, required: Element): void {
  if (element !== required) {
    throw new Error(`${reaction} needs a ${required} hit, got ${element}`);
  }
}

/** Amplifying multiplier of a reaction triggered by `element`, from the stats in `stats` */
function amplifyingMultiplier(
  stats: StatContext,
  member: number,
  reaction: 'vaporize' | 'melt',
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

/** Additive Base DMG Bonus that a catalyze reaction adds to the hit that triggers it */
function catalyzeBonus(
  stats: StatContext,
  member: number,
  level: number,
  reaction: 'aggravate' | 'spread',
  element: Element
): number {
  const { multiplier, element: required } = CATALYZE[reaction];
  assertElement(reaction, element, required);
  return (
    multiplier *
    reactionLevelBase(level) *
    (1 + catalyzeMasteryBonus(stats.stat(member, 'em')) + stats.stat(member, 'reactionBonus'))
  );
}

function isAmplifying(reaction: AnyReaction | 'none'): reaction is 'vaporize' | 'melt' {
  return reaction === 'vaporize' || reaction === 'melt';
}

function isCatalyze(reaction: AnyReaction | 'none'): reaction is 'aggravate' | 'spread' {
  return reaction === 'aggravate' || reaction === 'spread';
}

/**
 * One instance of damage dealt by a hit: the general damage formula, or the direct
 * Lunar / Stellar Glimmer formula when the hit is a direct reaction hit.
 */
export function hitDamage(
  member: number,
  setup: MemberSetup,
  hit: HitDef,
  active: ActiveBuff[],
  reaction: HitReaction | 'none',
  enemy: Enemy
): Damage {
  const element =
    (hit.infusible ? new StatContext(active).infusion(member) : undefined) ?? hit.element;
  const stats = new StatContext(active, {
    element,
    attackType: hit.attackType,
    tags: hit.tags ?? [],
    reaction: hit.direct ?? reaction,
  });

  const baseMultiplier = 1 + stats.stat(member, 'baseMultiplier');
  let base = hit.flat ?? 0;
  for (const component of hit.components) {
    base += stats.stat(member, component.stat) * component.multiplier * baseMultiplier;
  }
  const res = resMultiplier(enemy, stats, element);
  const dropoff = hit.dropoff ?? 1;
  const elevation = stats.stat(member, 'elevation');

  let nonCrit: number;
  if (hit.direct) {
    const coefficient = hit.coefficient ?? DIRECT_COEFFICIENT[hit.direct];
    nonCrit =
      glimmerDamage(
        coefficient * base,
        stats.stat(member, 'em'),
        stats.stat(member, 'reactionBonus'),
        stats.stat(member, 'baseDmgBonus'),
        stats.stat(member, 'reactionAdditive'),
        elevation
      ) *
      res *
      dropoff;
  } else {
    base += stats.stat(member, 'flatDmg');
    if (isCatalyze(reaction) && !hit.trueDmg) {
      base += catalyzeBonus(stats, member, setup.level, reaction, element);
    }
    const amplify = isAmplifying(reaction)
      ? amplifyingMultiplier(stats, member, reaction, element)
      : 1;
    const bonus = damageBonusMultiplier(
      stats.stat(member, 'dmgBonus'),
      hit.trueDmg ? 0 : stats.stat('enemy', 'dmgReduction')
    );
    const def = hit.trueDmg
      ? 1
      : defenseMultiplier(
          setup.level,
          enemy.level,
          stats.stat('enemy', 'defReduction'),
          stats.stat(member, 'defIgnore')
        );
    nonCrit = base * bonus * (1 + elevation) * def * (hit.trueDmg ? 1 : res) * amplify * dropoff;
  }

  return withCrit(nonCrit, stats.stat(member, 'cr'), stats.stat(member, 'cd'));
}

/**
 * One instance of transformative reaction damage. Swirl and Burning can chain into an
 * amplifying reaction (multiplies the damage) or a catalyze reaction (adds to the base).
 * Transformative damage only crits through fixed `reactionCr` / `reactionCd` sources.
 */
export function transformativeDamage(
  member: number,
  setup: MemberSetup,
  row: TransformativeRow,
  active: ActiveBuff[],
  chain: HitReaction | 'none',
  enemy: Enemy
): Damage {
  const { multiplier, element: fixed } = TRANSFORMATIVE[row.reaction];
  const element = fixed ?? row.element;
  if (!element) {
    throw new Error(`${row.reaction} needs an element`);
  }
  if (chain !== 'none' && row.reaction !== 'swirl' && row.reaction !== 'burning') {
    throw new Error(`${row.reaction} cannot chain into ${chain}`);
  }

  const context: HitContext = { element, attackType: 'other', tags: [], reaction: row.reaction };
  const stats = new StatContext(active, context);
  const chainStats = new StatContext(active, { ...context, reaction: chain });

  let additive = stats.stat(member, 'reactionAdditive');
  if (isCatalyze(chain)) {
    additive += catalyzeBonus(chainStats, member, setup.level, chain, element);
  }
  const bonus = stats.stat(member, 'reactionBonus');
  const base =
    reactionLevelBase(setup.level) *
      multiplier *
      (1 + transformativeMasteryBonus(stats.stat(member, 'em')) + bonus) +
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

export type GlimmerShare = { member: number; damage: Damage; share: number };

/**
 * Indirect Lunar-Charged / Lunar-Crystallize / Stellar Swirl damage. Each contributor is
 * calculated on their own (with their own EM, bonuses and CRIT), then ranked by damage and
 * combined as 60% / 30% / 5% / 5%. Fewer than four contributors leave the shares unchanged.
 * A Stellar Swirl chaining into melt uses the contributor with the best amplifying multiplier.
 */
export function glimmerDamageShares(
  team: MemberSetup[],
  row: GlimmerRow,
  active: ActiveBuff[],
  chain: HitReaction | 'none',
  enemy: Enemy
): { total: Damage; shares: GlimmerShare[] } {
  const { coefficient, element } =
    row.reaction === 'stellar-swirl'
      ? STELLAR_SWIRL_STAGE[row.stage ?? stageRequired()]
      : INDIRECT_REACTION[row.reaction];
  if (chain !== 'none' && (row.reaction !== 'stellar-swirl' || !isAmplifying(chain))) {
    throw new Error(`${row.reaction} cannot chain into ${chain}`);
  }

  const context: HitContext = { element, attackType: 'other', tags: [], reaction: row.reaction };
  let amplify = 1;
  const contributions = row.contributors.map((member) => {
    const stats = new StatContext(active, context);
    const damage = withCrit(
      glimmerDamage(
        coefficient * reactionLevelBase(team[member].level),
        stats.stat(member, 'em'),
        stats.stat(member, 'reactionBonus'),
        stats.stat(member, 'baseDmgBonus'),
        stats.stat(member, 'reactionAdditive'),
        stats.stat(member, 'elevation')
      ) * resMultiplier(enemy, stats, element),
      stats.stat(member, 'cr'),
      stats.stat(member, 'cd')
    );
    if (isAmplifying(chain)) {
      const chainStats = new StatContext(active, { ...context, reaction: chain });
      amplify = Math.max(amplify, amplifyingMultiplier(chainStats, member, chain, element));
    }
    return { member, damage };
  });
  contributions.sort((a, b) => b.damage.expected - a.damage.expected);

  const shares: GlimmerShare[] = [];
  const total: Damage = { nonCrit: 0, expected: 0 };
  contributions.slice(0, GLIMMER_CONTRIBUTOR_WEIGHTS.length).forEach((c, rank) => {
    const weight = GLIMMER_CONTRIBUTOR_WEIGHTS[rank];
    total.nonCrit += weight * c.damage.nonCrit * amplify;
    total.expected += weight * c.damage.expected * amplify;
    shares.push({ member: c.member, damage: c.damage, share: weight * amplify });
  });
  return { total, shares };
}

function stageRequired(): never {
  throw new Error('Stellar Swirl needs a stage (initial, lv1 or lv2)');
}
