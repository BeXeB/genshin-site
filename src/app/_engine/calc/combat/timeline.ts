/**
 * Runs the action list: swaps, casts, effects, pending hits and listeners, in frame order. Hits
 * apply elements to the enemy, which causes the reactions, and particles fill energy. It does no
 * damage math, the damage layer plugs into the hooks.
 *
 * Particle values, the off-field penalty and hitlag from gcsim
 * (https://github.com/genshinsim/gcsim), pkg/core/player/character/energy.go and hitlag.go,
 * pkg/core/combat/attack.go and pkg/enemy at commit f9fe5f2d, AGPL-3.0-or-later.
 */
import { Icd } from './icd';
import { MOONDRIFTS, REACTION_EFFECTS, ReactionHost, Reactions, SHIELD } from './reactions';
import { attackSpeedFrames } from '../stats/formulas';
import {
  AbilityAction,
  AbilityDef,
  ActiveEffect,
  AttackType,
  CharacterDef,
  DashAction,
  EffectDef,
  EffectTarget,
  Element,
  Frame,
  GameEvent,
  GameState,
  HitDef,
  HitReaction,
  IcdGroup,
  ListenerContext,
  Modifier,
  ParticleElement,
  PassiveDef,
  PendingEvent,
  PendingHit,
  PendingReaction,
  Reaction,
  ReactionHit,
  Setup,
} from '../types';

export type EndReason = 'expired' | 'charges' | 'removed';

type AppliedEffect = { effectId: string; source: number; stacks: number };

/** What happened, in order */
export type LogEntry = { frame: Frame } & (
  | { type: 'swap'; from: number; to: number }
  | { type: 'ability'; member: number; ability: string }
  | { type: 'dash'; member: number }
  | {
      type: 'hit';
      member: number;
      label: string;
      reaction?: Reaction;
      /** Effects that change this hit */
      effects: string[];
      /** Elements left on the enemy */
      aura: string;
    }
  /** Swapped out before it landed */
  | { type: 'hitLost'; member: number; label: string }
  | { type: 'reaction'; reaction: Reaction; contributors: number[] }
  | { type: 'harmony'; contributors: number[] }
  /** Particles or flat energy, `energy` is what the member holds after it */
  | { type: 'energy'; member: number; amount: number; energy: number }
  | ({ type: 'effectStart' } & AppliedEffect)
  | ({ type: 'effectRefresh' } & AppliedEffect)
  | { type: 'effectEnd'; effectId: string; source: number; reason: EndReason }
  | { type: 'chargeUsed'; effectId: string; source: number; left: number }
);

export type TimelineHooks = {
  /**
   * A hit lands. `state` holds the effects active for it. Returns its CRIT chance, 1 without it
   */
  hit?(
    hit: PendingHit,
    reaction: HitReaction | undefined,
    state: Readonly<GameState>
  ): number | void;
  /** Reaction damage lands. Returns its CRIT chance, 0 without it */
  reaction?(hit: ReactionHit, state: Readonly<GameState>): number | void;
  /** An effect is applied, returns the values of its snapshot modifiers */
  snapshot?(
    effect: EffectDef,
    source: number,
    state: Readonly<GameState>
  ): (number | undefined)[] | undefined;
  /** The member's Energy Recharge, 1 is 100% */
  recharge?(member: number, state: Readonly<GameState>): number;
  /** The member's attack speed bonus, 0.6 is +60%. Shortens their normal attacks' cancel frames */
  attackSpeed?(member: number, state: Readonly<GameState>): number;
  /** A frame has passed, before anything happens on the new one */
  frame?(state: Readonly<GameState>): void;
};

/** Frames until particles reach the team, as gcsim has it */
const PARTICLE_DELAY = 100;

/** Extra frames of hit halt on hits that the defense can halt, 0.06s */
const DEFENSE_HALT = 3.6;

/** Dash cooldown, and the longer one a dash during it locks out the next dash for, 0.8s and 1.5s */
const DASH_COOLDOWN = 48;
const DASH_LOCKOUT_COOLDOWN = 90;
/** Frames until the next action after a dash, gcsim's length for the default body */
const DASH_LENGTH = 20;

export type TimelineResult = {
  log: LogEntry[];
  warnings: string[];
  state: GameState;
  /** The damage window: `Setup.duration`, or derived from the actions without it */
  duration: Frame;
};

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

