import { glimmerDamageShares, hitDamage, transformativeDamage } from './damage';
import { ActiveBuff } from './stat-context';
import {
  AttackRow,
  Buff,
  BuffUse,
  DEFAULT_ENEMY,
  Enemy,
  GlimmerRow,
  HitReaction,
  MemberSetup,
  ReactionSpec,
  Rotation,
  RotationRow,
  RowResult,
  RowVariant,
  TeamResult,
  TransformativeRow,
} from './types';

/** Partial uptimes double the number of variants of a row, so they are capped */
const MAX_PARTIAL_BUFFS = 4;

type BuffIndex = Map<string, { buff: Buff; owner: number }>;

/** One combination of buff uptimes and its probability */
type UptimeVariant = { weight: number; active: ActiveBuff[] };

/**
 * Evaluates a rotation for a team and returns expected damage per row and per member.
 * Pure: the same input always gives the same output, so it can be called repeatedly to
 * compare builds (swap a member, add a substat roll, raise a talent).
 */
export function evaluateRotation(
  team: MemberSetup[],
  rotation: Rotation,
  enemy: Enemy = DEFAULT_ENEMY
): TeamResult {
  const index = indexBuffs(team);
  const permanent = team.flatMap((member, owner) =>
    member.permanent.map((buff) => ({ buff, owner, stacks: 1 }))
  );

  const rows = rotation.rows.map((row, i) => {
    const uses = [...(rotation.buffs ?? []), ...(row.buffs ?? [])];
    const variants = expandUptime(permanent, uses, index);
    return evaluateRow(team, row, i, variants, enemy);
  });

  const damages = team.map(() => 0);
  for (const row of rows) {
    for (const [member, damage] of Object.entries(row.damageByMember)) {
      damages[Number(member)] += damage;
    }
  }
  const totalDamage = damages.reduce((sum, damage) => sum + damage, 0);

  return {
    duration: rotation.duration,
    totalDamage,
    dps: totalDamage / rotation.duration,
    perMember: team.map((member, i) => ({
      name: member.name,
      damage: damages[i],
      dps: damages[i] / rotation.duration,
      share: totalDamage > 0 ? damages[i] / totalDamage : 0,
    })),
    rows,
  };
}

function indexBuffs(team: MemberSetup[]): BuffIndex {
  const index: BuffIndex = new Map();
  team.forEach((member, owner) => {
    for (const buff of [...member.permanent, ...member.buffs]) {
      if (index.has(buff.id)) {
        throw new Error(`Duplicate buff id: ${buff.id}`);
      }
      index.set(buff.id, { buff, owner });
    }
  });
  return index;
}

/** Splits the partial uptimes into with / without combinations, weighted by probability */
function expandUptime(permanent: ActiveBuff[], uses: BuffUse[], index: BuffIndex): UptimeVariant[] {
  const certain: ActiveBuff[] = [...permanent];
  const partial: { active: ActiveBuff; uptime: number }[] = [];

  for (const use of uses) {
    const entry = index.get(use.id);
    if (!entry) {
      throw new Error(`Unknown buff: ${use.id}`);
    }
    const uptime = use.uptime ?? 1;
    if (uptime <= 0) {
      continue;
    }
    const active = { buff: entry.buff, owner: entry.owner, stacks: use.stacks ?? 1 };
    if (uptime >= 1) {
      certain.push(active);
    } else {
      partial.push({ active, uptime });
    }
  }

  if (partial.length > MAX_PARTIAL_BUFFS) {
    throw new Error(`At most ${MAX_PARTIAL_BUFFS} partial buffs per row`);
  }

  const variants: UptimeVariant[] = [];
  for (let mask = 0; mask < 1 << partial.length; mask++) {
    let weight = 1;
    const active = [...certain];
    partial.forEach((p, i) => {
      if (mask & (1 << i)) {
        weight *= p.uptime;
        active.push(p.active);
      } else {
        weight *= 1 - p.uptime;
      }
    });
    variants.push({ weight, active });
  }
  return variants;
}

