import { REACTION_LEVEL_BASE } from '../constants';

/** Reaction base damage for a character level (1-100) */
export function reactionLevelBase(level: number): number {
  const index = Math.min(Math.max(Math.round(level), 1), REACTION_LEVEL_BASE.length) - 1;
  return REACTION_LEVEL_BASE[index];
}

/**
 * Share of damage that gets through enemy DEF. DEF reduction and DEF ignore are separate
 * multiplicative factors: k = (1 - reduction) * (1 - ignore).
 */
export function defenseMultiplier(
  characterLevel: number,
  enemyLevel: number,
  defReduction: number,
  defIgnore = 0
): number {
  const attacker = characterLevel + 100;
  const k = Math.max(1 - defReduction, 0) * Math.max(1 - defIgnore, 0);
  return attacker / (k * (enemyLevel + 100) + attacker);
}

/** Share of damage that gets through enemy resistance, negative resistance amplifies */
export function resistanceMultiplier(resistance: number): number {
  if (resistance < 0) {
    return 1 - resistance / 2;
  }
  if (resistance < 0.75) {
    return 1 - resistance;
  }
  return 1 / (1 + 4 * resistance);
}

/** Average damage multiplier from crits. Crit rate is clamped to 0-100% */
export function expectedCritMultiplier(critRate: number, critDamage: number): number {
  return 1 + Math.min(Math.max(critRate, 0), 1) * critDamage;
}

/** Bonus of vaporize and melt from Elemental Mastery */
export function amplifyingMasteryBonus(em: number): number {
  return (2.78 * em) / (em + 1400);
}

/** Bonus of aggravate and spread from Elemental Mastery */
export function catalyzeMasteryBonus(em: number): number {
  return (5 * em) / (em + 1200);
}

/** Bonus of transformative reactions from Elemental Mastery */
export function transformativeMasteryBonus(em: number): number {
  return (16 * em) / (em + 2000);
}

/**
 * Base reaction coefficient of a direct Stellar-Conduct hit by the number of recorded
 * Cryo/Electro hits: 1 with none, else 1.4 plus 0.05 per hit, up to 12 hits.
 */
export function stellarConductCoefficient(recordedHits: number): number {
  const hits = Math.min(Math.max(Math.floor(recordedHits), 0), 12);
  return hits === 0 ? 1 : 1.4 + 0.05 * hits;
}

/** Attack speed bonus above the base 100%, so the cap is 160% */
export const MAX_ATTACK_SPEED_BONUS = 0.6;

/**
 * Cancel frames of a normal attack after an attack speed bonus, as gcsim computes them. Up to a
 * 10% bonus the frames shrink by the bonus, above that by 5% plus half the bonus.
 */
export function attackSpeedFrames(frames: number, bonus: number): number {
  const capped = Math.min(Math.max(bonus, 0), MAX_ATTACK_SPEED_BONUS);
  const rate = Math.min(capped, 0.05 + capped / 2);
  return frames - Math.trunc(rate * frames);
}

/**
 * Expected damage of an instance that crits with `critRate`: each outcome is capped
 * on its own at the per-instance damage limit.
 */
export function cappedExpectedDamage(
  nonCrit: number,
  critRate: number,
  critDamage: number,
  cap: number
): number {
  const rate = Math.min(Math.max(critRate, 0), 1);
  return (1 - rate) * Math.min(nonCrit, cap) + rate * Math.min(nonCrit * (1 + critDamage), cap);
}

/** DMG Bonus Multiplier: 1 + DMG Bonus - target DMG reduction, never below 0 */
export function damageBonusMultiplier(dmgBonus: number, targetReduction: number): number {
  return Math.max(1 + dmgBonus - targetReduction, 0);
}

/** Bonus of the Lunar and Stellar reactions from Elemental Mastery */
export function lunarStellarMasteryBonus(em: number): number {
  return (6 * em) / (em + 2000);
}

/**
 * Damage of a Lunar or Stellar instance before crit and resistance:
 * (base * (1 + baseBonus) * (1 + EM bonus + reaction bonus) + additive) * (1 + elevation).
 * Pure reactions pass `coefficient * reactionLevelBase`, character hits pass
 * `coefficient * talent damage` as base.
 */
export function lunarStellarDamage(
  base: number,
  em: number,
  reactionBonus: number,
  baseBonus: number,
  additive: number,
  elevation: number
): number {
  const bracket = 1 + lunarStellarMasteryBonus(em) + reactionBonus;
  return (base * (1 + baseBonus) * bracket + additive) * (1 + elevation);
}
