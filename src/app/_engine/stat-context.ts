import {
  AnyReaction,
  AttackType,
  Buff,
  Element,
  HitFilter,
  Modifier,
  Scaling,
  StatKey,
} from './types';

/** A buff switched on for a row, with the member that owns it */
export type ActiveBuff = { buff: Buff; owner: number; stacks: number };

/** The hit stats are resolved for, filters in modifiers are matched against it */
export type HitContext = {
  element: Element;
  attackType: AttackType;
  tags: string[];
  reaction: AnyReaction | 'none';
};

/** A team member index, or the enemy for debuffs */
export type Owner = number | 'enemy';

/**
 * Resolves stats for one set of active buffs and (optionally) one hit.
 * Values are computed lazily and memoized, so scalings can depend on other stats
 * (for example ATK gained from max HP) in any order. A circular dependency throws.
 */
export class StatContext {
  private readonly memo = new Map<string, number>();
  private readonly resolving = new Set<string>();

  constructor(
    private readonly active: ActiveBuff[],
    private readonly hit?: HitContext
  ) {}

  stat(owner: Owner, key: StatKey): number {
    const memoKey = `${owner}:${key}`;
    const cached = this.memo.get(memoKey);
    if (cached !== undefined) {
      return cached;
    }
    if (this.resolving.has(memoKey)) {
      throw new Error(`Circular stat dependency while resolving ${key} of ${owner}`);
    }
    this.resolving.add(memoKey);
    const value = this.compute(owner, key);
    this.resolving.delete(memoKey);
    this.memo.set(memoKey, value);
    return value;
  }

  /** Infusion of a member, the first active buff that has one wins */
  infusion(member: number): Element | undefined {
    return this.active.find((a) => a.buff.infusion && this.appliesTo(a, member))?.buff.infusion;
  }

  private compute(owner: Owner, key: StatKey): number {
    switch (key) {
      case 'hp':
        return (
          this.stat(owner, 'baseHp') * (1 + this.stat(owner, 'hpPct')) + this.stat(owner, 'hpFlat')
        );
      case 'atk':
        return (
          this.stat(owner, 'baseAtk') * (1 + this.stat(owner, 'atkPct')) +
          this.stat(owner, 'atkFlat')
        );
      case 'def':
        return (
          this.stat(owner, 'baseDef') * (1 + this.stat(owner, 'defPct')) +
          this.stat(owner, 'defFlat')
        );
      default:
        return this.sum(owner, key);
    }
  }

  private sum(owner: Owner, key: StatKey): number {
    let total = 0;
    for (const active of this.active) {
      if (!this.appliesTo(active, owner)) {
        continue;
      }
      for (const modifier of active.buff.modifiers) {
        if (modifier.stat === key && this.matches(modifier.filter)) {
          total += this.value(modifier, active) * active.stacks;
        }
      }
    }
    return total;
  }

  private appliesTo(active: ActiveBuff, owner: Owner): boolean {
    if (owner === 'enemy') {
      return active.buff.target === 'enemy';
    }
    switch (active.buff.target) {
      case 'self':
        return active.owner === owner;
      case 'allies':
        return active.owner !== owner;
      case 'team':
        return true;
      default:
        return false;
    }
  }

  private value(modifier: Modifier, active: ActiveBuff): number {
    if (typeof modifier.value === 'number') {
      return modifier.value;
    }
    return this.scaled(modifier.value, active.owner);
  }

  private scaled(scaling: Scaling, source: number): number {
    const value = scaling.ratio * this.stat(source, scaling.stat);
    const cap = scaling.cap;
    if (cap === undefined) {
      return value;
    }
    const limit = typeof cap === 'number' ? cap : cap.ratio * this.stat(source, cap.stat);
    return Math.min(value, limit);
  }

  private matches(filter?: HitFilter): boolean {
    if (!filter) {
      return true;
    }
    const hit = this.hit;
    if (!hit) {
      return false;
    }
    return (
      (!filter.elements || filter.elements.includes(hit.element)) &&
      (!filter.attackTypes || filter.attackTypes.includes(hit.attackType)) &&
      (!filter.reactions || (hit.reaction !== 'none' && filter.reactions.includes(hit.reaction))) &&
      (!filter.tags || filter.tags.some((tag) => hit.tags.includes(tag)))
    );
  }
}
