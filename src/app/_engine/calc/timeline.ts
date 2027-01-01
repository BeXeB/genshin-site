/**
 * Runs the action list: swaps, casts, effects, pending hits and listeners, in frame order. It does
 * no damage math, the damage layer plugs into the hooks.
 */
import {
  AbilityAction,
  AbilityDef,
  ActiveEffect,
  AttackType,
  CharacterDef,
  EffectDef,
  EffectTarget,
  Element,
  Frame,
  GameEvent,
  GameState,
  HitDef,
  ListenerContext,
  Modifier,
  PassiveDef,
  PendingEvent,
  PendingHit,
  Reaction,
  ReactionAction,
  Setup,
} from './types';

export type EndReason = 'expired' | 'charges' | 'removed';

type AppliedEffect = { effectId: string; source: number; stacks: number };

/** What happened, in order */
export type LogEntry = { frame: Frame } & (
  | { type: 'swap'; from: number; to: number }
  | { type: 'ability'; member: number; ability: string }
  | {
      type: 'hit';
      member: number;
      label: string;
      reaction?: Reaction;
      /** Effects that change this hit */
      effects: string[];
    }
  /** Swapped out before it landed */
  | { type: 'hitLost'; member: number; label: string }
  | { type: 'reaction'; reaction: Reaction; contributors: number[] }
  | ({ type: 'effectStart' } & AppliedEffect)
  | ({ type: 'effectRefresh' } & AppliedEffect)
  | { type: 'effectEnd'; effectId: string; source: number; reason: EndReason }
  | { type: 'chargeUsed'; effectId: string; source: number; left: number }
);

export type TimelineHooks = {
  /** A hit lands. `state` holds the effects active for it */
  hit?(hit: PendingHit, state: Readonly<GameState>): void;
  /** A reaction listed as an action */
  reaction?(action: ReactionAction, state: Readonly<GameState>): void;
  /** An effect is applied, returns the values of its snapshot modifiers */
  snapshot?(
    effect: EffectDef,
    source: number,
    state: Readonly<GameState>
  ): (number | undefined)[] | undefined;
};

export type TimelineResult = { log: LogEntry[]; warnings: string[]; state: GameState };

/** The parts of a hit that modifiers can filter on */
export type HitInfo = {
  element: Element;
  attackType: AttackType;
  reaction?: Reaction;
  tag?: string;
};

/** Whether an effect of `source` counts for `member`. Enemy debuffs count for everyone's hits */
export function appliesTo(
  target: EffectTarget,
  source: number,
  member: number,
  activeMember: number
): boolean {
  switch (target) {
    case 'self':
      return source === member;
    case 'others':
      return source !== member;
    case 'onField':
      return activeMember === member;
    case 'offField':
      return source === member && activeMember !== member;
    case 'team':
    case 'enemy':
      return true;
  }
}

export function matchesHit(only: Modifier['only'], hit: HitInfo): boolean {
  return (
    !only ||
    ((!only.elements || only.elements.includes(hit.element)) &&
      (!only.attackTypes || only.attackTypes.includes(hit.attackType)) &&
      (!only.reactions || (!!hit.reaction && only.reactions.includes(hit.reaction))) &&
      (!only.tags || (!!hit.tag && only.tags.includes(hit.tag))))
  );
}

/** The active effects that change a hit of `member` */
export function effectsOnHit(
  defs: CharacterDef[],
  state: Readonly<GameState>,
  member: number,
  hit: HitInfo
): ActiveEffect[] {
  return state.effects.filter((effect) => {
    const def = defs[effect.source].effects.find((e) => e.id === effect.effectId)!;
    return (
      appliesTo(def.appliesTo, effect.source, member, state.activeMember) &&
      def.modifiers.some((modifier) => matchesHit(modifier.only, hit))
    );
  });
}

/** One member's character, weapon and artifact set definitions together */
export function combineDefs(character: CharacterDef, ...passives: PassiveDef[]): CharacterDef {
  const all = [character, ...passives];
  return {
    abilities: character.abilities,
    effects: all.flatMap((def) => def.effects),
    permanent: all.flatMap((def) => def.permanent ?? []),
    listeners: all.flatMap((def) => def.listeners ?? []),
  };
}

