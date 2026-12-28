/** The kits the calculator knows, by character, weapon and artifact set id */
import { KitRegistry } from '../types';
import { illuga } from './illuga';
import { silkenMoonsSerenade } from './sets';
import { favonius } from './weapons';

export const KITS: KitRegistry = {
  characters: {
    10000127: { kit: illuga, moonsign: true },
  },
  weapons: {
    13407: favonius, // Favonius Lance
  },
  sets: {
    15042: silkenMoonsSerenade,
  },
};
