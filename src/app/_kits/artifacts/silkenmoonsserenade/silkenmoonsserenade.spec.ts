import { buildDefs } from '../../../_engine/calc/registry';
import { simulate } from '../../../_engine/calc/simulate';
import { columbinaSetup, illugaSetup, testData } from '../../../_engine/calc/test-data';
import {
  Action,
  AbilityDef,
  CharacterDef,
  Element,
  MemberSetup,
  Setup,
} from '../../../_engine/calc/types';
import { ArtifactType, StatType } from '../../../_models/enum';
import { KITS } from '../../index';

const SILKEN = 15042;
const DEVOTION = 'gleamingMoon.devotion';

describe('Silken Moon’s Serenade', () => {
  const data = testData();

  const hit = (id: string, element: Element, gauge = 1): AbilityDef => ({
    id,
    frames: { default: 0 },
    hits: [{ offset: 0, attackType: 'skill', element, gauge, scaling: [] }],
    effects: [],
  });
  // large auras so the Lunar-Charged ticks keep going past the wearer's own hits
  const partner: CharacterDef = {
    abilities: [hit('electro', 'electro', 20), hit('hydro', 'hydro', 20)],
    effects: [],
  };

  const wearer: MemberSetup = {
    ...columbinaSetup(),
    artifacts: [
      {
        setId: SILKEN,
        slot: ArtifactType.FLOWER,
        rarity: 5,
        level: 20,
        mainStat: StatType.HP,
        substats: [],
      },
      {
        setId: SILKEN,
        slot: ArtifactType.PLUME,
        rarity: 5,
        level: 20,
        mainStat: StatType.ATK,
        substats: [],
      },
      {
        setId: SILKEN,
        slot: ArtifactType.SANDS,
        rarity: 5,
        level: 20,
        mainStat: StatType.ATK_P,
        substats: [],
      },
      {
        setId: SILKEN,
        slot: ArtifactType.GOBLET,
        rarity: 5,
        level: 20,
        mainStat: StatType.ATK_P,
        substats: [],
      },
    ],
  };

  const wait = (frames: number): Action => ({ type: 'wait', frames });

  // the partner starts on the field, the wearer is in slot 1
  function run(actions: Action[]) {
    const setup: Setup = {
      team: [illugaSetup(), wearer],
      enemy: { level: 100, resistance: {} },
      duration: 900,
      actions,
    };
    const { defs } = buildDefs(setup, data, KITS);
    // keeps her kit for the listeners and moonsign, only her hits are replaced
    const columbina: CharacterDef = { ...defs[1], abilities: [hit('electro', 'electro', 20)] };
    return simulate(setup, data, [partner, columbina]);
  }

  it('keeps Devotion past the wearer hit, from the Lunar-Charged ticks she triggered', () => {
    // her hit at 50 gives Devotion until 530, the ticks at 59, 179 and 299 extend it to 779
    const { events } = run([
      { type: 'ability', member: 0, ability: 'hydro' },
      wait(20),
      { type: 'swap', member: 1 },
      wait(30),
      { type: 'ability', member: 1, ability: 'electro' },
      wait(500),
      { type: 'swap', member: 0 },
      wait(50),
      { type: 'ability', member: 0, ability: 'hydro' },
    ]);
    const probe = events.find((e) => e.label === 'hydro' && e.frame === 600);

    expect(probe?.activeEffects).toContain(DEVOTION);
  });

  it('does not give Devotion for Lunar-Charged ticks a partner triggered', () => {
    const { events } = run([
      { type: 'ability', member: 0, ability: 'hydro' },
      wait(50),
      { type: 'ability', member: 0, ability: 'electro' },
    ]);
    const ticks = events.filter((e) => e.label === 'lunar-charged');

    expect(ticks.length).toBeGreaterThan(0);
    ticks.forEach((e) => expect(e.activeEffects).not.toContain(DEVOTION));
  });
});
