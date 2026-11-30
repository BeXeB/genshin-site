import { Buff, Enemy, HitDef, HitStat, MemberSetup, MemberStat, Modifier } from './types';

export type Stats = Partial<Record<MemberStat | HitStat, number>>;

/** A member whose stats come from one permanent self buff, for hand-calculated tests */
export function member(
  name: string,
  level: number,
  stats: Stats,
  hits: Record<string, HitDef> = {},
  buffs: Buff[] = [],
  permanent: Buff[] = []
): MemberSetup {
  const modifiers: Modifier[] = Object.entries(stats).map(([stat, value]) => ({
    stat: stat as MemberStat | HitStat,
    value,
  }));
  return {
    name,
    level,
    permanent: [{ id: `${name}.stats`, target: 'self', modifiers }, ...permanent],
    buffs,
    hits,
  };
}

/** Level 100 enemy with the default 10% RES */
export const enemy: Enemy = { level: 100, resistance: {} };

/** Level 90 against the level 100 enemy: 190 / (190 + 200) */
export const DEF_90_VS_100 = 190 / 390;

export const hydroSkill: HitDef = {
  attackType: 'skill',
  element: 'hydro',
  components: [{ stat: 'atk', multiplier: 2 }],
};
