/**
 * Which reactions an element application causes and what follows from them: ticks, clouds, Dendro
 * cores, Moondrifts and Stellar gadgets. The damage itself is calculated later, by `damage.ts`.
 * One enemy, and the player is always close enough for gadgets and Moondrifts.
 *
 * Ported from gcsim (https://github.com/genshinsim/gcsim), pkg/reactable and
 * internal/template/dendrocore at commit f9fe5f2d. Copyright (c) 2021 The gcsim contributors,
 * AGPL-3.0-or-later. Rewritten in TypeScript, see THIRD_PARTY_NOTICES.md.
 */
import { Aura, AuraKey, UNIT } from './aura';
import {
  AmplifyingReaction,
  CatalyzeReaction,
  EffectDef,
  Element,
  Frame,
  Reaction,
  ReactionDamageOptions,
  ReactionHit,
} from '../types';

/** Moondrifts from Lunar-Crystallize, on the field for 9s */
export const MOONDRIFTS = 'reaction.moondrifts';
/** Frames of the three hits of a Moondrift Harmony after it triggers */
const HARMONY_HITS = [23, 35, 47];
const MOONDRIFT_DURATION = 9 * 60;
/** The shield a Crystallize leaves: 15.1 s from the moment it is picked up */
export const SHIELD = 'reaction.shield';
const SHIELD_DURATION = 906;
/** The shard appears 23 frames after the reaction and can be picked up 31 frames later (gcsim) */
const SHIELD_DELAY = 54;
const CLOUD_DURATION = 5.5 * 60;
const CORE_DELAY = 30;
const CORE_DURATION = 300;
const MAX_CORES = 5;
/** Polestar field DMG Bonus by the stacks recorded in the last think interval */
const POLESTAR_BUFF = [0.2, 0.29, 0.3, 0.31, 0.32, 0.33, 0.34, 0.35, 0.36, 0.37, 0.38, 0.39, 0.4];
/** How long the team keeps its Polestar stacks and timer after a field, gcsim never drops them */
const POLESTAR_GRACE = 2 * 60;

/** Reaction damage ICD groups, by their names in the game data */
const DOUBLE_HIT = 'ElementReaction_Damage_Attenuation_1';
const SINGLE_HIT = 'ElementReaction_Damage_Attenuation_2';
const BURNING_GROUP = 'ElementReaction_Burning_Attenuation';

/** Debuffs and buffs that reactions themselves put up, available to every member */
export const REACTION_EFFECTS: EffectDef[] = [
  {
    id: MOONDRIFTS,
    appliesTo: 'team',
    duration: MOONDRIFT_DURATION,
    modifiers: [],
  },
  {
    id: SHIELD,
    appliesTo: 'team',
    duration: SHIELD_DURATION,
    modifiers: [],
  },
  {
    id: 'reaction.superconduct',
    appliesTo: 'enemy',
    duration: 12 * 60,
    hitlag: true,
    modifiers: [{ stat: 'resReduction', value: 0.4, only: { elements: ['physical'] } }],
  },
  {
    id: 'reaction.polestar.shred',
    appliesTo: 'enemy',
    duration: 4 * 60 + 1,
    hitlag: true,
    modifiers: [{ stat: 'resReduction', value: 0.4, only: { elements: ['physical'] } }],
  },
  {
    // applied with the DMG Bonus as its stacks
    id: 'reaction.polestar.buff',
    appliesTo: 'team',
    duration: 4 * 60 + 1,
    modifiers: [{ stat: 'dmgBonus', value: 1, only: { elements: ['cryo', 'electro'] } }],
  },
];

export type ElementHit = {
  element: Element;
  /** In units, before ICD */
  gauge: number;
  /** Share of the gauge the ICD lets through */
  share: number;
  member: number;
  blunt?: boolean;
};

export type HitOutcome = {
  amplify?: AmplifyingReaction;
  catalyze?: CatalyzeReaction;
  /** Leaves the element on the enemy, call after the damage */
  attach?: () => void;
};

