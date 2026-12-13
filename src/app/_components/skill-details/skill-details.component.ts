import {
  Component,
  Input,
  OnInit,
  OnChanges,
  SimpleChanges,
  DestroyRef,
  ChangeDetectorRef,
} from '@angular/core';
import { CombatTalent, PassiveTalent, ConstellationDetail } from '../../_models/character';
import { FormsModule } from '@angular/forms';
import { FormatterService } from '../../_services/formatter.service';
import { Settings, SettingsService } from '../../_services/settings.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AstNode } from '../../_models/ast-nodes';
import { FormattedTextComponent } from '../formatted-text-component/formatted-text.component';
import { getTalentStats } from './talent-stats';

@Component({
  selector: 'app-skill-details',
  imports: [FormsModule, FormattedTextComponent],
  templateUrl: './skill-details.component.html',
  styleUrl: './skill-details.component.css',
})
export class SkillDetailsComponent implements OnInit, OnChanges {
  @Input() skill: CombatTalent | PassiveTalent | ConstellationDetail | null = null;
  @Input() elementColor: string | null = null;
  @Input() imageUrl: string | null = null;
  @Input() briefDescription: string | null = null;

  talentLevel = 10;
  isCombatSkill = false;

  talentDesc: AstNode[] = [];

  settings: Settings | undefined;

  readonly getTalentStats = getTalentStats;

  constructor(
    private formatter: FormatterService,
    private settingsService: SettingsService,
    private destroyRef: DestroyRef,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    if (this.skill) {
      this.isCombatSkill = (this.skill as CombatTalent).attributes !== undefined;
    }
    this.settingsService.settings
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((settings) => {
        this.settings = settings;
        this.talentLevel = settings.talentlevel;
        this.updateDescription();
      });

    this.updateDescription();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['skill'] || changes['briefDescription']) {
      this.updateDescription();
    }
  }

  incrementLevel() {
    const max = 15;
    if (this.talentLevel < max) {
      this.talentLevel++;
    }
  }

  decrementLevel() {
    const min = 1;
    if (this.talentLevel > min) {
      this.talentLevel--;
    }
  }

  updateDescription(): void {
    const finalDesc = this.settings?.detailed ? this.skill?.descriptionRaw : this.briefDescription;

    this.talentDesc = this.formatter.parse(finalDesc ?? '');

    this.cdr.markForCheck();
  }
}
