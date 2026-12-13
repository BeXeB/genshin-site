import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FiltersComponent } from '../../_components/filters/filters.component';
import { WeaponTypeLabel } from '../../_models/enum';
import { FilterGroup, PageFilters } from '../../_models/filters';
import { Weapon } from '../../_models/weapons';
import { FilterService } from '../../_services/filter.service';

export const STATUS_FILTER: FilterGroup = {
  label: 'Állapot',
  key: 'status',
  options: ['Teljesítve', 'Hiányzik'],
};
export const WEAPON_TYPE_FILTER: FilterGroup = {
  label: 'Fegyverek',
  key: 'weapons',
  options: ['Sword', 'Claymore', 'Polearm', 'Bow', 'Catalyst'],
};
export const RARITY_FILTER: FilterGroup = {
  label: 'Ritkaság',
  key: 'rarity',
  options: ['5', '4', '3', '2', '1'],
};

export function filterWeaponRows<T>(
  filterService: FilterService,
  rows: T[],
  searchTerm: string,
  filters: PageFilters,
  weaponOf: (row: T) => Weapon | undefined,
  nameOf: (row: T) => string,
  goalReached: (row: T) => boolean
): T[] {
  return filterService.filter(rows, searchTerm.trim(), nameOf, filters, {
    status: (row, values) => values.includes(goalReached(row) ? 'Teljesítve' : 'Hiányzik'),
    weapons: (row, values) => {
      const weapon = weaponOf(row);
      return weapon !== undefined && values.includes(WeaponTypeLabel[weapon.weaponType]);
    },
    rarity: (row, values) => {
      const weapon = weaponOf(row);
      return weapon !== undefined && values.includes(String(weapon.rarity));
    },
  });
}

@Component({
  selector: 'app-calculator-filters',
  standalone: true,
  imports: [FormsModule, FiltersComponent],
  template: `
    <div class="calculator-filters">
      <input
        type="search"
        [placeholder]="placeholder"
        [attr.aria-label]="placeholder"
        [ngModel]="searchTerm"
        (ngModelChange)="searchTermChange.emit($event)"
      />
      <app-filters
        [groups]="groups"
        [filters]="filters"
        (filtersChange)="filtersChange.emit($event)"
      />
    </div>
  `,
  styleUrls: ['./calculator-table.css'],
})
export class CalculatorFiltersComponent {
  @Input() placeholder = '';
  @Input() searchTerm = '';
  @Input() filters: PageFilters = {};
  @Input() groups: FilterGroup[] = [];
  @Output() searchTermChange = new EventEmitter<string>();
  @Output() filtersChange = new EventEmitter<PageFilters>();
}
