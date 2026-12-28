/** Weapon passives */
import { WeaponKit } from '../types';

/** Favonius weapons only restore energy, which is not tracked */
export const favonius: WeaponKit = () => ({ effects: [] });
