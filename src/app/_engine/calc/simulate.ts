/** Puts it together: validate, build the members, run the timeline and calculate its damage */
import { buildMember } from './stats/build-stats';
import { INDIRECT_REACTION, STELLAR_SWIRL_STAGE, TRANSFORMATIVE } from './constants';
import { Damage, hitDamage, reactionDamage, Resolve } from './stats/damage';
import { GameData, validateSetup } from './setup';
import { StatResolver, statSources } from './stats/stats';
import { effectsOnHit, HitInfo, runTimeline, withReactionEffects } from './combat/timeline';
import {
  CharacterDef,
  DamageEvent,
  Element,
  FRAMES_PER_SECOND,
  GameState,
  ReactionHit,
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

function reactionElement({ reaction, element, stage }: ReactionHit): Element {
  switch (reaction) {
    case 'lunar-charged':
    case 'lunar-crystallize':
      return INDIRECT_REACTION[reaction].element;
    case 'stellar-swirl':
      return STELLAR_SWIRL_STAGE[stage!].element;
    default:
      return TRANSFORMATIVE[reaction].element ?? element!;
  }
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
  const all = withReactionEffects(defs);

  const builds = setup.team.map((member) => buildMember(member, data).modifiers);
  const levels = setup.team.map((member) => member.level);
  const events: DamageEvent[] = [];

  const resolver = (state: Readonly<GameState>): Resolve => {
    const sources = statSources(builds, all, state.effects);
    return (hit) => new StatResolver(sources, state.activeMember, hit);
  };
  const boosting = (state: Readonly<GameState>, members: number[], hit: HitInfo) => [
    ...new Set(
      members.flatMap((member) => effectsOnHit(all, state, member, hit).map((e) => e.effectId))
    ),
  ];

  const {
    warnings,
    duration,
    state: end,
  } = runTimeline(
    setup,
    defs,
    {
      recharge: (member, state) =>
        resolver(state)({ element: 'physical', attackType: 'other' }).stat(member, 'er'),
      attackSpeed: (member, state) =>
        resolver(state)({ element: 'physical', attackType: 'normal' }).stat(member, 'atkSpd'),
      snapshot: (effect, source, state) => {
        // the effect being applied does not count towards its own snapshot
        const others = state.effects.filter((e) => e.effectId !== effect.id || e.source !== source);
        const stats = new StatResolver(statSources(builds, all, others), state.activeMember);
        return effect.modifiers.map((m) => (m.snapshot ? stats.value(m, source) : undefined));
      },
      hit: ({ member, hit, label }, reaction, state) => {
        const damage = hitDamage(
          member,
          levels[member],
          hit,
          reaction,
          resolver(state),
          setup.enemy
        );
        const info = {
          element: hit.element,
          attackType: hit.attackType,
          reaction: hit.direct ?? reaction,
          tag: hit.tag,
        };
        events.push({
          frame: state.frame,
          label,
          reaction,
          damage: [toEventDamage(member, damage)],
          activeEffects: boosting(state, [member], info),
        });
        return damage.expected > 0 ? Math.min(resolver(state)(info).stat(member, 'cr'), 1) : 0;
      },
      reaction: (hit, state) => {
        const { shares, critRate } = reactionDamage(hit, levels, resolver(state), setup.enemy);
        const info: HitInfo = {
          element: reactionElement(hit),
          attackType: 'other',
          reaction: hit.reaction,
        };
        events.push({
          frame: state.frame,
          label: hit.reaction,
          reaction: hit.chain,
          damage: shares.map(({ member, damage }) => toEventDamage(member, damage)),
          activeEffects: boosting(state, hit.contributors, info),
        });
        return critRate;
      },
    },
    data.icdGroups
  );

  const seconds = duration / FRAMES_PER_SECOND;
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
    duration,
    perMember: setup.team.map(({ characterId, energy }, i) => {
      const max = Math.max(0, ...defs[i].abilities.map((ability) => ability.energyCost ?? 0));
      return {
        characterId,
        damage: memberDamage[i],
        dps: memberDamage[i] / seconds,
        share: totalDamage ? memberDamage[i] / totalDamage : 0,
        energy: {
          start: Math.min(energy ?? max, max),
          received: end.members[i].received,
          end: end.members[i].energy,
        },
      };
    }),
    warnings,
  };
}
