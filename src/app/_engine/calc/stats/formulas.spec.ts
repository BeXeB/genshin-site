import {
  amplifyingMasteryBonus,
  attackSpeedFrames,
  cappedExpectedDamage,
  catalyzeMasteryBonus,
  damageBonusMultiplier,
  defenseMultiplier,
  expectedCritMultiplier,
  lunarStellarDamage,
  reactionLevelBase,
  resistanceMultiplier,
  stellarConductCoefficient,
  transformativeMasteryBonus,
} from './formulas';

describe('engine formulas', () => {
  it('matches the wiki DEF example (Lv70 attacker, Lv75 enemy, 23% DEF reduction)', () => {
    expect(defenseMultiplier(70, 75, 0.23)).toBeCloseTo(0.55783, 5);
  });

  it('combines DEF reduction and DEF ignore multiplicatively', () => {
    const k = (1 - 0.2) * (1 - 0.3);
    expect(defenseMultiplier(90, 100, 0.2, 0.3)).toBeCloseTo(190 / (k * 200 + 190), 10);
  });

  it('applies the three RES intervals', () => {
    expect(resistanceMultiplier(-0.3)).toBeCloseTo(1.15, 10);
    expect(resistanceMultiplier(0.1)).toBeCloseTo(0.9, 10);
    expect(resistanceMultiplier(0.75)).toBeCloseTo(0.25, 10);
  });

  it('clamps crit rate when averaging crits', () => {
    expect(expectedCritMultiplier(0.5, 1)).toBe(1.5);
    expect(expectedCritMultiplier(1.4, 1)).toBe(2);
    expect(expectedCritMultiplier(-1, 1)).toBe(1);
  });

  it('computes the EM bonuses', () => {
    expect(amplifyingMasteryBonus(150)).toBeCloseTo(0.26903, 5);
    expect(catalyzeMasteryBonus(1200)).toBeCloseTo(2.5, 10);
    expect(transformativeMasteryBonus(2000)).toBeCloseTo(8, 10);
  });

  it('uses the character reaction level multiplier', () => {
    expect(reactionLevelBase(90)).toBeCloseTo(1446.8535, 3);
    expect(reactionLevelBase(100)).toBeCloseTo(1674.8092, 3);
    expect(reactionLevelBase(500)).toBeCloseTo(1674.8092, 3);
  });

  it('follows the wiki table for the Stellar-Conduct coefficient', () => {
    expect(stellarConductCoefficient(0)).toBe(1);
    expect(stellarConductCoefficient(1)).toBeCloseTo(1.45, 10);
    expect(stellarConductCoefficient(7)).toBeCloseTo(1.75, 10);
    expect(stellarConductCoefficient(12)).toBeCloseTo(2, 10);
    expect(stellarConductCoefficient(30)).toBeCloseTo(2, 10);
  });

  it('shortens normal attack cancel frames the way gcsim does', () => {
    expect(attackSpeedFrames(100, 0)).toBe(100);
    expect(attackSpeedFrames(100, 0.05)).toBe(95);
    expect(attackSpeedFrames(100, 0.2)).toBe(85);
    expect(attackSpeedFrames(100, 0.6)).toBe(65);
    expect(attackSpeedFrames(100, 1)).toBe(65);
  });

  it('subtracts DMG reduction from the DMG Bonus', () => {
    expect(damageBonusMultiplier(0.5, 0.25)).toBeCloseTo(1.25, 10);
    expect(damageBonusMultiplier(0.1, 2)).toBe(0);
  });

  it('caps crit and non-crit damage separately', () => {
    expect(cappedExpectedDamage(15_000_000, 0.5, 1, 20_000_000)).toBeCloseTo(17_500_000, 4);
    expect(cappedExpectedDamage(30_000_000, 0.5, 1, 20_000_000)).toBe(20_000_000);
  });

  it('applies the additive term of Lunar damage outside the EM bracket and before elevation', () => {
    const damage = lunarStellarDamage(1000, 0, 0.2, 0.1, 50, 0.5);
    expect(damage).toBeCloseTo((1000 * 1.1 * 1.2 + 50) * 1.5, 8);
  });
});