/** What the reactions need from the timeline */
export type ReactionHost = {
  readonly frame: Frame;
  later(delay: Frame, run: () => void, options?: { enemyClock?: boolean }): void;
  trigger(reaction: Reaction, contributors: number[], element?: Element): void;
  harmony(contributors: number[]): void;
  damage(hit: ReactionHit, delay: Frame, options?: ReactionDamageOptions): void;
  applyEffect(member: number, effectId: string, stacks?: number): void;
};

/** One element application while it goes through the reactions */
type Application = {
  element: Element;
  member: number;
  /** Durability left to react with */
  dur: number;
  reacted: boolean;
  outcome: HitOutcome;
};

export class Reactions {
  readonly aura: Aura;
  private readonly cooldowns = new Map<string, Frame>();
  private sources = 0;
  private electroCharged?: { source: number; member: number };
  private cloud = { source: 0, until: 0, ready: 0, owner: 0 };
  private burning?: { source: number; member: number };
  /** `count` is the Lunar-Crystallizes banked for the next Harmonies, not the number of Moondrifts */
  private readonly moondrifts = { until: 0, count: 0, ready: 0, contributors: new Set<number>() };
  private cores: { member: number; source: number }[] = [];
  private readonly polestar = {
    until: -POLESTAR_GRACE,
    recorded: 0,
    released: 0,
    member: 0,
    source: 0,
  };
  private vortex?: { source: number; stacks: number; owner: number; contributors: Set<number> };

  constructor(
    private readonly host: ReactionHost,
    /** Lunar and Stellar reactions that replace the normal ones */
    private readonly enables: ReadonlySet<Reaction>,
    members: number
  ) {
    this.aura = new Aura(members);
  }

  /** One frame of decay */
  tick(): void {
    this.aura.tick();
    this.checkElectroCharged();
    if (this.burning && !this.aura.has('burningFuel')) {
      this.burning = undefined;
    }
  }

  /** Shatter and Dendro cores work even when the ICD stops the element from applying */
  apply({ element, gauge, share, member, blunt }: ElementHit): HitOutcome {
    if (this.aura.has('frozen') && (blunt || element === 'geo')) {
      this.shatter(member);
    }
    if (gauge <= 0 || element === 'physical') {
      return {};
    }
    this.hitCores(element, member);
    const application: Application = {
      element,
      member,
      dur: gauge * share * UNIT,
      reacted: false,
      outcome: {},
    };
    if (application.dur <= 0) {
      return {};
    }
    this.recordPolestar(application);
    this.react(application);

    const { outcome, reacted, dur } = application;
    if (!reacted && element !== 'anemo' && element !== 'geo') {
      outcome.attach = () => this.aura.attach(element, dur, member);
    }
    return outcome;
  }

  /** A Moondrift Harmony, its three hits use these contributors and count as the owner's */
  harmony(contributors: number[], owner: number): void {
    this.host.harmony(contributors);
    for (const delay of HARMONY_HITS) {
      this.host.damage({ reaction: 'lunar-crystallize', contributors, owner }, delay);
    }
  }

  private react(a: Application): void {
    switch (a.element) {
      case 'electro':
        this.catalyze(a, 'aggravate');
        this.overload(a);
        this.charge(a);
        this.superconductFrozen(a);
        this.superconduct(a);
        this.quicken(a);
        break;
      case 'pyro':
        this.overload(a);
        this.vaporize(a);
        this.melt(a);
        this.burn(a);
        break;
      case 'cryo':
        this.superconduct(a);
        this.melt(a);
        this.freeze(a);
        break;
      case 'hydro':
        this.vaporize(a);
        this.freeze(a);
        this.bloom(a);
        this.charge(a);
        break;
      case 'anemo':
        for (const element of ['electro', 'pyro', 'hydro', 'cryo', 'frozen'] as const) {
          this.swirl(a, element);
        }
        break;
      case 'geo':
        for (const element of ['electro', 'hydro', 'cryo', 'pyro', 'frozen'] as const) {
          this.crystallize(a, element);
        }
        break;
      case 'dendro':
        this.catalyze(a, 'spread');
        this.quicken(a);
        this.burn(a);
        this.bloom(a);
        break;
    }
  }

