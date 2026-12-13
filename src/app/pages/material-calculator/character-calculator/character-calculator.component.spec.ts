import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { createDefaultCharacterProgress, TRAVELER_ID } from '../../../_models/calculator';
import { CharacterProfile } from '../../../_models/character';
import { ElementType, QualityType, StatType, WeaponType } from '../../../_models/enum';
import { CalculatorStateService } from '../../../_services/calculator-state.service';
import { CharacterService } from '../../../_services/character.service';
import { FilterService } from '../../../_services/filter.service';
import { ImageService } from '../../../_services/image.service';
import { MaterialCalculationService } from '../../../_services/material-calculation.service';
import { StorageService } from '../../../_services/storage.service';
import {
  CharacterCalculatorComponent,
  isCharacterGoalReached,
} from './character-calculator.component';
import { isLevelGoalReached } from '../level-options';

describe('character calculator goals', () => {
  const completed = {
    ...createDefaultCharacterProgress(1),
    currentLevel: 70,
    goalLevel: 70,
    currentAscension: 4,
    goalAscension: 4,
    normalSkillLevel: 9,
    elementalSkillLevel: 9,
    burstLevel: 9,
  };

  it('distinguishes an ascension goal at the same level', () => {
    expect(isLevelGoalReached(completed)).toBeTrue();
    expect(isLevelGoalReached({ ...completed, goalAscension: 5 })).toBeFalse();
  });

  it('requires every talent goal as well as the level goal', () => {
    expect(isCharacterGoalReached(completed)).toBeTrue();
    expect(isCharacterGoalReached({ ...completed, burstLevel: 8 })).toBeFalse();
    expect(isCharacterGoalReached({ ...completed, currentLevel: 69 })).toBeFalse();
  });
});

describe('character calculator filters', () => {
  let component: CharacterCalculatorComponent;
  const profile: CharacterProfile = {
    id: TRAVELER_ID,
    name: 'Lumine',
    normalizedName: 'lumine',
    title: '',
    description: '',
    weaponType: WeaponType.SWORD_ONE_HAND,
    qualityType: QualityType.ORANGE,
    rarity: 5,
    birthdaymmdd: '',
    elementType: ElementType.NONE,
    affiliation: '',
    substatType: StatType.ATK,
    constellation: '',
    costs: { ascend1: [], ascend2: [], ascend3: [], ascend4: [], ascend5: [], ascend6: [] },
    images: {},
    sortId: 0,
  };
  const rows = [
    {
      key: 'anemo',
      name: 'Traveler (Anemo)',
      normalizedName: 'lumine',
      profile,
      progress: createDefaultCharacterProgress(TRAVELER_ID, ElementType.ANEMO),
    },
    {
      key: 'geo',
      name: 'Traveler (Geo)',
      normalizedName: 'lumine',
      profile,
      progress: {
        ...createDefaultCharacterProgress(TRAVELER_ID, ElementType.GEO),
        currentLevel: 90,
        currentAscension: 6,
        normalSkillLevel: 9,
        elementalSkillLevel: 9,
        burstLevel: 9,
      },
    },
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: CharacterService, useValue: { getCharacters: () => of([]) } },
        { provide: CalculatorStateService, useValue: { inventory$: of({ characters: [] }) } },
        { provide: MaterialCalculationService, useValue: {} },
        { provide: ImageService, useValue: {} },
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: Location, useValue: {} },
        { provide: FilterService, useValue: new FilterService(new StorageService()) },
      ],
    });
    component = TestBed.runInInjectionContext(() => new CharacterCalculatorComponent());
  });

  it('combines case-insensitive name search and the requested filters', () => {
    component.searchTerm = 'traveler';
    component.filters = {
      status: ['Hiányzik'],
      elements: ['Anemo'],
      weapons: ['Sword'],
      rarity: ['5'],
    };
    expect(component.filteredRows(rows).map((row) => row.key)).toEqual(['anemo']);
    component.filters['rarity'] = ['4'];
    expect(component.filteredRows(rows)).toEqual([]);
  });

  it('uses the Traveler entry element and responds to goal changes', () => {
    component.filters = { status: ['Teljesítve'], elements: ['Geo'] };
    expect(component.filteredRows(rows).map((row) => row.key)).toEqual(['geo']);
    const updated = rows.map((row) => ({
      ...row,
      progress: { ...row.progress, burstLevel: 8 },
    }));
    expect(component.filteredRows(updated)).toEqual([]);
  });
});
