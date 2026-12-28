/**
 * Internal cooldowns, per attacker and tag. The group gives the share of each hit since the timer
 * started and when it starts over. Applying elements and dealing reaction damage count separately.
 *
 * Adapted from gcsim (https://github.com/genshinsim/gcsim), pkg/target/icd.go at commit f9fe5f2d.
 * Copyright (c) 2021 The gcsim contributors, AGPL-3.0-or-later, see THIRD_PARTY_NOTICES.md.
 */
import { Frame, IcdGroup } from '../types';

export class Icd {
  private readonly timers = new Map<string, { start: Frame; hits: number }>();

  constructor(private readonly groups: Record<string, IcdGroup>) {}

  /** The share of the next hit, `key` is the attacker and tag */
  share(kind: 'element' | 'damage', key: string, group: string, frame: Frame): number {
    const rules = this.groups[group];
    if (!rules) {
      throw new Error(`Unknown ICD group ${group}`);
    }
    const id = `${kind}:${key}:${group}`;
    let timer = this.timers.get(id);
    // the timer resets a frame early, as in gcsim
    if (!timer || frame - timer.start >= Math.round(rules.reset * 60) - 1) {
      timer = { start: frame, hits: 0 };
      this.timers.set(id, timer);
    }
    const sequence = rules[kind];
    return sequence[Math.min(timer.hits++, sequence.length - 1)];
  }
}