  private consume(a: Application, used: number): void {
    a.dur = Math.max(a.dur - used, 0);
    a.reacted = true;
  }

  private ready(key: string, duration: Frame): boolean {
    if ((this.cooldowns.get(key) ?? 0) > this.host.frame) {
      return false;
    }
    this.cooldowns.set(key, this.host.frame + duration);
    return true;
  }

  private catalyze(a: Application, reaction: CatalyzeReaction): void {
    if (a.dur > 0 && this.aura.has('quicken')) {
      a.outcome.catalyze = reaction;
      this.host.trigger(reaction, [a.member], a.element);
    }
  }

  private overload(a: Application): void {
    const other: AuraKey[] = a.element === 'electro' ? ['pyro', 'burning'] : ['electro'];
    if (a.dur <= 0 || !this.aura.has(...other)) {
      return;
    }
    this.consume(a, this.aura.reduce(a.element === 'electro' ? 'pyro' : 'electro', a.dur, 1));
    this.checkBurning();
    this.host.trigger('overloaded', [a.member], a.element);
    if (this.ready('overloaded', 6)) {
      this.host.damage({ reaction: 'overloaded', contributors: [a.member] }, 1, {
        icd: { tag: 'overloaded', group: SINGLE_HIT },
      });
    }
  }

  private vaporize(a: Application): void {
    if (a.dur <= 0) {
      return;
    }
    if (a.element === 'pyro') {
      if (!this.aura.has('hydro') || this.aura.has('frozen')) {
        return;
      }
      this.consume(a, this.aura.reduce('hydro', a.dur, 0.5));
    } else {
      if (!this.aura.has('pyro', 'burning')) {
        return;
      }
      this.consume(a, this.aura.reduce('pyro', a.dur, 2));
      this.checkBurning();
    }
    a.outcome.amplify = 'vaporize';
    this.host.trigger('vaporize', [a.member], a.element);
  }

  private melt(a: Application): void {
    if (a.dur <= 0) {
      return;
    }
    if (a.element === 'pyro') {
      if (!this.aura.has('cryo', 'frozen')) {
        return;
      }
      const cryo = this.aura.reduce('cryo', a.dur, 2);
      this.consume(a, Math.max(cryo, this.aura.reduce('frozen', a.dur, 2)));
    } else {
      if (!this.aura.has('pyro', 'burning')) {
        return;
      }
      // as in gcsim, Cryo does not use up its gauge when it melts Pyro
      this.aura.reduce('pyro', a.dur, 0.5);
      a.reacted = true;
      this.checkBurning();
    }
    a.outcome.amplify = 'melt';
    this.host.trigger('melt', [a.member], a.element);
  }

  /** Electro-Charged, or Lunar-Charged when the party enables it */
  private charge(a: Application): void {
    const other: AuraKey = a.element === 'electro' ? 'hydro' : 'electro';
    if (a.dur <= 0 || this.aura.has('frozen') || !this.aura.has(other)) {
      return;
    }
    if (!a.reacted) {
      this.aura.attach(a.element as 'electro' | 'hydro', a.dur, a.member);
    }
    a.reacted = true;
    if (this.enables.has('lunar-charged')) {
      this.host.trigger('lunar-charged', [a.member], a.element);
      this.startCloud(a.member);
      return;
    }
    this.host.trigger('electro-charged', [a.member], a.element);
    if (this.electroCharged) {
      this.electroCharged.member = a.member;
      return;
    }
    const source = ++this.sources;
    this.electroCharged = { source, member: a.member };
    this.electroChargedDamage(10);
    this.host.later(60 + 10, () => this.electroChargedTick(source));
  }

