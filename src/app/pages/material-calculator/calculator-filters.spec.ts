import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import {
  createDefaultCraftableProgress,
  createDefaultWeaponProgress,
} from '../../_models/calculator';
import { QualityType, WeaponType } from '../../_models/enum';
import { Weapon } from '../../_models/weapons';
import { CalculatorStateService } from '../../_services/calculator-state.service';
import { FilterService } from '../../_services/filter.service';
import { ImageService } from '../../_services/image.service';
import { MaterialCalculationService } from '../../_services/material-calculation.service';
import { MaterialService } from '../../_services/material.service';
import { StorageService } from '../../_services/storage.service';
import { WeaponService } from '../../_services/weapon.service';
import { CraftableCalculatorComponent } from './craftable-calculator/craftable-calculator.component';
import { WeaponCalculatorComponent } from './weapon-calculator/weapon-calculator.component';

describe('weapon calculator filters', () => {
  const weapon: Weapon = {
    id: 1,
    name: 'Test Sword',
    normalizedName: 'testsword',
    description: '',
    weaponType: WeaponType.SWORD_ONE_HAND,
    qualityType: QualityType.PURPLE,
    rarity: 4,
    story: '',
    costs: { ascend1: [], ascend2: [], ascend3: [], ascend4: [] },
    images: { filename_icon: '', filename_awakenIcon: '', filename_gacha: '' },
    sortOrder: 0,
    stats: {},
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: WeaponService, useValue: { getWeapons: () => of([]) } },
        {
          provide: MaterialService,
          useValue: { getMaterials: () => of([]), getMaterialCrafts: () => of([]) },
        },
        {
          provide: CalculatorStateService,
          useValue: { inventory$: of({ weapons: [], craftables: [] }) },
        },
        { provide: MaterialCalculationService, useValue: {} },
        { provide: ImageService, useValue: {} },
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: {} },
        { provide: Location, useValue: {} },
        { provide: FilterService, useValue: new FilterService(new StorageService()) },
      ],
    });
  });

  it('filters weapons by name, type, rarity and ascension-aware goal status', () => {
    const component = TestBed.runInInjectionContext(() => new WeaponCalculatorComponent());
    const progress = {
      ...createDefaultWeaponProgress(weapon.id, 70),
      currentLevel: 70,
      currentAscension: 4,
      goalAscension: 5,
    };
    const row = { weapon, progress, name: weapon.name, iconUrl: '', levelOptions: [] };
    component.searchTerm = 'sWoRd';
    component.filters = { status: ['Hiányzik'], weapons: ['Sword'], rarity: ['4'] };
    expect(component.filteredRows([row])).toEqual([row]);
    component.filters = { status: ['Teljesítve'] };
    expect(component.filteredRows([row])).toEqual([]);
    expect(
      component.filteredRows([{ ...row, progress: { ...progress, currentAscension: 5 } }]).length
    ).toBe(1);
  });

  it('filters craftables by their refinement goal and weapon properties', () => {
    const component = TestBed.runInInjectionContext(() => new CraftableCalculatorComponent());
    const progress = {
      ...createDefaultCraftableProgress(weapon.id),
      currentRefine: 3,
      goalRefine: 3,
    };
    const row = {
      weapon,
      progress,
      billetId: 1,
      billetName: 'Billet',
      billetsPerCraft: 1,
      iconUrl: '',
    };
    component.searchTerm = 'test';
    component.filters = { status: ['Teljesítve'], weapons: ['Sword'], rarity: ['4'] };
    expect(component.filteredRows([row])).toEqual([row]);
    expect(component.filteredRows([{ ...row, progress: { ...progress, goalRefine: 4 } }])).toEqual(
      []
    );
    component.filters = { weapons: ['Bow'] };
    expect(component.filteredRows([row])).toEqual([]);
  });
});
