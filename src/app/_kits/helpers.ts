/**
 * Small builders shared by the kits.
 *
 * `normalFrames` follows how gcsim (https://github.com/genshinsim/gcsim, internal/frames,
 * AGPL-3.0-or-later, Copyright (c) 2021 The gcsim contributors) builds cancel frames of normal
 * attacks, see THIRD_PARTY_NOTICES.md.
 */
import {
  AttackType,
  CharacterKitInput,
  Element,
  Frame,
  HitDef,
  Listener,
  ParticleElement,
  Reaction,
  ScalingStat,
} from '../_engine/calc/types';

export type Skill = 'combat1' | 'combat2' | 'combat3' | 'passive1' | 'passive2' | 'passive3';

/** The attacks a character deals themselves, as opposed to reaction damage */
export const ATTACKS: AttackType[] = ['normal', 'charged', 'plunge', 'skill', 'burst'];

export const LUNAR: Reaction[] = ['lunar-charged', 'lunar-crystallize', 'lunar-bloom'];

/** Reads `param1`, ... of a talent at the character's talent level, passives have one level */
export function talentReader({ data, talents }: CharacterKitInput) {
  const levels: Partial<Record<Skill, number>> = {
    combat1: talents.normal,
    combat2: talents.skill,
    combat3: talents.burst,
  };
  return (skill: Skill, param: string): number => {
    const value = data.skills?.[skill]?.attributes?.parameters[param]?.[(levels[skill] ?? 1) - 1];
    if (value === undefined) {
      throw new Error(`${data.profile.name} has no ${skill}.${param}`);
    }
    return value;
  };
}

/** The particle counts the game data has for one drop, smallest first */
export function particleCounts({ data, attacks }: CharacterKitInput, key: string): number[] {
  const counts = attacks.particles.filter((drop) => drop.key === key).map((drop) => drop.count);
  if (!counts.length) {
    throw new Error(`${data.profile.name} has no particle data for ${key}`);
  }
  return counts.sort((a, b) => a - b);
}

/**
 * Particles from the owner's matching hits, at most once per cooldown. Like other chance
 * conditions, a chance to drop counts as met, `count` is the average amount
 */
export function particleDrop(
  element: ParticleElement,
  count: number,
  cooldown: Frame,
  matches: (hit: HitDef) => boolean
): Listener {
  return {
    on: 'damage',
    run: (event, context) => {
      const own = event.member === context.owner && matches(event.hit);
      if (own && context.offCooldown('particles', cooldown)) {
        context.particles(count, element);
      }
    },
  };
}

export type Application = Pick<HitDef, 'element' | 'gauge' | 'icd' | 'blunt'>;

/** Looks up how an attack applies its element in the character's game data */
export function attackReader({ data, attacks }: CharacterKitInput) {
  return (key: string): Application => {
    const attack = attacks.attacks[key];
    if (!attack) {
      throw new Error(`${data.profile.name} has no attack data for ${key}`);
    }
    const { element, gauge, icdTag, icdGroup, blunt } = attack;
    return {
      element,
      gauge,
      blunt,
      ...(icdTag ? { icd: { tag: icdTag, group: icdGroup } } : {}),
    };
  };
}

/** A hit with only an element applies no aura, which suits physical and direct hits */
export function hit(
  offset: Frame,
  attackType: AttackType,
  application: Element | Application,
  parts: [ScalingStat, number][],
  extra: Partial<HitDef> = {}
): HitDef {
  return {
    offset,
    attackType,
    ...(typeof application === 'string' ? { element: application } : application),
    scaling: parts.map(([stat, multiplier]) => ({ stat, multiplier })),
    ...extra,
  };
}

/**
 * Cancel frames of a normal attack, as gcsim sets them: skill, burst and swap can follow from the
 * hitmark, `next` is the following attack of the string and everything else waits for the end
 */
export function normalFrames(
  hitmark: Frame,
  end: Frame,
  next: Record<string, Frame>
): { default: Frame; [ability: string]: Frame } {
  return {
    default: end,
    skill: hitmark,
    'skill.hold': hitmark,
    'skill.ultimate': hitmark,
    burst: hitmark,
    swap: hitmark,
    ...next,
  };
}
