/** The kits the calculator knows, by character, weapon and artifact set id */
import { KitRegistry } from '../_engine/calc/types';
import { aubadeOfMorningstarAndMoon } from './artifacts/aubadeofmorningstarandmoon/aubadeofmorningstarandmoon';
import { nightOfTheSkysUnveiling } from './artifacts/nightoftheskysunveiling/nightoftheskysunveiling';
import { silkenMoonsSerenade } from './artifacts/silkenmoonsserenade/silkenmoonsserenade';
import { columbina } from './characters/columbina/columbina';
import { illuga } from './characters/illuga/illuga';
import { linnea } from './characters/linnea/linnea';
import { zibai } from './characters/zibai/zibai';
import { favoniusCodex } from './weapons/favoniuscodex/favoniuscodex';
import { favoniusLance } from './weapons/favoniuslance/favoniuslance';
import { favoniusWarbow } from './weapons/favoniuswarbow/favoniuswarbow';
import { goldenFrostboundOath } from './weapons/goldenfrostboundoath/goldenfrostboundoath';
import { lightbearingMoonshard } from './weapons/lightbearingmoonshard/lightbearingmoonshard';

export const KITS: KitRegistry = {
  characters: {
    10000125: { kit: columbina, moonsign: true },
    10000126: { kit: zibai, moonsign: true },
    10000127: { kit: illuga, moonsign: true },
    10000130: { kit: linnea, moonsign: true },
  },
  weapons: {
    11519: lightbearingMoonshard,
    13407: favoniusLance,
    14401: favoniusCodex,
    15401: favoniusWarbow,
    15516: goldenFrostboundOath,
  },
  sets: {
    15041: nightOfTheSkysUnveiling,
    15042: silkenMoonsSerenade,
    15043: aubadeOfMorningstarAndMoon,
  },
};