/** Whether the `while` condition of an effect holds, given the effects on the field */
export function conditionHolds(def: EffectDef, effects: readonly ActiveEffect[]): boolean {
  if (!def.while) {
    return true;
  }
  const ids = Array.isArray(def.while) ? def.while : [def.while];
  return effects.some((effect) => ids.includes(effect.effectId));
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
      conditionHolds(def, state.effects) &&
      (effect.holder === undefined || effect.holder === member) &&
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
    enables: character.enables,
    element: character.element,
    effects: all.flatMap((def) => def.effects),
    permanent: all.flatMap((def) => def.permanent ?? []),
    listeners: all.flatMap((def) => def.listeners ?? []),
  };
}

/** Adds the effects reactions put up, so any member can be their source */
export function withReactionEffects(defs: CharacterDef[]): CharacterDef[] {
  return defs.map((def) => ({
    ...def,
    effects: [
      ...def.effects,
      ...REACTION_EFFECTS.filter((effect) => !def.effects.some((e) => e.id === effect.id)),
    ],
  }));
}

class Timeline {
  private readonly state: GameState;
  private readonly log: LogEntry[] = [];
  private readonly warnings: string[] = [];
  private readonly reactions: Reactions;
  private readonly icd: Icd;
  /** The most energy each member can hold, the cost of their burst */
  private readonly maxEnergy: number[];
  /** The last frame that counts. Events after it stay pending, so they are reported as late */
  private horizon: Frame = Infinity;
  /** `delay` is the hitlag since the cast, which holds back its cancel frames */
  private lastCast?: {
    frames: AbilityDef['frames'];
    without?: AbilityDef['framesWithout'];
    frame: Frame;
    member: number;
    delay: number;
  };
  /** The queued hits of the last ability cast, whose landing ends a derived damage window */
  private lastHits: PendingEvent[] = [];
  /** The frame of the last hit or reaction processed, which a derived damage window must include */
  private lastDamage: Frame = 0;
  /** The frame the last action that went through started, which a derived window must include */
  private lastAction: Frame = -1;
  /** A hit of the last cast is being processed */
  private landing = false;

  constructor(
    private readonly defs: CharacterDef[],
    private readonly hooks: TimelineHooks,
    icdGroups: Record<string, IcdGroup>
  ) {
    const enables = new Set<Reaction>(defs.flatMap((def) => def.enables ?? []));
    this.reactions = new Reactions(this.reactionHost(), enables, defs.length);
    this.icd = new Icd(icdGroups);
    this.maxEnergy = defs.map((def) =>
      Math.max(0, ...def.abilities.map((ability) => ability.energyCost ?? 0))
    );
    this.state = {
      frame: 0,
      activeMember: 0,
      effects: [],
      pending: [],
      members: defs.map(() => ({
        counters: {},
        cooldowns: {},
        chanceCooldowns: {},
        energy: 0,
        received: 0,
        frozenUntil: 0,
        dash: { left: 0, lockout: false },
      })),
      aura: this.reactions.aura,
      enemyFrozenUntil: 0,
    };
  }

  run(setup: Setup): TimelineResult {
    this.horizon = (setup.duration ?? Infinity) - 1;
    this.state.members.forEach((memory, member) => {
      const max = this.maxEnergy[member];
      memory.energy = Math.min(setup.team[member]?.energy ?? max, max);
    });
    this.defs.forEach((def, member) => def.permanent?.forEach((id) => this.apply(member, id)));

    const limit = setup.duration ?? Infinity;
    setup.actions.forEach((action, index) => {
      if (action.type === 'wait') {
        this.advance(this.state.frame + action.frames);
        return;
      }
      if (action.type === 'swap' && action.member === this.state.activeMember) {
        this.lastAction = this.state.frame;
        return;
      }
      const next = action.type === 'ability' ? action.ability : action.type;
      // hits can halt the member, and an effect can end, while the action waits; either can move its start
      let start = this.earliest(next);
      do {
        if (start >= limit) {
          this.warnings.push(`actions[${index}]: starts after the duration, not counted`);
          return;
        }
        this.advance(start);
        start = this.earliest(next);
      } while (start > this.state.frame);
      if (action.type === 'swap') {
        this.swap(action.member);
      } else if (action.type === 'dash') {
        this.dash(action, index);
      } else {
        this.cast(action, index);
      }
      this.lastAction = this.state.frame;
      // hits and effects without a delay happen before the next action
      this.advance(this.state.frame);
    });
    const duration = setup.duration ?? this.endOfActions();
    if (setup.duration !== undefined) {
      this.advance(duration - 1);
      const late = this.state.pending.filter((e) => 'hit' in e || 'reaction' in e).length;
      if (late) {
        this.warnings.push(`Hits after the duration, not counted: ${late}`);
      }
    }
    return { log: this.log, warnings: this.warnings, state: this.state, duration };
  }

