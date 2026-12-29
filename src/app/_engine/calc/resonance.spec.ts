import { KITS } from '../../_kits';
import { MOONDRIFTS } from './combat/reactions';
import { buildDefs } from './registry';
import { columbinaSetup, illugaSetup, teamSetup, testData } from './test-data';
import { MemberSetup, Setup } from './types';

const data = testData();

function team(...members: MemberSetup[]): Setup {
  return { ...teamSetup(), team: members };
}

const withToggles = (member: MemberSetup, toggles: Record<string, boolean>): MemberSetup => ({
  ...member,
  toggles,
});

const effectIds = (def: { effects: { id: string }[] }) => def.effects.map((effect) => effect.id);

describe('elemental resonances', () => {
  it('needs two members of an element', () => {
    const defs = buildDefs(team(illugaSetup(), columbinaSetup()), data, KITS).defs;

    for (const def of defs) {
      expect(effectIds(def).filter((id) => id.startsWith('elementResonance.'))).toEqual([]);
    }
  });

  it('gives Soothing Water to the first Hydro member of the pair', () => {
    const [first, second] = buildDefs(team(columbinaSetup(), columbinaSetup()), data, KITS).defs;

    expect(effectIds(first)).toContain('elementResonance.hydro.hp');
    expect(effectIds(second)).not.toContain('elementResonance.hydro.hp');
  });

  it('gives the Geo buff to the whole team once any member is shielded', () => {
    const [first, second] = buildDefs(
      team(withToggles(illugaSetup(), { shielded: true }), illugaSetup()),
      data,
      KITS
    ).defs;

    const buff = first.effects.find((effect) => effect.id === 'elementResonance.geo.buff');
    expect(buff?.appliesTo).toBe('team');
    expect(buff?.while).toBeUndefined();
    expect(effectIds(second)).not.toContain('elementResonance.geo.buff');
  });

  it('gives the Geo buff only while Moondrifts are on the field when nothing is shielded', () => {
    const [first] = buildDefs(team(illugaSetup(), illugaSetup()), data, KITS).defs;

    const buff = first.effects.find((effect) => effect.id === 'elementResonance.geo.buff');
    expect(buff?.while).toBe(MOONDRIFTS);
  });

  it('shreds Geo RES from the first Geo member when a shield is up', () => {
    const [first, second] = buildDefs(
      team(withToggles(illugaSetup(), { shielded: true }), illugaSetup()),
      data,
      KITS
    ).defs;

    expect(effectIds(first)).toContain('elementResonance.geo.shred');
    expect(effectIds(second)).not.toContain('elementResonance.geo.shred');
  });
});