/** A reaction with a trigger rate becomes a with / without pair of weighted outcomes */
function reactionWeights(spec?: ReactionSpec): [HitReaction | 'none', number][] {
  if (!spec || spec.rate <= 0) {
    return [['none', 1]];
  }
  const rate = Math.min(spec.rate, 1);
  return rate >= 1
    ? [[spec.reaction, 1]]
    : [
        [spec.reaction, rate],
        ['none', 1 - rate],
      ];
}

function weighted(variants: RowVariant[]): number {
  return variants.reduce((sum, variant) => sum + variant.weight * variant.expected, 0);
}

function evaluateRow(
  team: MemberSetup[],
  row: RotationRow,
  index: number,
  uptimes: UptimeVariant[],
  enemy: Enemy
): RowResult {
  switch (row.kind) {
    case 'transformative':
      return transformativeRow(team, row, index, uptimes, enemy);
    case 'glimmer':
      return glimmerRow(team, row, index, uptimes, enemy);
    default:
      return attackRow(team, row, index, uptimes, enemy);
  }
}

function attackRow(
  team: MemberSetup[],
  row: AttackRow,
  index: number,
  uptimes: UptimeVariant[],
  enemy: Enemy
): RowResult {
  const setup = team[row.member];
  const hit = setup.hits[row.hit];
  if (!hit) {
    throw new Error(`${setup.name} has no hit named ${row.hit}`);
  }
  const count = row.count ?? 1;

  const variants: RowVariant[] = [];
  for (const uptime of uptimes) {
    for (const [reaction, weight] of reactionWeights(row.reaction)) {
      const { nonCrit, expected } = hitDamage(
        row.member,
        setup,
        hit,
        uptime.active,
        reaction,
        enemy
      );
      variants.push({ weight: uptime.weight * weight, reaction, nonCrit, expected });
    }
  }

  const damage = count * weighted(variants);
  return {
    index,
    label: row.label ?? `${setup.name}.${row.hit}`,
    member: row.member,
    count,
    damage,
    damageByMember: { [row.member]: damage },
    variants,
  };
}

function transformativeRow(
  team: MemberSetup[],
  row: TransformativeRow,
  index: number,
  uptimes: UptimeVariant[],
  enemy: Enemy
): RowResult {
  const setup = team[row.member];
  const count = row.count ?? 1;

  const variants: RowVariant[] = [];
  for (const uptime of uptimes) {
    for (const [chain, weight] of reactionWeights(row.chain)) {
      const { nonCrit, expected } = transformativeDamage(
        row.member,
        setup,
        row,
        uptime.active,
        chain,
        enemy
      );
      variants.push({
        weight: uptime.weight * weight,
        reaction: chain === 'none' ? row.reaction : chain,
        nonCrit,
        expected,
      });
    }
  }

  const damage = count * weighted(variants);
  return {
    index,
    label: row.label ?? `${setup.name}.${row.reaction}`,
    member: row.member,
    count,
    damage,
    damageByMember: { [row.member]: damage },
    variants,
  };
}

function glimmerRow(
  team: MemberSetup[],
  row: GlimmerRow,
  index: number,
  uptimes: UptimeVariant[],
  enemy: Enemy
): RowResult {
  const count = row.count ?? 1;
  const damageByMember: Record<number, number> = {};
  const variants: RowVariant[] = [];

  for (const uptime of uptimes) {
    for (const [chain, weight] of reactionWeights(row.chain)) {
      const variantWeight = uptime.weight * weight;
      const { total, shares } = glimmerDamageShares(team, row, uptime.active, chain, enemy);
      for (const share of shares) {
        damageByMember[share.member] =
          (damageByMember[share.member] ?? 0) +
          count * variantWeight * share.share * share.damage.expected;
      }
      variants.push({
        weight: variantWeight,
        reaction: chain === 'none' ? row.reaction : chain,
        nonCrit: total.nonCrit,
        expected: total.expected,
      });
    }
  }

  return {
    index,
    label: row.label ?? row.reaction,
    count,
    damage: count * weighted(variants),
    damageByMember,
    variants,
  };
}