  /** Runs on until the last cast's hits have landed. Hitlag can move them, so it re-checks */
  private endOfActions(): Frame {
    while (this.lastHits.some((hit) => this.state.pending.includes(hit))) {
      this.advance(this.state.pending[0].frame);
    }
    // the last damage and the last action count on their own frame, so the window runs one frame past them
    return Math.max(this.state.frame, this.lastDamage + 1, this.lastAction + 1);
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
      // the clock still runs past the duration, but nothing there counts
      if (frame > until || frame > this.horizon) {
        break;
      }
      this.passTime(frame);
      // an effect is already gone on its end frame
      if (expiry <= next) {
        this.end(expiring!, 'expired');
      } else {
        this.process(this.state.pending.shift()!);
      }
    }
    this.passTime(until);
  }

  private passTime(until: Frame): void {
    while (this.state.frame < until) {
      this.state.frame += 1;
      // the dash cooldown only runs for the member on the field
      const { dash } = this.state.members[this.state.activeMember];
      if (dash.left > 0) {
        dash.left -= 1;
      }
      if (this.state.frame > this.state.enemyFrozenUntil) {
        this.reactions.tick();
      }
      this.hooks.frame?.(this.state);
    }
  }

  /** Keeps the queue sorted by frame, events of the same frame in the order they were queued */
  private queue(event: PendingEvent): void {
    const later = this.state.pending.findIndex((other) => other.frame > event.frame);
    this.state.pending.splice(later < 0 ? this.state.pending.length : later, 0, event);
    // reaction damage from the last cast's hits belongs to it, some lands a few frames later
    if (this.landing && 'reaction' in event) {
      this.lastHits.push(event);
    }
  }

  private process(event: PendingEvent): void {
    if ('hit' in event || 'reaction' in event) {
      this.lastDamage = this.state.frame;
    }
    if ('run' in event) {
      event.run(this.context(event.member));
    } else if ('reaction' in event) {
      this.reactionDamage(event);
    } else if ('hit' in event) {
      this.landing = this.lastHits.includes(event);
      this.hit(event);
      this.landing = false;
    } else {
      this.apply(event.member, event.effectId);
    }
  }

  private hit(event: PendingHit): void {
    const { member, hit, label } = event;
    const { frame } = this.state;
    if (hit.onFieldOnly && member !== this.state.activeMember) {
      this.log.push({ frame, type: 'hitLost', member, label });
      return;
    }
    const gauge = hit.gauge ?? 0;
    const share =
      gauge && hit.icd
        ? this.icd.share('element', `${member}:${hit.icd.tag}`, hit.icd.group, frame)
        : 1;
    const outcome = this.reactions.apply({
      element: hit.element,
      gauge,
      share,
      member,
      blunt: hit.blunt,
    });
    const reaction = hit.direct ? undefined : (outcome.amplify ?? outcome.catalyze);
    this.emit({ type: 'hit', member, hit, reaction });

    const info: HitInfo = {
      element: hit.element,
      attackType: hit.attackType,
      reaction: hit.direct ?? reaction,
      tag: hit.tag,
    };
    const affecting = effectsOnHit(this.defs, this.state, member, info);
    const entry: LogEntry = {
      frame,
      type: 'hit',
      member,
      label,
      reaction,
      effects: affecting.map((effect) => effect.effectId),
      aura: '',
    };
    this.log.push(entry);
    const critRate = this.hooks.hit?.(event, reaction, this.state) ?? 1;
    this.useCharges(affecting, member);
    outcome.attach?.();
    entry.aura = this.reactions.aura.describe();
    // as gcsim, after the reaction listeners but before the damage ones
    this.hitlag(event);
    this.emit({ type: 'damage', member, hit, reaction, critRate });
  }

  /** Halts the enemy and the attacker, which pauses what runs on their clock */
  private hitlag({ member, hit, effectId, headshot }: PendingHit): void {
    if (!hit.hitlag) {
      return;
    }
    const { time, scale, defenseHalt, headshotOnly } = hit.hitlag;
    const duration = time * 60 + (defenseHalt ? DEFENSE_HALT : 0);
    if (duration <= 0) {
      return;
    }
    const { frame } = this.state;
    if (!headshotOnly || headshot) {
      // a shorter halt inside a longer one adds nothing
      const enemyLeft = Math.max(this.state.enemyFrozenUntil - frame, 0);
      const enemyHalt = Math.max(Math.ceil(Math.ceil(duration) * (1 - scale)), enemyLeft);
      this.state.enemyFrozenUntil = frame + enemyHalt;
      this.pauseEnemy(enemyHalt - enemyLeft);
    }

    // effects count as summons, which do not halt their owner; off the field neither does anyone
    if (effectId !== undefined || member !== this.state.activeMember) {
      return;
    }
    const memory = this.state.members[member];
    const left = Math.max(memory.frozenUntil - frame, 0);
    const halt = Math.max(Math.ceil(duration * (1 - scale)), left);
    memory.frozenUntil = frame + halt;
    this.pauseMember(member, halt - left);
  }

  /** Burning ticks run on the enemy's clock, so an enemy halt holds them back like its debuffs */
  private pauseEnemy(frames: number): void {
    this.pauseEffects(frames, (def) => def.appliesTo === 'enemy');
    for (const event of this.state.pending) {
      if ('enemyClock' in event && event.enemyClock) {
        event.frame += frames;
      }
    }
    this.state.pending.sort((a, b) => a.frame - b.frame);
  }

  private pauseMember(member: number, frames: number): void {
    // a per-holder copy is held by its holder's halt, not its source's
    this.pauseEffects(
      frames,
      (def, effect) => def.appliesTo !== 'enemy' && (effect.holder ?? effect.source) === member
    );
    if (this.lastCast?.member === member) {
      this.lastCast.delay += frames;
    }
    // gcsim extends the dash cooldown of the member on the field only
    const { dash } = this.state.members[member];
    if (member === this.state.activeMember && dash.left > 0) {
      dash.left += frames;
    }
    for (const event of this.state.pending) {
      if ('ownClock' in event && event.ownClock && event.member === member) {
        event.frame += frames;
      }
    }
    this.state.pending.sort((a, b) => a.frame - b.frame);

    const { frame } = this.state;
    const { cooldowns, chanceCooldowns } = this.state.members[member];
    for (const [key, ready] of Object.entries(cooldowns)) {
      // ability and resonance cooldowns keep running
      if (ready > frame && !key.startsWith('ability:') && !key.startsWith('elementResonance.')) {
        cooldowns[key] = ready + frames;
      }
    }
    for (const cooldown of Object.values(chanceCooldowns).flat()) {
      if (cooldown.until > frame) {
        cooldown.until += frames;
      }
    }
  }

  private pauseEffects(
    frames: number,
    held: (def: EffectDef, effect: ActiveEffect) => boolean
  ): void {
    for (const effect of this.state.effects) {
      const def = this.definition(effect.source, effect.effectId);
      if (def.hitlag && held(def, effect)) {
        effect.end += frames;
      }
    }
  }

  private reactionDamage({ reaction: hit, options }: PendingReaction): void {
    const { icd, apply, onLand } = options;
    const { frame } = this.state;
    const [member] = hit.contributors;
    const key = `${member}:${icd?.tag}`;
    const wiped = !!icd && !this.icd.share('damage', key, icd.group, frame);
    const outcome = apply
      ? this.reactions.apply({
          ...apply,
          share: icd ? this.icd.share('element', key, icd.group, frame) : 1,
          member,
        })
      : {};
    if (!wiped) {
      this.emit({ type: 'reactionDamage', reaction: hit.reaction, contributors: hit.contributors });
      const chain = outcome.amplify ?? outcome.catalyze;
      const critRate = this.hooks.reaction?.({ ...hit, chain }, this.state) ?? 0;
      this.emit({
        type: 'reactionDamaged',
        member: hit.owner ?? member,
        reaction: hit.reaction,
        critRate,
      });
      onLand?.();
    }
    outcome.attach?.();
  }

  private reactionHost(): ReactionHost {
    const currentFrame = () => this.state.frame;
    return {
      get frame() {
        return currentFrame();
      },
      later: (delay, run, options) =>
        this.queue({
          frame: this.state.frame + delay,
          member: 0,
          run,
          enemyClock: options?.enemyClock,
        }),
      trigger: (reaction, contributors, element) => {
        this.log.push({ frame: this.state.frame, type: 'reaction', reaction, contributors });
        this.emit({ type: 'reaction', reaction, contributors, element });
      },
      harmony: (contributors) => {
        this.log.push({ frame: this.state.frame, type: 'harmony', contributors });
        this.emit({ type: 'harmony', contributors });
      },
      damage: (reaction, delay, options = {}) =>
        this.queue({ frame: this.state.frame + delay, reaction, options }),
      applyEffect: (member, effectId, stacks) => this.apply(member, effectId, stacks),
    };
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
        (effect.holder === undefined || effect.holder === member) &&
        appliesTo(
          this.definition(effect.source, effectId).appliesTo,
          effect.source,
          member,
          this.state.activeMember
        )
    );
  }

  private apply(source: number, effectId: string, stacks?: number, duration?: Frame): void {
    const def = this.definition(source, effectId);
    const { frame } = this.state;
    const length = duration ?? def.duration;
    const end = length === undefined ? Infinity : frame + length;
    // every member has their own copy of a self effect, the others are shared by id
    const personal = def.appliesTo === 'self' || def.appliesTo === 'offField';
    // a team or others effect that halts has its own copy on each holder, each with its own clock
    const holders =
      def.hitlag && (def.appliesTo === 'team' || def.appliesTo === 'others')
        ? this.defs
            .map((_, member) => member)
            .filter((member) => appliesTo(def.appliesTo, source, member, this.state.activeMember))
        : [undefined];
    const copies: ActiveEffect[] = [];
    let refresh = false;
    for (const holder of holders) {
      let effect = this.state.effects.find(
        (e) => e.effectId === effectId && e.holder === holder && (!personal || e.source === source)
      );
      if (effect) {
        refresh = true;
        this.dropHits(effect);
        effect.stacks = stacks ?? Math.min(effect.stacks + 1, def.maxStacks ?? 1);
        // a new shield does not cut a longer one short
        const refreshed = effectId === SHIELD ? Math.max(effect.end, end) : end;
        Object.assign(effect, { source, end: refreshed, chargesLeft: def.charges });
      } else {
        effect = {
          effectId,
          source,
          start: frame,
          end,
          stacks: stacks ?? 1,
          chargesLeft: def.charges,
          holder,
        };
        // a recast replaces the hits still pending from an earlier copy that ran out
        this.dropHits(effect);
        this.state.effects.push(effect);
      }
      copies.push(effect);
    }
    const snapshot = this.hooks.snapshot?.(def, source, this.state);
    for (const effect of copies) {
      effect.snapshot = snapshot;
    }
    // a team effect with no one to hold it, such as an others effect on a single member, starts nothing
    if (copies.length > 0) {
      this.log.push({
        frame,
        type: refresh ? 'effectRefresh' : 'effectStart',
        effectId,
        source,
        stacks: copies[0].stacks,
      });
    }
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
    // an effect running out keeps its last hits, and so do the other copies of it
    if (
      reason !== 'expired' &&
      !this.state.effects.some((e) => e.effectId === effectId && e.source === source)
    ) {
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
    // the owner's copies of an effect, one per holder for a team effect with hitlag
    const own = (effectId: string) =>
      this.state.effects.filter((e) => e.effectId === effectId && e.source === owner);
    return {
      owner,
      state: this.state,
      apply: (effectId, stacks) => this.apply(owner, effectId, stacks),
      remove: (effectId) => {
        for (const effect of own(effectId)) {
          this.end(effect, 'removed');
        }
      },
      extend: (effectId, duration) => {
        for (const effect of own(effectId)) {
          effect.end += duration;
        }
      },
      isActive: (effectId) => own(effectId).length > 0,
      moondrifts: () => this.state.effects.some((effect) => effect.effectId === MOONDRIFTS),
      shielded: () => this.state.effects.some((effect) => effect.effectId === SHIELD),
      shield: (duration) => this.apply(owner, SHIELD, undefined, duration),
      queueHit: (hit, delay, label) =>
        this.queue({ frame: this.state.frame + delay, member: owner, hit, label }),
      harmony: (contributors) => this.reactions.harmony(contributors, owner),
      particles: (count, element, delay = PARTICLE_DELAY) =>
        this.queue({
          frame: this.state.frame + delay,
          member: owner,
          run: () => this.collect(count, element),
        }),
      energy: (amount, member = owner) => this.gain(member, amount),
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
      chanceCooldown: (key, duration, chance) => {
        const { frame } = this.state;
        const running = (memory.chanceCooldowns[key] ?? []).filter((c) => c.until > frame);
        const ready = 1 - running.reduce((sum, c) => sum + c.mass, 0);
        let proc = Math.max(ready, 0) * Math.min(Math.max(chance, 0), 1);
        // float leftovers of a certain trigger
        proc = proc < 1e-9 ? 0 : proc;
        if (proc) {
          running.push({ until: frame + duration, mass: proc });
        }
        memory.chanceCooldowns[key] = running;
        return proc;
      },
      warn: (message) => this.warnings.push(`frame ${this.state.frame}: ${message}`),
    };
  }

  /**
   * A particle is worth 3 to a member of its element, 2 when neutral and 1 otherwise. Off the
   * field it is worth 10% less per team member
   */
  private collect(count: number, element: ParticleElement): void {
    const size = this.defs.length;
    this.defs.forEach((def, member) => {
      const value = element === 'neutral' ? 2 : def.element === element ? 3 : 1;
      const offField = member === this.state.activeMember || size === 1 ? 1 : 1 - 0.1 * size;
      const recharge = this.hooks.recharge?.(member, this.state) ?? 1;
      this.gain(member, count * value * offField * recharge);
    });
  }

  private gain(member: number, amount: number): void {
    const memory = this.state.members[member];
    memory.received += amount;
    memory.energy = Math.min(memory.energy + amount, this.maxEnergy[member]);
    this.log.push({
      frame: this.state.frame,
      type: 'energy',
      member,
      amount,
      energy: memory.energy,
    });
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

  /** Normal attacks' cancel frames shrink with the caster's attack speed, as gcsim does it */
  private cancelFrames(member: number, def: AbilityDef): AbilityDef['frames'] {
    if (def.kind !== 'normal') {
      return def.frames;
    }
    const bonus = this.hooks.attackSpeed?.(member, this.state) ?? 0;
    return Object.fromEntries(
      Object.entries(def.frames).map(([next, frames]) => [next, attackSpeedFrames(frames, bonus)])
    ) as AbilityDef['frames'];
  }

  /**
   * The first frame the next action can start: after the cancel frames of the last cast and once
   * the member on the field is no longer halted
   */
  private earliest(next: string): Frame {
    const free = Math.max(
      this.state.frame,
      this.state.members[this.state.activeMember].frozenUntil
    );
    if (!this.lastCast) {
      return free;
    }
    const { frames, without, frame, member, delay } = this.lastCast;
    const replaced =
      without && !this.isActive(without.effectId, member) ? without.frames[next] : undefined;
    const needed = replaced ?? frames[next] ?? frames.default;
    return Math.max(free, frame + needed + delay);
  }

  /** The next frame a pending event happens or an effect ends, which can change a counter */
  private nextChange(): Frame {
    return Math.min(
      this.state.pending[0]?.frame ?? Infinity,
      ...this.state.effects.map((effect) => effect.end)
    );
  }

  private swap(to: number): void {
    const from = this.state.activeMember;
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
    const { member, ability } = action;
    let def = this.pick(member, ability, index);
    let gate: { from: Frame; need: string } | undefined;
    // the stance can end while waiting, which changes the version, so it is picked again each time
    for (;;) {
      if (this.state.frame > this.horizon) {
        this.warnings.push(`actions[${index}]: ${ability} starts after the duration, not counted`);
        return;
      }
      const memory = this.state.members[member];
      const { needs } = def;
      const ready = def.cooldown !== undefined ? (memory.cooldowns[cooldownKey(def)] ?? 0) : 0;
      const short = needs !== undefined && (memory.counters[needs.counter] ?? 0) < needs.amount;
      if (ready <= this.state.frame && !short) {
        break;
      }
      if (ready > this.state.frame) {
        this.warnings.push(
          `actions[${index}]: ${ability} is on cooldown, so it waits ${ready - this.state.frame} frames`
        );
        this.advance(ready);
      } else if (needs) {
        gate ??= { from: this.state.frame, need: `${needs.amount} ${needs.counter}` };
        const next = this.nextChange();
        if (next === Infinity) {
          throw new Error(`actions[${index}]: ${ability} needs ${gate.need}, which never comes`);
        }
        this.advance(next);
      }
      while (this.earliest(ability) > this.state.frame) {
        this.advance(this.earliest(ability));
      }
      def = this.pick(member, ability, index);
    }
    if (gate) {
      const waited = this.state.frame - gate.from;
      this.warnings.push(
        `actions[${index}]: ${ability} needs ${gate.need}, so it waits ${waited} frames`
      );
    }
    const { frame } = this.state;
    this.lastCast = {
      frames: this.cancelFrames(member, def),
      without: def.framesWithout,
      frame,
      member,
      delay: 0,
    };
    this.log.push({ frame, type: 'ability', member, ability });
    if (def.cooldown !== undefined) {
      this.state.members[member].cooldowns[cooldownKey(def)] = frame + def.cooldown;
    }
    if (def.energyCost) {
      this.spend(member, def.energyCost, index);
    }
    // effects first, so an effect and a hit on the same frame work together
    for (const { offset, effectId } of def.effects) {
      this.queue({ frame: frame + offset, member, effectId, ownClock: true });
    }
    this.lastHits = def.hits.map((hit: HitDef, i) => ({
      frame: frame + hit.offset,
      member,
      hit,
      label: hitLabel(ability, i, def.hits),
      ownClock: true,
      headshot: action.headshot,
    }));
    this.lastHits.forEach((event) => this.queue(event));
    this.emit({ type: 'ability', member, ability, kind: def.kind });
  }

  /**
   * Starts a dash, which waits out the lockout if the last dash came during a cooldown. A dash
   * during the cooldown also locks out the next one until the longer cooldown ends, as in gcsim
   */
  private dash(action: DashAction, index: number): void {
    const { member } = action;
    const { dash } = this.state.members[member];
    let locked = 0;
    for (;;) {
      if (dash.lockout && dash.left > 0) {
        const before = this.state.frame;
        this.advance(this.state.frame + dash.left);
        locked += this.state.frame - before;
      } else if (this.earliest('dash') > this.state.frame) {
        this.advance(this.earliest('dash'));
      } else {
        break;
      }
    }
    if (locked > 0) {
      this.warnings.push(`actions[${index}]: dash is locked out, so it waits ${locked} frames`);
    }
    if (this.state.frame > this.horizon) {
      this.warnings.push(`actions[${index}]: dash starts after the duration, not counted`);
      return;
    }
    const { frame } = this.state;
    dash.lockout = dash.left > 0;
    dash.left = dash.lockout ? DASH_LOCKOUT_COOLDOWN : DASH_COOLDOWN;
    this.lastCast = { frames: { default: DASH_LENGTH }, frame, member, delay: 0 };
    this.log.push({ frame, type: 'dash', member });
  }

  /** The version of the ability the member can use now */
  private pick(member: number, ability: string, index: number): AbilityDef {
    const versions = this.defs[member].abilities.filter((a) => a.id === ability);
    const def =
      versions.find((a) => a.requires && this.isActive(a.requires, member)) ??
      versions.find((a) => !a.requires);
    if (!def) {
      throw new Error(`actions[${index}]: member ${member} cannot use '${ability}' now`);
    }
    return def;
  }

  private spend(member: number, cost: number, index: number): void {
    const memory = this.state.members[member];
    // particles add up in fractions
    if (memory.energy < cost - 1e-6) {
      const energy = Math.floor(memory.energy * 10) / 10;
      this.warnings.push(
        `actions[${index}]: member ${member} has ${energy} of ${cost} energy for the burst`
      );
    }
    memory.energy = Math.max(memory.energy - cost, 0);
  }
}

function hitLabel(name: string, index: number, hits: HitDef[]): string {
  return hits.length > 1 ? `${name} #${index + 1}` : name;
}

/** The versions of one kind, like the skill and its stance version, share a cooldown */
function cooldownKey(def: AbilityDef): string {
  return `ability:${def.kind ?? def.id}`;
}

/**
 * `defs` has one entry per team member. Expects actions that passed `validateActions`; reaction
 * damage does not use charges. `icdGroups` is needed for hits with an ICD.
 */
export function runTimeline(
  setup: Setup,
  defs: CharacterDef[],
  hooks: TimelineHooks = {},
  icdGroups: Record<string, IcdGroup> = {}
): TimelineResult {
  return new Timeline(withReactionEffects(defs), hooks, icdGroups).run(setup);
}
