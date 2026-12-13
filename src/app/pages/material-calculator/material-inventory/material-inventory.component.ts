import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { combineLatest, map } from 'rxjs';
import { LevelingCost } from '../../../_models/calculator';
import { MaterialType } from '../../../_models/enum';
import { CalculatorStateService } from '../../../_services/calculator-state.service';
import { GoodService } from '../../../_services/good.service';
import { MaterialService } from '../../../_services/material.service';
import { MaterialCostDisplayComponent } from '../material-cost-display/material-cost-display.component';

const HIDDEN_INVENTORY_IDS = new Set([112001, 113021]);

@Component({
  selector: 'app-material-inventory',
  standalone: true,
  imports: [CommonModule, MaterialCostDisplayComponent],
  templateUrl: './material-inventory.component.html',
  styleUrls: ['../calculator-table.css'],
})
export class MaterialInventoryComponent {
  /**
   * Every material at zero need, so the shared tables list the whole catalogue.
   * Crystals are only listed when a craft recipe uses them.
   */
  allMaterials$ = combineLatest([
    this.materialService.getMaterials(),
    this.materialService.getMaterialCrafts(),
  ]).pipe(
    map(([materials, crafts]): LevelingCost => {
      const craftIngredientIds = new Set(
        crafts.flatMap((craft) => craft.recipe.map((item) => item.id))
      );
      return {
        materials: materials
          .filter((m) => !HIDDEN_INVENTORY_IDS.has(m.id))
          .filter((m) => m.type !== MaterialType.CRYSTAL || craftIngredientIds.has(m.id))
          .map((m) => ({ materialId: m.id, materialName: m.name, quantity: 0 })),
        totalMora: 0,
      };
    })
  );

  owned$ = this.calculatorState.inventory$.pipe(map((inventory) => inventory.ownedMaterials));

  goodMessage = '';
  goodWarnings: string[] = [];
  goodError = '';

  constructor(
    private materialService: MaterialService,
    private calculatorState: CalculatorStateService,
    private goodService: GoodService
  ) {}

  onOwnedChange(change: { materialId: number; quantity: number }): void {
    this.calculatorState.setOwnedMaterial(change.materialId, change.quantity);
  }

  exportGood(): void {
    this.resetGoodMessages();
    this.goodService.exportInventory().subscribe({
      next: (warnings) => {
        this.goodMessage = 'A GOOD fájl letöltve.';
        this.goodWarnings = warnings;
      },
      error: (error: Error) => (this.goodError = error.message),
    });
  }

  onGoodFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }

    this.resetGoodMessages();
    this.goodService.importFile(file).subscribe({
      next: ({ data, warnings }) => {
        const summary = `${data.characters.length} karakter, ${data.weapons.length} fegyver, ${data.artifacts.length} artifakt és ${Object.keys(data.ownedMaterials).length} anyag`;
        if (
          !confirm(
            `A fájlból ${summary} kerül be. A karakterek és fegyverek a meglévő bejegyzésekre frissülnek (a célszintjük csak akkor nő, ha a fájlban magasabb érték van), az artifaktok és az anyagok pedig teljesen lecserélődnek. A craftolható fegyvereknél csak a refine frissül, a hiányzó fegyverek hozzáadódnak. Folytatod?`
          )
        ) {
          return;
        }
        this.calculatorState.importInventory(data);
        const craftableNote = data.craftables.length
          ? ` Ebből ${data.craftables.length} fegyver a craftolható listára is bekerült.`
          : '';
        this.goodMessage = `Importálva: ${summary}.${craftableNote}`;
        this.goodWarnings = warnings;
      },
      error: (error: Error) => (this.goodError = error.message),
    });
  }

  private resetGoodMessages(): void {
    this.goodMessage = '';
    this.goodWarnings = [];
    this.goodError = '';
  }
}
