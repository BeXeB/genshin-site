/** Puts it together: validate, build the members, run the timeline and calculate its damage */
import { buildMember } from './build-stats';
import { Damage, hitDamage, reactionDamage, Resolve } from './damage';
import { GameData, validateSetup } from './setup';
import { StatResolver, statSources } from './stats';
import { effectsOnHit, HitInfo, runTimeline } from './timeline';
import {
  CharacterDef,
  DamageEvent,
  FRAMES_PER_SECOND,
  GameState,
  Setup,
  SimulationResult,
  Stat,
} from './types';

const ENEMY_STATS: Stat[] = ['defReduction', 'resReduction', 'dmgReduction'];
/** Computed from their base, percent and flat stats, so a modifier on them would do nothing */
const TOTAL_STATS: Stat[] = ['hp', 'atk', 'def'];

/** Modifiers the stat resolver would silently ignore */
function checkDefinitions(defs: CharacterDef[]): void {
  for (const effect of defs.flatMap((def) => def.effects)) {
    for (const { stat } of effect.modifiers) {
      if (TOTAL_STATS.includes(stat)) {
        throw new Error(`${effect.id}: modify the percent or flat stat instead of ${stat}`);
      }
      if (ENEMY_STATS.includes(stat) !== (effect.appliesTo === 'enemy')) {
        throw new Error(`${effect.id}: ${stat} cannot apply to ${effect.appliesTo}`);
      }
    }
  }
}

function toEventDamage(member: number, { nonCrit, crit, expected }: Damage) {
  return { member, nonCrit, crit, expected };
}

/** `defs` has one entry per team member */
export function simulate(setup: Setup, data: GameData, defs: CharacterDef[]): SimulationResult {
  const errors = validateSetup(setup, data);
  if (errors.length) {
    throw new Error(errors.join('\n'));
  }
  if (defs.length !== setup.team.length) {
    throw new Error('Every team member needs a definition');
  }
  checkDefinitions(defs);

  const builds = setup.team.map((member) => buildMember(member, data).modifiers);
  const levels = setup.team.map((member) => member.level);
  const events: DamageEvent[] = [];

  const resolver = (state: Readonly<GameState>): Resolve => {
    const sources = statSources(builds, defs, state.effects);
    return (hit) => new StatResolver(sources, state.activeMember, hit);
  };
  const boosting = (state: Readonly<GameState>, members: number[], hit: HitInfo) => [
    ...new Set(
      members.flatMap((member) => effectsOnHit(defs, state, member, hit).map((e) => e.effectId))
    ),
  ];

  const { warnings } = runTimeline(setup, defs, {
    snapshot: (effect, source, state) => {
      // the effect being applied does not count towards its own snapshot
      const others = state.effects.filter((e) => e.effectId !== effect.id || e.source !== source);
      const stats = new StatResolver(statSources(builds, defs, others), state.activeMember);
      return effect.modifiers.map((m) => (m.snapshot ? stats.value(m, source) : undefined));
    },
    hit: ({ member, hit, label, reaction }, state) => {
      const damage = hitDamage(member, levels[member], hit, reaction, resolver(state), setup.enemy);
      const info = {
        element: hit.element,
        attackType: hit.attackType,
        reaction: hit.direct ?? reaction,
        tag: hit.tag,
      };
      events.push({
        frame: state.frame,
        label,
        damage: [toEventDamage(member, damage)],
        activeEffects: boosting(state, [member], info),
      });
    },
    reaction: (action, state) => {
      const shares = reactionDamage(action, levels, resolver(state), setup.enemy);
      if (!shares.length) {
        return;
      }
      const info: HitInfo = {
        element: action.element ?? (action.reaction === 'lunar-crystallize' ? 'geo' : 'physical'),
        attackType: 'other',
        reaction: action.reaction,
      };
      events.push({
        frame: state.frame,
        label: action.reaction,
        damage: shares.map(({ member, damage }) => toEventDamage(member, damage)),
        activeEffects: boosting(state, action.contributors, info),
      });
    },
  });

  const seconds = setup.duration / FRAMES_PER_SECOND;
  const memberDamage = setup.team.map(() => 0);
  for (const event of events) {
    for (const { member, expected } of event.damage) {
      memberDamage[member] += expected;
    }
  }
  const totalDamage = memberDamage.reduce((sum, damage) => sum + damage, 0);

  return {
    events,
    totalDamage,
    dps: totalDamage / seconds,
    perMember: setup.team.map(({ characterId }, i) => ({
      characterId,
      damage: memberDamage[i],
      dps: memberDamage[i] / seconds,
      share: totalDamage ? memberDamage[i] / totalDamage : 0,
    })),
    warnings,
  };
}
