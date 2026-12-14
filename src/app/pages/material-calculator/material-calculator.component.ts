import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { PageTitleComponent } from '../../_components/page-title/page-title.component';
import { InfoTooltipComponent } from '../../_components/info-tooltip/info-tooltip.component';

/** Shared frame for the material calculator tabs; each tab is a child route */
@Component({
  selector: 'app-material-calculator',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, PageTitleComponent, InfoTooltipComponent],
  templateUrl: './material-calculator.component.html',
  styleUrl: './material-calculator.component.css',
})
export class MaterialCalculatorComponent {
  private readonly router = inject(Router);

  private isOverviewRoute(): boolean {
    return this.router.isActive('/material-calculator', {
      paths: 'exact',
      queryParams: 'ignored',
      fragment: 'ignored',
      matrixParams: 'ignored',
    });
  }

  /** The number explanation only applies to the overview tab */
  readonly isOverview = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => this.isOverviewRoute())
    ),
    { initialValue: this.isOverviewRoute() }
  );
}
