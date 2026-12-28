/**
 * The elemental auras on the enemy, in durability (25 is 1U). Each member has their own share,
 * which decides who contributes to a Lunar reaction.
 *
 * Gauge and decay rules ported from gcsim (https://github.com/genshinsim/gcsim), pkg/reactable
 * at commit f9fe5f2d. Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later. Rewritten in
 * TypeScript, see THIRD_PARTY_NOTICES.md.
 */

export const UNIT = 25;
const ZERO = 1e-9;
/** Freeze decays faster the longer it lasts, and slows down again once it is gone */
const FREEZE_RAMP = 2.5 / (60 * 60);
const FREEZE_DECAY = 10 / 60;
const BURNING = 2 * UNIT;

export type AuraKey =
  | 'pyro'
  | 'hydro'
  | 'electro'
  | 'cryo'
  | 'dendro'
  | 'quicken'
  | 'frozen'
  | 'burning'
  | 'burningFuel';

/** Which auras a reaction consumes when it consumes an element */
const KEYS_OF = {
  pyro: ['pyro', 'burning'],
  hydro: ['hydro'],
  electro: ['electro'],
  cryo: ['cryo'],
  dendro: ['dendro', 'burningFuel'],
  quicken: ['quicken'],
  frozen: ['frozen'],
} satisfies Record<string, AuraKey[]>;

export type AuraElement = keyof typeof KEYS_OF;

const KEYS: AuraKey[] = [
  'pyro',
  'hydro',
  'electro',
  'cryo',
  'dendro',
  'quicken',
  'frozen',
  'burning',
  'burningFuel',
];

export class Aura {
  private readonly durability: Record<AuraKey, number[]>;
  private readonly decay: Record<AuraKey, number>;

  constructor(members: number) {
    this.durability = Object.fromEntries(
      KEYS.map((key) => [key, new Array<number>(members).fill(0)])
    ) as Record<AuraKey, number[]>;
    this.decay = Object.fromEntries(KEYS.map((key) => [key, 0])) as Record<AuraKey, number>;
    this.decay.frozen = FREEZE_DECAY;
  }

  get(key: AuraKey): number {
    return Math.max(...this.durability[key]);
  }

  has(...keys: AuraKey[]): boolean {
    return keys.some((key) => this.get(key) > ZERO);
  }

  /** Members with a share in the aura */
  sources(key: AuraKey): number[] {
    return this.durability[key].flatMap((value, member) => (value > ZERO ? [member] : []));
  }

  /**
   * An element that did not react stays on the enemy: 80% of its gauge, lasting 7 + 2.5 per unit
   * seconds. A stronger one tops up a weaker one without changing how fast it decays, only Pyro
   * takes the new decay rate
   */
  attach(key: 'pyro' | 'hydro' | 'electro' | 'cryo' | 'dendro', dur: number, member: number): void {
    const amount = 0.8 * dur;
    const length = 6 * dur + 420;
    if (key === 'pyro') {
      this.refresh(key, amount, length, member);
    } else if (this.has(key)) {
      this.durability[key][member] = Math.max(this.durability[key][member], amount);
    } else {
      this.durability[key][member] = amount;
      this.decay[key] = amount / length;
    }
  }

  /** Replaces the aura and its decay rate when the new one is at least as strong */
  refresh(key: AuraKey, amount: number, length: number, member: number): void {
    if (amount < this.get(key)) {
      return;
    }
    this.durability[key][member] = amount;
    this.decay[key] = amount / length;
  }

  freeze(amount: number, members: number[]): void {
    for (const member of members) {
      this.durability.frozen[member] = Math.max(this.durability.frozen[member], amount);
    }
  }

  burn(fuel: number, member: number): void {
    this.remove('burningFuel');
    this.durability.burningFuel[member] = fuel;
    this.decay.burningFuel = Math.max(fuel / (6 * fuel + 420), FREEZE_DECAY);
  }

  ignite(member: number): void {
    this.remove('burning');
    this.durability.burning[member] = BURNING;
  }

  reduceKey(key: AuraKey, amount: number): void {
    const values = this.durability[key];
    values.forEach((value, member) => (values[member] = value - Math.min(amount, value)));
  }

  /**
   * A reaction consumes `factor` times the gauge of the element that triggers it, from every aura
   * of `element`. Returns how much of the trigger was used up
   */
  reduce(element: AuraElement, dur: number, factor: number): number {
    let reduced = 0;
    for (const key of KEYS_OF[element] as AuraKey[]) {
      const amount = Math.min(dur * factor, this.get(key));
      if (amount > ZERO) {
        this.reduceKey(key, amount);
        reduced = Math.max(reduced, amount);
      }
    }
    return reduced / factor;
  }

  remove(key: AuraKey): void {
    this.durability[key].fill(0);
  }

  /** One frame passes */
  tick(): void {
    for (const key of ['pyro', 'hydro', 'electro', 'cryo', 'burningFuel'] as const) {
      this.reduceKey(key, this.decay[key]);
    }
    // burning ends when its fuel runs out, and takes the Dendro with it
    if (this.has('burning') && !this.has('burningFuel')) {
      this.remove('burning');
      this.remove('dendro');
      this.remove('quicken');
    }
    for (const key of ['dendro', 'quicken'] as const) {
      let rate = this.decay[key];
      if (this.has('burningFuel')) {
        const fuel = this.decay.burningFuel;
        rate = key === 'dendro' ? Math.max(fuel, rate * 2) : fuel;
      }
      this.reduceKey(key, rate);
    }
    if (this.has('frozen')) {
      this.decay.frozen += FREEZE_RAMP;
      this.reduceKey('frozen', this.decay.frozen);
    } else if (this.decay.frozen > FREEZE_DECAY) {
      this.decay.frozen = Math.max(this.decay.frozen - 2 * FREEZE_RAMP, FREEZE_DECAY);
    }
  }

  /** The auras that are on, in units, for logs */
  describe(): string {
    return KEYS.filter((key) => this.has(key))
      .map((key) => `${key} ${(this.get(key) / UNIT).toFixed(2)}U`)
      .join(', ');
  }
}
