/** Resolves a member's or the enemy's stats from the builds and the active effects */
import { appliesTo, conditionHolds, HitInfo, matchesHit } from '../combat/timeline';
import { ActiveEffect, CharacterDef, EffectTarget, Modifier, Stat } from '../types';

/** Modifiers that are on, with the member they come from */
export type StatSource = {
  owner: number;
  target: EffectTarget;
  modifiers: Modifier[];
  stacks: number;
  snapshot?: (number | undefined)[];
  /** Set for a per-holder copy, which only counts for that member */
  holder?: number;
};

/** `builds` are the always-on stats of each member, `effects` the active ones */
export function statSources(
  builds: Modifier[][],
  defs: CharacterDef[],
  effects: ActiveEffect[]
): StatSource[] {
  return [
    ...builds.map((modifiers, owner): StatSource => ({
      owner,
      target: 'self',
      modifiers,
      stacks: 1,
    })),
    ...effects.flatMap((effect): StatSource[] => {
      const def = defs[effect.source].effects.find((e) => e.id === effect.effectId)!;
      return conditionHolds(def, effects)
        ? [
            {
              owner: effect.source,
              target: def.appliesTo,
              modifiers: def.modifiers,
              stacks: effect.stacks,
              snapshot: effect.snapshot,
              holder: effect.holder,
            },
          ]
        : [];
    }),
  ];
}

/**
 * Stats for one moment and (optionally) one hit, which the `only` filters are matched against.
 * Values are computed when asked for, so scalings can depend on other stats in any order.
 */
export class StatResolver {
  private readonly memo = new Map<string, number>();
  private readonly resolving = new Set<string>();

  constructor(
    private readonly sources: StatSource[],
    private readonly activeMember: number,
    private readonly hit?: HitInfo
  ) {}

  stat(owner: number | 'enemy', key: Stat): number {
    const id = `${owner}:${key}`;
    const known = this.memo.get(id);
    if (known !== undefined) {
      return known;
    }
    if (this.resolving.has(id)) {
      throw new Error(`Circular stat dependency while resolving ${key} of ${owner}`);
    }
    this.resolving.add(id);
    const value = this.compute(owner, key);
    this.resolving.delete(id);
    this.memo.set(id, value);
    return value;
  }

  /** The current value of a modifier that comes from `source`, ignoring snapshots */
  value(modifier: Modifier, source: number): number {
    if (typeof modifier.value === 'number') {
      return modifier.value;
    }
    const { fromStat, ratio, cap } = modifier.value;
    return Math.min(ratio * this.stat(source, fromStat), cap ?? Infinity);
  }

  private compute(owner: number | 'enemy', key: Stat): number {
    const total = (base: Stat, percent: Stat, flat: Stat) =>
      this.stat(owner, base) * (1 + this.stat(owner, percent)) + this.stat(owner, flat);
    switch (key) {
      case 'hp':
        return total('baseHp', 'hpPct', 'hpFlat');
      case 'atk':
        return total('baseAtk', 'atkPct', 'atkFlat');
      case 'def':
        return total('baseDef', 'defPct', 'defFlat');
      default:
        return this.sum(owner, key);
    }
  }

  private sum(owner: number | 'enemy', key: Stat): number {
    let total = 0;
    for (const source of this.sources) {
      const counts =
        owner === 'enemy'
          ? source.target === 'enemy'
          : source.target !== 'enemy' &&
            (source.holder === undefined || source.holder === owner) &&
            appliesTo(source.target, source.owner, owner, this.activeMember);
      if (!counts) {
        continue;
      }
      source.modifiers.forEach((modifier, index) => {
        const applies =
          modifier.stat === key &&
          (!modifier.only || (!!this.hit && matchesHit(modifier.only, this.hit)));
        if (applies) {
          const snapshot = modifier.snapshot ? source.snapshot?.[index] : undefined;
          total += (snapshot ?? this.value(modifier, source.owner)) * source.stacks;
        }
      });
    }
    return total;
  }
}
