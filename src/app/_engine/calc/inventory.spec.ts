import {
  createDefaultCharacterProgress,
  createDefaultWeaponProgress,
} from '../../_models/calculator';
import { ElementType } from '../../_models/enum';
import { memberFromInventory, OwnedGear } from './inventory';
import { DRAGONS_BANE, ILLUGA, illugaSetup } from './test-data';

describe('memberFromInventory', () => {
  const inventory = (): OwnedGear => {
    const [flower] = illugaSetup().artifacts;
    const artifact = { ...flower, instanceId: 'a', lock: false };
    return {
      characters: [
        {
          ...createDefaultCharacterProgress(ILLUGA),
          constellation: 6,
          currentLevel: 95,
          currentAscension: 6,
          elementalSkillLevel: 10,
        },
      ],
      weapons: [
        {
          ...createDefaultWeaponProgress(DRAGONS_BANE, 90),
          currentLevel: 90,
          currentAscension: 6,
          location: { characterId: ILLUGA },
        },
      ],
      artifacts: [{ ...artifact, location: { characterId: ILLUGA } }, artifact],
    };
  };

  it('takes the current build and only the equipped items', () => {
    const member = memberFromInventory(inventory(), { characterId: ILLUGA });

    expect(member).toEqual({
      characterId: ILLUGA,
      level: 95,
      ascension: 6,
      constellation: 6,
      talents: { normal: 1, skill: 10, burst: 1 },
      weapon: { weaponId: DRAGONS_BANE, level: 90, ascension: 6, refinement: 1 },
      artifacts: illugaSetup().artifacts,
    });
  });

  it('refuses a character that is missing or unarmed', () => {
    const owned = inventory();
    expect(() =>
      memberFromInventory(owned, { characterId: ILLUGA, element: ElementType.GEO })
    ).toThrowError(/not in the inventory/);
    owned.weapons = [];
    expect(() => memberFromInventory(owned, { characterId: ILLUGA })).toThrowError(/no weapon/);
  });
});
