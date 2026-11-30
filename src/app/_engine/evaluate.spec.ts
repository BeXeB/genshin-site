import { evaluateRotation } from './evaluate';
import { reactionLevelBase } from './formulas';
import { Buff, HitDef, Rotation } from './types';
import { enemy, hydroSkill, member } from './test-helpers';

describe('evaluateRotation', () => {
  it('reproduces the wiki sample calculation (Mona vaporize, 52246.50)', () => {
    const shred: Buff = {
      id: 'shred',
      target: 'enemy',
      modifiers: [
        { stat: 'resReduction', value: 0.4, filter: { elements: ['hydro'] } },
        { stat: 'defReduction', value: 0.23 },
      ],
    };
    const mona = member(
      'Mona',
      70,
      { baseAtk: 1500, em: 150, cr: 1, cd: 0.8, dmgBonus: 0.92 },
      {
        phantasm: {
          attackType: 'skill',
          element: 'hydro',
          components: [{ stat: 'atk', multiplier: 6.19 }],
        },
      },
      [],
      [shred]
    );
    const rotation: Rotation = {
      duration: 1,
      rows: [{ member: 0, hit: 'phantasm', reaction: { reaction: 'vaporize', rate: 1 } }],
    };

    const result = evaluateRotation([mona], rotation, { level: 75, resistance: {} });

    expect(result.totalDamage).toBeCloseTo(52246.5, 0);
  });

  it('splits a partial uptime into with/without variants instead of averaging stats', () => {
    const buff: Buff = {
      id: 'buff',
      target: 'self',
      modifiers: [
        { stat: 'cr', value: 0.5 },
        { stat: 'dmgBonus', value: 1 },
      ],
    };
    const a = member('A', 90, { baseAtk: 1000, cr: 0.5, cd: 1 }, { hit: hydroSkill }, [buff]);
    const rows = (uptime: number): Rotation => ({
      duration: 1,
      rows: [{ member: 0, hit: 'hit', buffs: [{ id: 'buff', uptime }] }],
    });

    const none = evaluateRotation([a], rows(0), enemy).totalDamage;
    const full = evaluateRotation([a], rows(1), enemy).totalDamage;
    const half = evaluateRotation([a], rows(0.5), enemy).totalDamage;

    expect(half).toBeCloseTo(0.5 * none + 0.5 * full, 6);
    // Averaging the stats first (DMG +50%, crit rate 75%) gives a different, wrong, number
    expect(half).not.toBeCloseTo((none / 1.5) * 1.5 * 1.75, 0);
  });

  it('resolves scaled stats with a cap (HP to ATK) and applies stacks', () => {
    const converter: Buff = {
      id: 'converter',
      target: 'self',
      modifiers: [
        { stat: 'atkFlat', value: { stat: 'hp', ratio: 0.05, cap: { stat: 'baseAtk', ratio: 4 } } },
      ],
    };
    const lowHp = member(
      'A',
      90,
      { baseAtk: 500, baseHp: 20000, cr: 0, cd: 0 },
      { hit: hydroSkill },
      [converter]
    );
    const highHp = member(
      'A',
      90,
      { baseAtk: 500, baseHp: 100000, cr: 0, cd: 0 },
      { hit: hydroSkill },
      [converter]
    );
    const row = (stacks: number): Rotation => ({
      duration: 1,
      rows: [{ member: 0, hit: 'hit', buffs: [{ id: 'converter', stacks }] }],
    });
    const def = 190 / (190 + 200);
    const res = 0.9;

    const uncapped = evaluateRotation([lowHp], row(1), enemy).totalDamage;
    const capped = evaluateRotation([highHp], row(1), enemy).totalDamage;
    const twoStacks = evaluateRotation([lowHp], row(2), enemy).totalDamage;

    expect(uncapped).toBeCloseTo((500 + 1000) * 2 * def * res, 6);
    expect(capped).toBeCloseTo((500 + 2000) * 2 * def * res, 6);
    expect(twoStacks).toBeCloseTo((500 + 2000) * 2 * def * res, 6);
  });

  it('applies elevation to normal hits', () => {
    const elevation: Buff = {
      id: 'elev',
      target: 'self',
      modifiers: [{ stat: 'elevation', value: 0.5 }],
    };
    const a = member('A', 90, { baseAtk: 1000, cr: 0, cd: 0 }, { hit: hydroSkill }, [elevation]);
    const plain = evaluateRotation([a], { duration: 1, rows: [{ member: 0, hit: 'hit' }] }, enemy);
    const boosted = evaluateRotation(
      [a],
      { duration: 1, rows: [{ member: 0, hit: 'hit', buffs: [{ id: 'elev' }] }] },
      enemy
    );

    expect(boosted.totalDamage).toBeCloseTo(plain.totalDamage * 1.5, 6);
  });

  it('shares Lunar-Charged between contributors ranked by damage', () => {
    const a = member('A', 90, { em: 500, cr: 0.5, cd: 1, reactionBonus: 0.2, baseDmgBonus: 0.07 });
    const b = member('B', 90, { em: 100, cr: 0.2, cd: 0.5 });
    const level = reactionLevelBase(90);
    const individual = (em: number, bonus: number, base: number, cr: number, cd: number) =>
      3 * level * (1 + base) * (1 + (6 * em) / (em + 2000) + bonus) * 0.9 * (1 + cr * cd);
    const damageA = individual(500, 0.2, 0.07, 0.5, 1);
    const damageB = individual(100, 0, 0, 0.2, 0.5);

    // contributors listed in the "wrong" order, the ranking must not depend on it
    const result = evaluateRotation(
      [a, b],
      {
        duration: 2,
        rows: [{ kind: 'glimmer', reaction: 'lunar-charged', contributors: [1, 0], count: 2 }],
      },
      enemy
    );

    expect(result.rows[0].damageByMember[0]).toBeCloseTo(2 * 0.6 * damageA, 6);
    expect(result.rows[0].damageByMember[1]).toBeCloseTo(2 * 0.3 * damageB, 6);
    expect(result.totalDamage).toBeCloseTo(2 * (0.6 * damageA + 0.3 * damageB), 6);
    expect(result.perMember[0].share + result.perMember[1].share).toBeCloseTo(1, 10);
  });

  it('scales direct Lunar hits with the reaction coefficient and ignores DEF', () => {
    const lunarHit: HitDef = {
      attackType: 'skill',
      element: 'geo',
      direct: 'lunar-crystallize',
      components: [{ stat: 'def', multiplier: 4 }],
    };
    const a = member(
      'A',
      90,
      { baseDef: 1000, em: 0, cr: 0, cd: 0, baseDmgBonus: 0.1, reactionAdditive: 100 },
      { hit: lunarHit }
    );

    const result = evaluateRotation([a], { duration: 1, rows: [{ member: 0, hit: 'hit' }] }, enemy);

    expect(result.totalDamage).toBeCloseTo((1.6 * 1000 * 4 * 1.1 + 100) * 0.9, 6);
  });

  it('rejects circular stat dependencies', () => {
    const loop: Buff = {
      id: 'loop',
      target: 'self',
      modifiers: [{ stat: 'atkFlat', value: { stat: 'atk', ratio: 0.1 } }],
    };
    const a = member('A', 90, { baseAtk: 1000 }, { hit: hydroSkill }, [loop]);

    expect(() =>
      evaluateRotation(
        [a],
        { duration: 1, rows: [{ member: 0, hit: 'hit', buffs: [{ id: 'loop' }] }] },
        enemy
      )
    ).toThrowError(/Circular/);
  });

  it('only applies buffs to the targets they name', () => {
    const field: Buff = {
      id: 'field',
      target: 'allies',
      modifiers: [{ stat: 'dmgBonus', value: 1 }],
    };
    const support = member('S', 90, { baseAtk: 1000, cr: 0, cd: 0 }, { hit: hydroSkill }, [field]);
    const dps = member('D', 90, { baseAtk: 1000, cr: 0, cd: 0 }, { hit: hydroSkill });
    const rotation = (who: number): Rotation => ({
      duration: 1,
      rows: [{ member: who, hit: 'hit', buffs: [{ id: 'field' }] }],
    });

    const self = evaluateRotation([support, dps], rotation(0), enemy).totalDamage;
    const ally = evaluateRotation([support, dps], rotation(1), enemy).totalDamage;

    expect(ally).toBeCloseTo(self * 2, 6);
  });
});