  private electroChargedDamage(delay: Frame): void {
    this.host.damage(
      { reaction: 'electro-charged', contributors: [this.electroCharged!.member] },
      delay,
      {
        icd: { tag: 'electro-charged', group: SINGLE_HIT },
        // each tick wears both auras down
        onLand: () =>
          this.host.later(6, () => {
            this.aura.reduceKey('electro', 10);
            this.aura.reduceKey('hydro', 10);
            this.checkElectroCharged();
          }),
      }
    );
  }

  private electroChargedTick(source: number): void {
    if (
      this.electroCharged?.source !== source ||
      !this.aura.has('electro') ||
      !this.aura.has('hydro')
    ) {
      return;
    }
    this.electroChargedDamage(0);
    this.host.later(60, () => this.electroChargedTick(source));
  }

  private checkElectroCharged(): void {
    if (this.electroCharged && !(this.aura.has('electro') && this.aura.has('hydro'))) {
      this.electroCharged = undefined;
    }
  }

  /** The strikes count as the hits of the last member who triggered Lunar-Charged */
  private startCloud(member: number): void {
    const { frame } = this.host;
    this.cloud.owner = member;
    if (frame >= this.cloud.until) {
      const source = ++this.sources;
      this.cloud.source = source;
      this.host.later(9, () => this.cloudTick(source));
    }
    this.cloud.until = frame + CLOUD_DURATION;
  }

  private cloudTick(source: number): void {
    const { frame } = this.host;
    if (this.cloud.source !== source || frame >= this.cloud.until) {
      return;
    }
    if (frame >= this.cloud.ready && this.aura.has('electro') && this.aura.has('hydro')) {
      this.cloud.ready = frame + 2 * 60;
      const contributors = [
        ...new Set([...this.aura.sources('hydro'), ...this.aura.sources('electro')]),
      ];
      const { owner } = this.cloud;
      this.host.damage({ reaction: 'lunar-charged', contributors, owner }, 0, {
        onLand: () => {
          this.aura.reduceKey('electro', 10);
          this.aura.reduceKey('hydro', 10);
        },
      });
    }
    this.host.later(6, () => this.cloudTick(source));
  }

  private superconductFrozen(a: Application): void {
    if (a.dur <= 0 || !this.aura.has('frozen')) {
      return;
    }
    a.dur -= this.aura.reduce('cryo', a.dur, 1);
    this.aura.reduce('frozen', a.dur, 1);
    this.consume(a, a.dur);
    this.queueSuperconduct(a);
  }

  private superconduct(a: Application): void {
    const other = a.element === 'electro' ? 'cryo' : 'electro';
    if (a.dur <= 0 || this.aura.has('frozen') || !this.aura.has(other)) {
      return;
    }
    this.consume(a, this.aura.reduce(other, a.dur, 1));
    this.queueSuperconduct(a);
  }

  /** Stellar-Conduct replaces Superconduct when the party enables it */
  private queueSuperconduct(a: Application): void {
    if (this.enables.has('stellar-conduct')) {
      this.host.trigger('stellar-conduct', [a.member], a.element);
      this.startPolestar(a.member);
      return;
    }
    this.host.trigger('superconduct', [a.member], a.element);
    if (this.ready('superconduct', 6)) {
      this.host.damage({ reaction: 'superconduct', contributors: [a.member] }, 1, {
        icd: { tag: 'superconduct', group: DOUBLE_HIT },
        onLand: () => this.host.applyEffect(a.member, 'reaction.superconduct'),
      });
    }
  }

  private startPolestar(member: number): void {
    const { frame } = this.host;
    const gone = frame >= this.polestar.until;
    const lost = frame >= this.polestar.until + POLESTAR_GRACE;
    this.polestar.until = frame + 6 * 60;
    this.polestar.member = member;
    if (lost) {
      this.polestar.recorded = 0;
      this.polestar.source = ++this.sources;
      this.refreshPolestar(this.polestar.source);
    } else if (gone) {
      this.applyPolestar();
    }
  }