class Timeline {
  private readonly state: GameState;
  private readonly log: LogEntry[] = [];
  private readonly warnings: string[] = [];
  private lastCast?: { def: AbilityDef; frame: Frame };

  constructor(
    private readonly defs: CharacterDef[],
    private readonly hooks: TimelineHooks
  ) {
    this.state = {
      frame: 0,
      activeMember: 0,
      effects: [],
      pending: [],
      members: defs.map(() => ({ counters: {}, cooldowns: {} })),
    };
  }

  run(setup: Setup): TimelineResult {
    this.defs.forEach((def, member) => def.permanent?.forEach((id) => this.apply(member, id)));

    setup.actions.forEach((action, index) => {
      this.advance(action.frame);
      if (action.type === 'swap') {
        this.swap(action.member, index);
      } else if (action.type === 'ability') {
        this.cast(action, index);
      } else {
        this.react(action);
      }
      // hits and effects without a delay happen before the next action
      this.advance(action.frame);
    });
    this.advance(setup.duration - 1);

    const late = this.state.pending.filter((event) => 'hit' in event).length;
    if (late) {
      this.warnings.push(`Hits after the duration, not counted: ${late}`);
    }
    return { log: this.log, warnings: this.warnings, state: this.state };
  }

  private advance(until: Frame): void {
    for (;;) {
      const expiring = this.state.effects.reduce<ActiveEffect | undefined>(
        (first, effect) => (!first || effect.end < first.end ? effect : first),
        undefined
      );
      const expiry = expiring?.end ?? Infinity;
      const next = this.state.pending[0]?.frame ?? Infinity;
      const frame = Math.min(expiry, next);
      if (frame > until) {
        break;
      }
      this.state.frame = frame;
      // an effect is already gone on its end frame
      if (expiry <= next) {
        this.end(expiring!, 'expired');
      } else {
        this.process(this.state.pending.shift()!);
      }
    }
    this.state.frame = until;
  }

  /** Keeps the queue sorted by frame, events of the same frame in the order they were queued */
  private queue(event: PendingEvent): void {
    const later = this.state.pending.findIndex((other) => other.frame > event.frame);
    this.state.pending.splice(later < 0 ? this.state.pending.length : later, 0, event);
  }

  private process(event: PendingEvent): void {
    if (!('hit' in event)) {
      if ('run' in event) {
        event.run(this.context(event.member));
      } else if ('reaction' in event) {
        this.react(event.reaction);
      } else {
        this.apply(event.member, event.effectId);
      }
      return;
    }
    const { member, hit, label, reaction } = event;
    const { frame } = this.state;
    if (hit.onFieldOnly && member !== this.state.activeMember) {
      this.log.push({ frame, type: 'hitLost', member, label });
      return;
    }
    if (reaction) {
      this.emit({ type: 'reaction', reaction, contributors: [member], element: hit.element });
    }
    this.emit({ type: 'hit', member, hit, reaction });

    const info: HitInfo = {
      element: hit.element,
      attackType: hit.attackType,
      reaction: hit.direct ?? reaction,
      tag: hit.tag,
    };
    const affecting = effectsOnHit(this.defs, this.state, member, info);
    this.log.push({
      frame,
      type: 'hit',
      member,
      label,
      reaction,
      effects: affecting.map((effect) => effect.effectId),
    });
    this.hooks.hit?.(event, this.state);
    this.useCharges(affecting, member);
    this.emit({ type: 'damage', member, hit, reaction });
  }

  private definition(source: number, effectId: string): EffectDef {
    const def = this.defs[source].effects.find((effect) => effect.id === effectId);
    if (!def) {
      throw new Error(`Member ${source} has no effect ${effectId}`);
    }
    return def;
  }

  private isActive(effectId: string, member: number): boolean {
    return this.state.effects.some(
      (effect) =>
        effect.effectId === effectId &&
        appliesTo(
          this.definition(effect.source, effectId).appliesTo,
          effect.source,
          member,
          this.state.activeMember
        )
    );
  }

