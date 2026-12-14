import { Injectable } from '@angular/core';
import { combineLatest, from, map, Observable, switchMap, take } from 'rxjs';
import {
  GoodCatalog,
  fromGood,
  ImportedInventory,
  toGood,
  GoodConversion,
} from '../_engine/good-mapper';
import { ArtifactService } from './artifact.service';
import { CalculatorStateService } from './calculator-state.service';
import { CharacterService } from './character.service';
import { ExportService } from './export.service';
import { MaterialService } from './material.service';
import { WeaponService } from './weapon.service';

const EXPORT_FILENAME = 'genshin-inventory.good.json';
const EXPORT_SOURCE = 'Genshin Helper';

/** Exports the calculator inventory to, and imports it from, a GOOD v3 file */
@Injectable({
  providedIn: 'root',
})
export class GoodService {
  constructor(
    private characterService: CharacterService,
    private weaponService: WeaponService,
    private artifactService: ArtifactService,
    private calculatorState: CalculatorStateService,
    private exportService: ExportService,
    private materialService: MaterialService
  ) {}

  /** Downloads the inventory as a GOOD file and emits the notes about skipped entries */
  exportInventory(): Observable<string[]> {
    return this.loadCatalog().pipe(
      map((catalog) => {
        const { data, warnings } = toGood(
          this.calculatorState.getCurrentInventory(),
          catalog,
          EXPORT_SOURCE
        );
        this.exportService.downloadJson(data, EXPORT_FILENAME);
        return warnings;
      })
    );
  }

  /** Reads a GOOD file. Nothing is changed until the caller applies the result. */
  importFile(file: File): Observable<GoodConversion<ImportedInventory>> {
    return this.loadCatalog().pipe(
      switchMap((catalog) =>
        from(file.text()).pipe(map((text) => fromGood(parseJson(text), catalog)))
      )
    );
  }

  private loadCatalog(): Observable<GoodCatalog> {
    return combineLatest({
      characters: this.characterService.getCharacters(),
      weapons: this.weaponService.getWeapons(),
      artifactSets: this.artifactService.getArtifacts(),
      crafts: this.materialService.getMaterialCrafts(),
      materials: this.materialService.getMaterials(),
    }).pipe(
      take(1),
      map(({ crafts, ...catalog }) => ({
        ...catalog,
        craftableWeaponIds: new Set(crafts.map((craft) => craft.id)),
      }))
    );
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('A fájl nem érvényes JSON.');
  }
}