  private recordPolestar(a: Application): void {
    const counts = a.element === 'cryo' || a.element === 'electro';
    if (counts && this.host.frame < this.polestar.until && this.ready(`polestar.${a.member}`, 6)) {
      this.polestar.recorded = Math.min(this.polestar.recorded + 1, POLESTAR_BUFF.length - 1);
    }
  }

  private refreshPolestar(source: number): void {
    this.polestar.released = this.polestar.recorded;
    this.polestar.recorded = 0;
    if (this.host.frame < this.polestar.until) {
      this.applyPolestar();
    }
    this.host.later(4 * 60, () => {
      const kept = this.host.frame < this.polestar.until + POLESTAR_GRACE;
      if (this.polestar.source === source && kept) {
        this.refreshPolestar(source);
      }
    });
  }

  private applyPolestar(): void {
    const { member, released } = this.polestar;
    this.host.applyEffect(member, 'reaction.polestar.shred');
    this.host.applyEffect(member, 'reaction.polestar.buff', POLESTAR_BUFF[released]);
  }

  private freeze(a: Application): void {
    const other = a.element === 'hydro' ? 'cryo' : 'hydro';
    if (a.dur <= 0 || !this.aura.has(other)) {
      return;
    }
    const members = a.element === 'hydro' ? this.aura.sources('cryo') : [a.member];
    const used = Math.min(this.aura.get(other), a.dur);
    this.aura.freeze(2 * used, members);
    this.aura.reduceKey(other, used);
    this.consume(a, used);
    this.host.trigger('frozen', [a.member], a.element);
  }

  private shatter(member: number): void {
    this.aura.reduceKey('frozen', 8 * UNIT);
    this.host.trigger('shatter', [member], 'physical');
    if (this.ready('shatter', 12)) {
      this.host.damage({ reaction: 'shatter', contributors: [member] }, 0, {
        icd: { tag: 'shatter', group: DOUBLE_HIT },
      });
    }
  }

  private swirl(a: Application, element: 'electro' | 'pyro' | 'hydro' | 'cryo' | 'frozen'): void {
    // Burning counts as Pyro here, which gcsim does not do
    const keys: AuraKey[] = element === 'pyro' ? ['pyro', 'burning'] : [element];
    if (a.dur <= 0 || !this.aura.has(...keys)) {
      return;
    }
    if (this.enables.has('stellar-swirl') && (element === 'cryo' || element === 'frozen')) {
      this.stellarSwirl(a, element);
      return;
    }
    this.consume(a, this.aura.reduce(element, a.dur, 0.5));
    if (element === 'pyro') {
      this.checkBurning();
    }
    const swirled: Element = element === 'frozen' ? 'cryo' : element;
    this.host.trigger('swirl', [a.member], swirled);
    // the spread only reaches other enemies, so only the hit on this one remains
    if (this.ready(`swirl.${swirled}`, 6)) {
      this.host.damage({ reaction: 'swirl', contributors: [a.member], element: swirled }, 1, {
        icd: { tag: `swirl.${swirled}`, group: DOUBLE_HIT },
      });
    }
  }

  private stellarSwirl(a: Application, element: 'cryo' | 'frozen'): void {
    const contributors = [...new Set([a.member, ...this.aura.sources(element)])];
    this.host.trigger('stellar-swirl', [a.member], 'anemo');
    this.host.damage({ reaction: 'stellar-swirl', stage: 'initial', contributors }, 3);

    let vortex = this.vortex;
    if (!vortex) {
      const source = ++this.sources;
      vortex = { source, stacks: 0, owner: a.member, contributors: new Set() };
      this.vortex = vortex;
      this.host.later(181, () => this.explodeVortex(source));
    }
    contributors.forEach((member) => vortex.contributors.add(member));
    vortex.owner = a.member;
    vortex.stacks = Math.min(vortex.stacks + 1, 6);
    this.consume(a, this.aura.reduce(element, a.dur, 0.5));
    if (vortex.stacks >= 6) {
      this.explodeVortex(vortex.source);
    }
  }