  private apply(source: number, effectId: string, stacks?: number): void {
    const def = this.definition(source, effectId);
    const { frame } = this.state;
    const end = def.duration === undefined ? Infinity : frame + def.duration;
    // every member has their own copy of a self effect, the others are shared by id
    const personal = def.appliesTo === 'self' || def.appliesTo === 'offField';
    let effect = this.state.effects.find(
      (e) => e.effectId === effectId && (!personal || e.source === source)
    );
    const refresh = !!effect;
    if (effect) {
      this.dropHits(effect);
      effect.stacks = stacks ?? Math.min(effect.stacks + 1, def.maxStacks ?? 1);
      Object.assign(effect, { source, end, chargesLeft: def.charges });
    } else {
      effect = {
        effectId,
        source,
        start: frame,
        end,
        stacks: stacks ?? 1,
        chargesLeft: def.charges,
      };
      // a recast replaces the hits still pending from an earlier copy that ran out
      this.dropHits(effect);
      this.state.effects.push(effect);
    }
    effect.snapshot = this.hooks.snapshot?.(def, source, this.state);
    this.log.push({
      frame,
      type: refresh ? 'effectRefresh' : 'effectStart',
      effectId,
      source,
      stacks: effect.stacks,
    });
    def.hits?.forEach((hit, index) =>
      this.queue({
        frame: frame + hit.offset,
        member: source,
        hit,
        label: hitLabel(effectId, index, def.hits!),
        effectId,
      })
    );
  }

  private end(effect: ActiveEffect, reason: EndReason): void {
    const { effectId, source } = effect;
    this.state.effects.splice(this.state.effects.indexOf(effect), 1);
    // an effect running out keeps its last hits
    if (reason !== 'expired') {
      this.dropHits(effect);
    }
    this.log.push({ frame: this.state.frame, type: 'effectEnd', effectId, source, reason });
    this.emit({ type: 'effectEnd', effectId, source });
  }

  private dropHits({ effectId, source }: ActiveEffect): void {
    this.state.pending = this.state.pending.filter(
      (event) => !('hit' in event && event.effectId === effectId && event.member === source)
    );
  }

  // every charge is spent before any listener runs, so an effect ending early can't change the others
  private useCharges(effects: ActiveEffect[], member: number): void {
    const used = effects.filter(
      (effect) => effect.chargesLeft !== undefined && this.state.effects.includes(effect)
    );
    used.forEach((effect) => (effect.chargesLeft! -= 1));
    used.forEach((effect) => {
      // a listener may have removed it already
      if (!this.state.effects.includes(effect)) {
        return;
      }
      const { effectId, source } = effect;
      const left = effect.chargesLeft!;
      this.log.push({ frame: this.state.frame, type: 'chargeUsed', effectId, source, left });
      this.emit({ type: 'chargeUsed', effectId, source, member });
      if (left === 0 && this.state.effects.includes(effect)) {
        this.end(effect, 'charges');
      }
    });
  }

  private context(owner: number): ListenerContext {
    const memory = this.state.members[owner];
    const own = (effectId: string) =>
      this.state.effects.find((e) => e.effectId === effectId && e.source === owner);
    return {
      owner,
      state: this.state,
      apply: (effectId, stacks) => this.apply(owner, effectId, stacks),
      remove: (effectId) => {
        const effect = own(effectId);
        if (effect) {
          this.end(effect, 'removed');
        }
      },
      extend: (effectId, duration) => {
        const effect = own(effectId);
        if (effect) {
          effect.end += duration;
        }
      },
      isActive: (effectId) => !!own(effectId),
      queueHit: (hit, delay, label) =>
        this.queue({ frame: this.state.frame + delay, member: owner, hit, label }),
      queueReaction: (reaction, contributors, delay) => {
        const frame = this.state.frame + delay;
        this.queue({ frame, reaction: { frame, type: 'reaction', reaction, contributors } });
      },
      // at least a frame later, so a repeating task cannot loop forever
      later: (delay, run) =>
        this.queue({ frame: this.state.frame + Math.max(delay, 1), member: owner, run }),
      count: (key, amount = 1) => (memory.counters[key] = (memory.counters[key] ?? 0) + amount),
      resetCount: (key) => (memory.counters[key] = 0),
      offCooldown: (key, duration) => {
        if ((memory.cooldowns[key] ?? 0) > this.state.frame) {
          return false;
        }
        memory.cooldowns[key] = this.state.frame + duration;
        return true;
      },
      warn: (message) => this.warnings.push(`frame ${this.state.frame}: ${message}`),
    };
  }

