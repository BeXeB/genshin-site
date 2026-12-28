import { ArtifactType, StatType } from './enum';

export const SUBSTAT_STATS: StatType[] = [
  StatType.HP,
  StatType.HP_P,
  StatType.ATK,
  StatType.ATK_P,
  StatType.DEF,
  StatType.DEF_P,
  StatType.ER,
  StatType.EM,
  StatType.CR,
  StatType.CD,
];

export const MAIN_STATS_BY_SLOT: Record<ArtifactType, StatType[]> = {
  [ArtifactType.FLOWER]: [StatType.HP],
  [ArtifactType.PLUME]: [StatType.ATK],
  [ArtifactType.SANDS]: [StatType.HP_P, StatType.DEF_P, StatType.ATK_P, StatType.EM, StatType.ER],
  [ArtifactType.GOBLET]: [
    StatType.HP_P,
    StatType.DEF_P,
    StatType.ATK_P,
    StatType.EM,
    StatType.PHYS_P,
    StatType.ANEMO_P,
    StatType.GEO_P,
    StatType.ELECTRO_P,
    StatType.HYDRO_P,
    StatType.PYRO_P,
    StatType.CRYO_P,
    StatType.DENDRO_P,
  ],
  [ArtifactType.CIRCLET]: [
    StatType.HP_P,
    StatType.DEF_P,
    StatType.ATK_P,
    StatType.EM,
    StatType.CR,
    StatType.CD,
    StatType.HB,
  ],
};

export type ArtifactSet = {
  id: number;
  name: string;
  normalizedName: string;

  rarityList: (1 | 2 | 3 | 4 | 5)[];
  effect1Pc?: string;
  effect2Pc?: string;
  effect4Pc?: string;

  flower?: ArtifactPiece;
  plume?: ArtifactPiece;
  sands?: ArtifactPiece;
  goblet?: ArtifactPiece;
  circlet?: ArtifactPiece;

  images: {
    filename_flower?: string;
    filename_plume?: string;
    filename_sands?: string;
    filename_goblet?: string;
    filename_circlet?: string;
  };
};

export type ArtifactPiece = {
  name: string;
  relicType: ArtifactType;
  description: string;
  story: string;
};