  private explodeVortex(source: number): void {
    const vortex = this.vortex;
    if (vortex?.source !== source) {
      return;
    }
    this.vortex = undefined;
    const contributors = [...new Set([vortex.owner, ...vortex.contributors])];
    const stage = vortex.stacks >= 3 ? 'lv2' : 'lv1';
    this.host.damage({ reaction: 'stellar-swirl', stage, contributors }, 0, {
      apply: { element: 'cryo', gauge: 1 },
    });
  }

  private crystallize(
    a: Application,
    element: 'electro' | 'hydro' | 'cryo' | 'pyro' | 'frozen'
  ): void {
    if (element === 'hydro' && this.enables.has('lunar-crystallize')) {
      this.lunarCrystallize(a);
      return;
    }
    const keys: AuraKey[] = element === 'pyro' ? ['pyro', 'burning'] : [element];
    if (a.dur <= 0 || !this.aura.has(...keys) || !this.ready('crystallize', 60)) {
      return;
    }
    this.consume(a, this.aura.reduce(element, a.dur, 0.5));
    if (element === 'pyro') {
      this.checkBurning();
    }
    this.host.trigger('crystallize', [a.member], element === 'frozen' ? 'cryo' : element);
    this.host.later(SHIELD_DELAY, () => this.host.applyEffect(a.member, SHIELD));
  }

  /**
   * Keeps three Moondrifts around, which the third reaction after they appear makes hit together.
   * The contributors are the triggers and whoever applied the Hydro since the last Harmony
   */
  private lunarCrystallize(a: Application): void {
    if (a.dur <= 0 || !this.aura.has('hydro')) {
      return;
    }
    const { frame } = this.host;
    const drifts = this.moondrifts;
    if (frame >= drifts.until) {
      // the last Moondrifts are gone, so the count starts over
      drifts.count = 0;
      drifts.contributors.clear();
    }
    drifts.count = Math.min(drifts.count + 1, 6);
    drifts.contributors.add(a.member);
    this.aura.sources('hydro').forEach((member) => drifts.contributors.add(member));
    this.host.trigger('lunar-crystallize', [a.member], a.element);

    if (frame >= drifts.until) {
      drifts.until = frame + MOONDRIFT_DURATION;
      this.host.applyEffect(a.member, MOONDRIFTS);
    } else if (drifts.count >= 3 && frame >= drifts.ready) {
      drifts.count -= 3;
      drifts.ready = frame + 37;
      drifts.until = frame + MOONDRIFT_DURATION;
      this.host.applyEffect(a.member, MOONDRIFTS);
      this.harmony([...drifts.contributors], a.member);
      drifts.contributors.clear();
    }
    this.consume(a, this.aura.reduce('hydro', a.dur, 0.5));
  }

  private quicken(a: Application): void {
    if (a.dur <= 0) {
      return;
    }
    const other = a.element === 'dendro' ? 'electro' : 'dendro';
    if (!this.aura.has(other)) {
      return;
    }
    const used = this.aura.reduce(other, a.dur, 1);
    this.consume(a, used);
    this.host.trigger('quicken', [a.member], a.element);
    this.aura.refresh('quicken', used, 12 * used + 360, a.member);
    if (this.aura.has('hydro')) {
      this.host.later(0, () => this.quickenBloom(a.member));
    }
  }

