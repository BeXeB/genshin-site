import { KITS } from '../../_kits';
import { MOONDRIFTS, SHIELD } from './combat/reactions';
import { buildDefs } from './registry';
import { columbinaSetup, illugaSetup, teamSetup, testData } from './test-data';
import { MemberSetup, Setup } from './types';

const data = testData();

function team(...members: MemberSetup[]): Setup {
  return { ...teamSetup(), team: members };
}

const effectIds = (def: { effects: { id: string }[] }) => def.effects.map((effect) => effect.id);

describe('elemental resonances', () => {
  it('needs two members of an element', () => {
    const defs = buildDefs(team(illugaSetup(), columbinaSetup()), data, KITS).defs;

    for (const def of defs) {
      expect(effectIds(def).filter((id) => id.startsWith('elementResonance.'))).toEqual([]);
    }
  });

  it('gives Soothing Water to the first Hydro member of the pair', () => {
    const party = team(columbinaSetup(), columbinaSetup(), illugaSetup(), illugaSetup());
    const [first, second] = buildDefs(party, data, KITS).defs;

    expect(effectIds(first)).toContain('elementResonance.hydro.hp');
    expect(effectIds(second)).not.toContain('elementResonance.hydro.hp');
  });

  it('gives the Geo buff to the whole team while a shield or Moondrifts is up', () => {
    const party = team(illugaSetup(), illugaSetup(), columbinaSetup(), columbinaSetup());
    const [first, second] = buildDefs(party, data, KITS).defs;

    const buff = first.effects.find((effect) => effect.id === 'elementResonance.geo.buff');
    expect(buff?.appliesTo).toBe('team');
    expect(buff?.while).toEqual([MOONDRIFTS, SHIELD]);
    expect(effectIds(second)).not.toContain('elementResonance.geo.buff');
  });

  it('shreds Geo RES from the first Geo member', () => {
    const party = team(illugaSetup(), illugaSetup(), columbinaSetup(), columbinaSetup());
    const [first, second] = buildDefs(party, data, KITS).defs;

    expect(effectIds(first)).toContain('elementResonance.geo.shred');
    expect(effectIds(second)).not.toContain('elementResonance.geo.shred');
  });

  it('needs a full party of four, so a pair on a three-member team gives nothing', () => {
    const defs = buildDefs(team(illugaSetup(), illugaSetup(), columbinaSetup()), data, KITS).defs;

    for (const def of defs) {
      expect(effectIds(def).filter((id) => id.startsWith('elementResonance.'))).toEqual([]);
    }
  });
});
