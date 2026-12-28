/** The kits the calculator knows, by character, weapon and artifact set id */
import { KitRegistry } from '../types';
import { columbina } from './columbina';
import { illuga } from './illuga';
import { linnea } from './linnea';
import { aubadeOfMorningstarAndMoon, nightOfTheSkysUnveiling, silkenMoonsSerenade } from './sets';
import { favonius, goldenFrostboundOath, lightbearingMoonshard } from './weapons';
import { zibai } from './zibai';

export const KITS: KitRegistry = {
  characters: {
    10000125: { kit: columbina, moonsign: true },
    10000126: { kit: zibai, moonsign: true },
    10000127: { kit: illuga, moonsign: true },
    10000130: { kit: linnea, moonsign: true },
  },
  weapons: {
    11519: lightbearingMoonshard,
    13407: favonius, // Favonius Lance
    14401: favonius, // Favonius Codex
    15401: favonius, // Favonius Warbow
    15516: goldenFrostboundOath,
  },
  sets: {
    15041: nightOfTheSkysUnveiling,
    15042: silkenMoonsSerenade,
    15043: aubadeOfMorningstarAndMoon,
  },
};