  private emit(event: GameEvent): void {
    this.defs.forEach((def, owner) => {
      for (const listener of def.listeners ?? []) {
        if (listener.on === event.type) {
          (listener.run as (e: GameEvent, context: ListenerContext) => void)(
            event,
            this.context(owner)
          );
        }
      }
    });
  }

  private checkTiming(next: string, index: number): void {
    const frames = this.lastCast?.def.frames;
    if (!frames) {
      return;
    }
    const needed = frames[next] ?? frames.default;
    const passed = this.state.frame - this.lastCast!.frame;
    if (passed < needed) {
      this.warnings.push(
        `actions[${index}]: ${next} comes ${passed} frames after ${this.lastCast!.def.id}, ` +
          `which needs ${needed}`
      );
    }
  }

  private swap(to: number, index: number): void {
    const from = this.state.activeMember;
    if (from === to) {
      return;
    }
    this.checkTiming('swap', index);
    this.lastCast = undefined;
    this.state.activeMember = to;
    this.log.push({ frame: this.state.frame, type: 'swap', from, to });
    this.state.pending = this.state.pending.filter((event) => {
      const lost = 'hit' in event && event.member === from && event.hit.onFieldOnly;
      if (lost) {
        this.log.push({
          frame: this.state.frame,
          type: 'hitLost',
          member: from,
          label: event.label,
        });
      }
      return !lost;
    });
    this.emit({ type: 'swap', from, to });
  }

  private cast(action: AbilityAction, index: number): void {
    const { member, ability, reactions } = action;
    const versions = this.defs[member].abilities.filter((a) => a.id === ability);
    const def =
      versions.find((a) => a.requires && this.isActive(a.requires, member)) ??
      versions.find((a) => !a.requires);
    if (!def) {
      throw new Error(`actions[${index}]: member ${member} cannot use '${ability}' now`);
    }
    if (reactions && reactions.length > def.hits.length) {
      throw new Error(`actions[${index}]: ${ability} only has ${def.hits.length} hits`);
    }
    const { frame } = this.state;
    this.checkTiming(ability, index);
    this.lastCast = { def, frame };
    this.log.push({ frame, type: 'ability', member, ability });
    // effects first, so an effect and a hit on the same frame work together
    for (const { offset, effectId } of def.effects) {
      this.queue({ frame: frame + offset, member, effectId });
    }
    def.hits.forEach((hit: HitDef, i) =>
      this.queue({
        frame: frame + hit.offset,
        member,
        hit,
        label: hitLabel(ability, i, def.hits),
        reaction: reactions?.[i] ?? undefined,
      })
    );
    this.emit({ type: 'ability', member, ability });
  }

  private react(action: ReactionAction): void {
    const { reaction, contributors, element } = action;
    this.log.push({ frame: this.state.frame, type: 'reaction', reaction, contributors });
    this.emit({ type: 'reaction', reaction, contributors, element });
    this.hooks.reaction?.(action, this.state);
  }
}

function hitLabel(name: string, index: number, hits: HitDef[]): string {
  return hits.length > 1 ? `${name} #${index + 1}` : name;
}

/**
 * `defs` has one entry per team member. Expects actions that passed `validateActions`; reactions
 * listed as actions do not use charges.
 */
export function runTimeline(
  setup: Setup,
  defs: CharacterDef[],
  hooks: TimelineHooks = {}
): TimelineResult {
  return new Timeline(defs, hooks).run(setup);
}