  private burn(a: Application): void {
    if (a.dur <= 0) {
      return;
    }
    let dendro = this.aura.get('dendro');
    if (a.element === 'pyro') {
      if (!this.aura.has('dendro', 'quicken')) {
        return;
      }
    } else {
      if (!this.aura.has('pyro', 'burning')) {
        return;
      }
      dendro = Math.max(dendro, 0.8 * a.dur);
    }
    if (!this.aura.has('burningFuel')) {
      this.aura.burn(Math.max(dendro, this.aura.get('quicken')), a.member);
      this.aura.ignite(a.member);
      this.host.trigger('burning', [a.member], 'pyro');
      if (!this.burning) {
        const source = ++this.sources;
        this.burning = { source, member: a.member };
        this.host.later(15, () => this.burningTick(source, 1), { enemyClock: true });
      }
      this.burning.member = a.member;
      return;
    }
    if (a.element === 'dendro') {
      this.aura.burn(0.8 * a.dur, a.member);
    }
    if (this.burning) {
      this.burning.member = a.member;
    }
  }

  private burningTick(source: number, count: number): void {
    if (this.burning?.source !== source || !this.aura.has('burningFuel', 'burning')) {
      return;
    }
    // the game skips the 9th tick
    if (count !== 9) {
      this.host.damage({ reaction: 'burning', contributors: [this.burning.member] }, 0, {
        icd: { tag: 'burning', group: BURNING_GROUP },
        apply: { element: 'pyro', gauge: 1 },
      });
    }
    this.host.later(15, () => this.burningTick(source, count + 1), { enemyClock: true });
  }

  private checkBurning(): void {
    if (!this.aura.has('burning') && this.aura.has('burningFuel')) {
      this.burning = undefined;
      this.aura.remove('burningFuel');
    }
  }

  private bloom(a: Application): void {
    if (a.dur <= 0) {
      return;
    }
    if (a.element === 'hydro') {
      if (!this.aura.has('dendro', 'quicken', 'burningFuel')) {
        return;
      }
      const dendro = this.aura.reduce('dendro', a.dur, 0.5);
      this.consume(a, Math.max(dendro, this.aura.reduce('quicken', a.dur, 0.5)));
    } else {
      if (!this.aura.has('hydro')) {
        return;
      }
      this.consume(a, this.aura.reduce('hydro', a.dur, 2));
    }
    this.spawnCore(a.member);
  }

  private quickenBloom(member: number): void {
    if (!this.aura.has('quicken') || !this.aura.has('hydro')) {
      return;
    }
    const used = this.aura.reduce('hydro', this.aura.get('quicken'), 2);
    this.aura.reduceKey('quicken', used);
    this.spawnCore(member);
  }

  /** Lunar-Bloom changes which passives react, the Dendro cores burst the same way */
  private spawnCore(member: number): void {
    const reaction = this.enables.has('lunar-bloom') ? 'lunar-bloom' : 'bloom';
    this.host.trigger(reaction, [member], 'dendro');
    this.host.later(CORE_DELAY, () => {
      const source = ++this.sources;
      this.cores.push({ member, source });
      if (this.cores.length > MAX_CORES) {
        this.burst(this.cores[0].source);
      }
      this.host.later(CORE_DURATION, () => this.burst(source));
    });
  }

  private burst(source: number): void {
    const core = this.cores.find((c) => c.source === source);
    if (!core) {
      return;
    }
    this.cores = this.cores.filter((c) => c !== core);
    this.host.damage({ reaction: 'bloom', contributors: [core.member] }, 1, {
      icd: { tag: 'bloom', group: DOUBLE_HIT },
    });
  }

  /** Every Electro or Pyro hit with a gauge is taken to reach the cores around the enemy */
  private hitCores(element: Element, member: number): void {
    if (element !== 'electro' && element !== 'pyro') {
      return;
    }
    const reaction = element === 'electro' ? 'hyperbloom' : 'burgeon';
    for (let i = this.cores.splice(0).length; i > 0; i--) {
      this.host.trigger(reaction, [member], 'dendro');
      this.host.damage({ reaction, contributors: [member] }, element === 'electro' ? 60 : 1, {
        icd: { tag: reaction, group: DOUBLE_HIT },
      });
    }
  }
}
