import {
  AmplifyingReaction,
  CatalyzeReaction,
  Element,
  GlimmerReaction,
  LunarReaction,
  SwirlStage,
  TransformativeReaction,
} from './types';

/** Base damage of transformative reactions and catalyze bonus by character level (index = level - 1) */
export const REACTION_LEVEL_BASE: readonly number[] = [
  17.165606, 18.535048, 19.904854, 21.274902, 22.6454, 24.649612, 26.640642, 28.868587, 31.36768,
  34.143345, 37.201, 40.66, 44.446667, 48.56352, 53.74848, 59.081898, 64.420044, 69.72446, 75.12314,
  80.58478, 86.11203, 91.70374, 97.24463, 102.812645, 108.40956, 113.20169, 118.102905, 122.97932,
  129.72733, 136.29291, 142.67085, 149.02902, 155.41699, 161.8255, 169.10631, 176.51808, 184.07274,
  191.70952, 199.55692, 207.38205, 215.3989, 224.16566, 233.50217, 243.35057, 256.06308, 268.5435,
  281.52606, 295.01364, 309.0672, 323.6016, 336.75754, 350.5303, 364.4827, 378.61917, 398.6004,
  416.39825, 434.387, 452.95105, 472.60623, 492.8849, 513.56854, 539.1032, 565.51056, 592.53876,
  624.4434, 651.47015, 679.4968, 707.79407, 736.67145, 765.64026, 794.7734, 824.67737, 851.1578,
  877.74207, 914.2291, 946.74677, 979.4114, 1011.223, 1044.7917, 1077.4437, 1109.9976, 1142.9766,
  1176.3695, 1210.1844, 1253.8357, 1288.9528, 1325.4841, 1363.4569, 1405.0974, 1446.8535, 1462.788,
  1475.6956, 1497.9644, 1516.9423, 1561.468, 1593.5062, 1621.0258, 1643.8679, 1662.1382, 1674.8092,
];

/** Multiplier of an amplifying reaction by the element of the hit that triggers it */
export const AMPLIFY_MULTIPLIER: Record<AmplifyingReaction, Partial<Record<Element, number>>> = {
  vaporize: { pyro: 1.5, hydro: 2 },
  melt: { pyro: 2, cryo: 1.5 },
};

/** Multiplier of a catalyze reaction and the element that triggers it */
export const CATALYZE: Record<CatalyzeReaction, { multiplier: number; element: Element }> = {
  aggravate: { multiplier: 1.15, element: 'electro' },
  spread: { multiplier: 1.25, element: 'dendro' },
};

/** Damage multiplier and element of a transformative reaction. Swirl takes the element it spreads */
export const TRANSFORMATIVE: Record<
  TransformativeReaction,
  { multiplier: number; element?: Element }
> = {
  overloaded: { multiplier: 2.75, element: 'pyro' },
  'electro-charged': { multiplier: 2, element: 'electro' },
  superconduct: { multiplier: 1.5, element: 'cryo' },
  swirl: { multiplier: 0.6 },
  shatter: { multiplier: 3, element: 'physical' },
  burning: { multiplier: 0.25, element: 'pyro' },
  bloom: { multiplier: 2, element: 'dendro' },
  hyperbloom: { multiplier: 3, element: 'dendro' },
  burgeon: { multiplier: 3, element: 'pyro' },
};

/** Element of each Lunar reaction */
export const LUNAR_ELEMENT: Record<LunarReaction, Element> = {
  'lunar-charged': 'electro',
  'lunar-crystallize': 'geo',
  'lunar-bloom': 'dendro',
};

/** Base reaction coefficient of direct Lunar and Stellar Glimmer hits */
export const DIRECT_COEFFICIENT: Record<GlimmerReaction, number> = {
  'lunar-charged': 3,
  'lunar-crystallize': 1.6,
  'lunar-bloom': 1,
  'stellar-conduct': 1,
  'stellar-swirl': 1,
};

/** Indirect reactions: coefficient and the element of the damage instance */
export const INDIRECT_REACTION: Record<
  'lunar-charged' | 'lunar-crystallize',
  { coefficient: number; element: Element }
> = {
  'lunar-charged': { coefficient: 3, element: 'electro' },
  'lunar-crystallize': { coefficient: 1.6, element: 'geo' },
};

/** Indirect Stellar Swirl: the initial Anemo hit and the Cryo vortex at Lv. 1 and Lv. 2 */
export const STELLAR_SWIRL_STAGE: Record<SwirlStage, { coefficient: number; element: Element }> = {
  initial: { coefficient: 0.75, element: 'anemo' },
  lv1: { coefficient: 2, element: 'cryo' },
  lv2: { coefficient: 3, element: 'cryo' },
};

/** Share of the indirect reaction damage by contributor rank, ranked by damage (highest first) */
export const GLIMMER_CONTRIBUTOR_WEIGHTS: readonly number[] = [0.6, 0.3, 0.05, 0.05];

/** A single instance of damage cannot exceed this */
export const MAX_DAMAGE_PER_INSTANCE = 20_000_000;

/** Stats every character has before gear: 5% crit rate, 50% crit damage, 100% energy recharge */
export const BASE_CRIT_RATE = 0.05;
export const BASE_CRIT_DAMAGE = 0.5;
export const BASE_ENERGY_RECHARGE = 1;
