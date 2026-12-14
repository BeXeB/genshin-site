import { Component, OnInit } from '@angular/core';
import { Settings, SettingsService } from '../../_services/settings.service';
import { FormsModule } from '@angular/forms';
import { AsyncPipe } from '@angular/common';
import { map } from 'rxjs';
import { CalculatorStateService } from '../../_services/calculator-state.service';
import { GoodService } from '../../_services/good.service';

@Component({
  selector: 'app-settings',
  imports: [FormsModule, AsyncPipe],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent implements OnInit {
  settings: Settings | undefined;

  inventoryCounts$ = this.calculatorState.inventory$.pipe(
    map((inventory) => ({
      characters: inventory.characters.length,
      weapons: inventory.weapons.length,
      artifacts: inventory.artifacts.length,
    }))
  );

  goodMessage = '';
  goodWarnings: string[] = [];
  goodError = '';

  constructor(
    private settingsService: SettingsService,
    private calculatorState: CalculatorStateService,
    private goodService: GoodService
  ) {}

  ngOnInit(): void {
    this.settingsService.settings.subscribe((settings) => {
      this.settings = settings;
    });
  }

  toggleDetailed(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.settingsService.changeOption('detailed', checked);
  }

  onLevelChange(event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.settingsService.changeOption('talentlevel', value);
  }

  incrementLevel(): void {
    if (!this.settings) return;

    const newLevel = Math.min(this.settings.talentlevel + 1, 15);
    this.settingsService.changeOption('talentlevel', newLevel);
  }

  decrementLevel(): void {
    if (!this.settings) return;

    const newLevel = Math.max(this.settings.talentlevel - 1, 1);
    this.settingsService.changeOption('talentlevel', newLevel);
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
