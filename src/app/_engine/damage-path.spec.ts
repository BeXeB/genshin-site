import { evaluateRotation } from './evaluate';
import {
  amplifyingMasteryBonus,
  catalyzeMasteryBonus,
  reactionLevelBase,
  stellarConductCoefficient,
  transformativeMasteryBonus,
} from './formulas';
import { DEF_90_VS_100, enemy, member } from './test-helpers';
import { Buff, HitDef, Rotation } from './types';

const L = reactionLevelBase(90);
const RES = 0.9;
const row = (...rows: Rotation['rows']): Rotation => ({ duration: 1, rows });

/** Cases from the wiki Damage page that the basic evaluator tests do not cover */
describe('damage path (wiki parity)', () => {
  describe('normal hits', () => {
    const skill = (overrides: Partial<HitDef> = {}): HitDef => ({
      attackType: 'skill',
      element: 'pyro',
      components: [{ stat: 'atk', multiplier: 2 }],
      ...overrides,
    });

    it('multiplies every component by the Base DMG Multiplier but not the flat base source', () => {
      const a = member(
        'A',
        90,
        { baseAtk: 1000, baseHp: 10000, baseMultiplier: 0.5 },
        {
          hit: skill({
            components: [
              { stat: 'atk', multiplier: 2 },
              { stat: 'hp', multiplier: 0.1 },
            ],
            flat: 100,
          }),
        }
      );

      const { totalDamage } = evaluateRotation([a], row({ member: 0, hit: 'hit' }), enemy);

      expect(totalDamage).toBeCloseTo(
        (1000 * 2 * 1.5 + 10000 * 0.1 * 1.5 + 100) * DEF_90_VS_100 * RES,
        6
      );
    });

    it('subtracts enemy DMG reduction from the DMG Bonus and never goes below zero', () => {
      const reduction = (value: number): Buff => ({
        id: 'reduction',
        target: 'enemy',
        modifiers: [{ stat: 'dmgReduction', value }],
      });
      const a = (value: number) =>
        member('A', 90, { baseAtk: 1000, dmgBonus: 0.5 }, { hit: skill() }, [], [reduction(value)]);

      const some = evaluateRotation([a(0.25)], row({ member: 0, hit: 'hit' }), enemy).totalDamage;
      const huge = evaluateRotation([a(5)], row({ member: 0, hit: 'hit' }), enemy).totalDamage;

      expect(some).toBeCloseTo(1000 * 2 * 1.25 * DEF_90_VS_100 * RES, 6);
      expect(huge).toBe(0);
    });

    it('lets True DMG ignore DEF, RES and DMG reduction but keeps DMG Bonus', () => {
      const debuffs: Buff = {
        id: 'debuffs',
        target: 'enemy',
        modifiers: [
          { stat: 'dmgReduction', value: 0.3 },
          { stat: 'defReduction', value: 0.2 },
          { stat: 'resReduction', value: 0.4 },
        ],
      };
      const a = member(
        'A',
        90,
        { baseAtk: 1000, dmgBonus: 0.5 },
        { hit: skill({ trueDmg: true }) },
        [],
        [debuffs]
      );

      const { totalDamage } = evaluateRotation([a], row({ member: 0, hit: 'hit' }), enemy);

      expect(totalDamage).toBeCloseTo(1000 * 2 * 1.5, 6);
    });

    it('adds the Additive Base DMG Bonus of aggravate before the other multipliers', () => {
      const a = member(
        'A',
        90,
        { baseAtk: 1000, em: 400, dmgBonus: 0.5, reactionBonus: 0.4 },
        { hit: skill({ element: 'electro' }) }
      );
      const bonus = 1.15 * L * (1 + catalyzeMasteryBonus(400) + 0.4);

      const { totalDamage } = evaluateRotation(
        [a],
        row({ member: 0, hit: 'hit', reaction: { reaction: 'aggravate', rate: 1 } }),
        enemy
      );

      expect(totalDamage).toBeCloseTo((1000 * 2 + bonus) * 1.5 * DEF_90_VS_100 * RES, 6);
    });

    it('does not let True DMG trigger catalyze, but lets it amplify', () => {
      const a = member(
        'A',
        90,
        { baseAtk: 1000, em: 0 },
        { hit: skill({ trueDmg: true, element: 'electro' }) }
      );
      const none = evaluateRotation([a], row({ member: 0, hit: 'hit' }), enemy).totalDamage;
      const aggravate = evaluateRotation(
        [a],
        row({ member: 0, hit: 'hit', reaction: { reaction: 'aggravate', rate: 1 } }),
        enemy
      ).totalDamage;
      const pyro = member('P', 90, { baseAtk: 1000, em: 0 }, { hit: skill({ trueDmg: true }) });
      const vaporize = evaluateRotation(
        [pyro],
        row({ member: 0, hit: 'hit', reaction: { reaction: 'vaporize', rate: 1 } }),
        enemy
      ).totalDamage;

      expect(aggravate).toBeCloseTo(none, 6);
      expect(vaporize).toBeCloseTo(1000 * 2 * 1.5, 6);
    });

    it('applies the bow dropoff to the whole damage', () => {
      const a = member('A', 90, { baseAtk: 1000 }, { hit: skill({ dropoff: 0.7 }) });
      const { totalDamage } = evaluateRotation([a], row({ member: 0, hit: 'hit' }), enemy);

      expect(totalDamage).toBeCloseTo(1000 * 2 * 0.7 * DEF_90_VS_100 * RES, 6);
    });

    it('caps a single instance at 20,000,000 and caps crit and non-crit separately', () => {
      const a = member('A', 90, { baseAtk: 100_000_000, cr: 0.5, cd: 1 }, { hit: skill() });
      const { totalDamage } = evaluateRotation([a], row({ member: 0, hit: 'hit' }), enemy);

      expect(totalDamage).toBe(20_000_000);
    });
  });

  describe('transformative reactions', () => {
    it('ignores DMG Bonus, DEF and the member CRIT, and adds the Reaction Additive Base DMG Bonus', () => {
      const a = member('A', 90, {
        em: 400,
        cr: 1,
        cd: 2,
        dmgBonus: 1,
        reactionBonus: 0.1,
        reactionAdditive: 100,
      });
      const base = L * 2.75 * (1 + transformativeMasteryBonus(400) + 0.1) + 100;

      const { totalDamage } = evaluateRotation(
        [a],
        row({ kind: 'transformative', member: 0, reaction: 'overloaded' }),
        enemy
      );

      expect(totalDamage).toBeCloseTo(base * RES, 6);
    });

    it('only crits through the fixed Transformative Reaction CRIT', () => {
      const a = member('A', 90, { em: 0, reactionCr: 0.5, reactionCd: 1 });

      const { totalDamage } = evaluateRotation(
        [a],
        row({ kind: 'transformative', member: 0, reaction: 'bloom' }),
        enemy
      );

      expect(totalDamage).toBeCloseTo(L * 2 * RES * 1.5, 6);
    });

    it('chains swirl into an amplifying reaction using the chain reaction bonus', () => {
      const a = member('A', 90, {
        em: 300,
        reactionBonus: 0.2,
      });
      a.permanent.push({
        id: 'vape-bonus',
        target: 'self',
        modifiers: [{ stat: 'reactionBonus', value: 0.3, filter: { reactions: ['vaporize'] } }],
      });
      const swirl = L * 0.6 * (1 + transformativeMasteryBonus(300) + 0.2) * RES;
      const amplify = 1.5 * (1 + amplifyingMasteryBonus(300) + 0.2 + 0.3);

      const { totalDamage } = evaluateRotation(
        [a],
        row({
          kind: 'transformative',
          member: 0,
          reaction: 'swirl',
          element: 'pyro',
          chain: { reaction: 'vaporize', rate: 0.5 },
        }),
        enemy
      );

      expect(totalDamage).toBeCloseTo(0.5 * swirl + 0.5 * swirl * amplify, 6);
    });

    it('chains swirl into aggravate as an additive bonus before RES', () => {
      const a = member('A', 90, { em: 300 });
      const swirl = L * 0.6 * (1 + transformativeMasteryBonus(300));
      const bonus = 1.15 * L * (1 + catalyzeMasteryBonus(300));

      const { totalDamage } = evaluateRotation(
        [a],
        row({
          kind: 'transformative',
          member: 0,
          reaction: 'swirl',
          element: 'electro',
          chain: { reaction: 'aggravate', rate: 1 },
        }),
        enemy
      );

      expect(totalDamage).toBeCloseTo((swirl + bonus) * RES, 6);
    });

    it('rejects chaining on reactions that apply no element', () => {
      const a = member('A', 90, { em: 0 });

      expect(() =>
        evaluateRotation(
          [a],
          row({
            kind: 'transformative',
            member: 0,
            reaction: 'overloaded',
            chain: { reaction: 'vaporize', rate: 1 },
          }),
          enemy
        )
      ).toThrowError(/cannot chain/);
    });
  });

  describe('Stellar Glimmer reactions', () => {
    const individual = (em: number, coefficient: number, resistance = RES) =>
      coefficient * L * (1 + (6 * em) / (em + 2000)) * resistance;

    it('shares indirect Stellar Swirl between contributors by rank, using the Cryo vortex stage', () => {
      const a = member('A', 90, { em: 300 });
      const b = member('B', 90, { em: 100 });

      const { rows } = evaluateRotation(
        [a, b],
        row({ kind: 'glimmer', reaction: 'stellar-swirl', stage: 'lv2', contributors: [1, 0] }),
        enemy
      );

      expect(rows[0].damageByMember[0]).toBeCloseTo(0.6 * individual(300, 3), 6);
      expect(rows[0].damageByMember[1]).toBeCloseTo(0.3 * individual(100, 3), 6);
    });

    it('uses the Anemo RES for the initial hit and the Cryo RES for the vortex', () => {
      const a = member('A', 90, { em: 0 });
      const resistant = { level: 100, resistance: { anemo: 0.5, cryo: 0.2 } };
      const damage = (stage: 'initial' | 'lv1') =>
        evaluateRotation(
          [a],
          row({ kind: 'glimmer', reaction: 'stellar-swirl', stage, contributors: [0] }),
          resistant
        ).totalDamage;

      expect(damage('initial')).toBeCloseTo(0.6 * individual(0, 0.75, 0.5), 6);
      expect(damage('lv1')).toBeCloseTo(0.6 * individual(0, 2, 0.8), 6);
    });

    it('chains the vortex into melt using the contributor with the best amplifying multiplier', () => {
      const a = member('A', 90, { em: 300 });
      const b = member('B', 90, { em: 100 });
      const melt = 1.5 * (1 + amplifyingMasteryBonus(300));

      const { totalDamage } = evaluateRotation(
        [a, b],
        row({
          kind: 'glimmer',
          reaction: 'stellar-swirl',
          stage: 'lv1',
          contributors: [0, 1],
          chain: { reaction: 'melt', rate: 1 },
        }),
        enemy
      );

      expect(totalDamage).toBeCloseTo(
        (0.6 * individual(300, 2) + 0.3 * individual(100, 2)) * melt,
        6
      );
    });

    it('needs a stage for Stellar Swirl and rejects chaining on Lunar reactions', () => {
      const a = member('A', 90, { em: 0 });

      expect(() =>
        evaluateRotation(
          [a],
          row({ kind: 'glimmer', reaction: 'stellar-swirl', contributors: [0] }),
          enemy
        )
      ).toThrowError(/stage/);
      expect(() =>
        evaluateRotation(
          [a],
          row({
            kind: 'glimmer',
            reaction: 'lunar-charged',
            contributors: [0],
            chain: { reaction: 'melt', rate: 1 },
          }),
          enemy
        )
      ).toThrowError(/cannot chain/);
    });

    it('scales direct Stellar-Conduct with the recorded hits and ignores the DMG Bonus', () => {
      const conduct: HitDef = {
        attackType: 'skill',
        element: 'cryo',
        direct: 'stellar-conduct',
        coefficient: stellarConductCoefficient(3),
        components: [{ stat: 'atk', multiplier: 2 }],
      };
      const a = member('A', 90, { baseAtk: 1000, dmgBonus: 5, elevation: 0.5 }, { hit: conduct });

      const { totalDamage } = evaluateRotation([a], row({ member: 0, hit: 'hit' }), enemy);

      expect(totalDamage).toBeCloseTo(1.55 * 1000 * 2 * 1.5 * RES, 6);
    });

    it('adds the Reaction Additive Base DMG Bonus to every contributor', () => {
      const a = member('A', 90, { em: 0, reactionAdditive: 500 });

      const { totalDamage } = evaluateRotation(
        [a],
        row({ kind: 'glimmer', reaction: 'lunar-crystallize', contributors: [0] }),
        enemy
      );

      expect(totalDamage).toBeCloseTo(0.6 * (1.6 * L + 500) * RES, 6);
    });
  });
});
