import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  forwardRef,
  HostListener,
  inject,
  Input,
  ViewChild,
} from '@angular/core';
import { map, Observable, of, switchMap, take } from 'rxjs';
import { HyperlinkService } from '../../_services/hyperlink.service';
import { CharacterService } from '../../_services/character.service';
import { FormatterService } from '../../_services/formatter.service';
import { TalentEditorStateService } from '../../_services/talent-editor-state.service';
import { AstNode, LinkType } from '../../_models/ast-nodes';
import {
  Character,
  CharacterBriefDescriptions,
  CharacterConstellation,
  CharacterTalents,
} from '../../_models/character';
import { AstRendererComponent } from '../ast-renderer/ast-renderer.component';

interface LinkTarget {
  name: string;
  description: string;
}

@Component({
  selector: 'app-hyperlink',
  imports: [forwardRef(() => AstRendererComponent)],
  templateUrl: './hyperlink.component.html',
  styleUrl: './hyperlink.component.css',
})
export class HyperlinkComponent {
  @Input({ required: true }) id!: string | number;
  @Input() linkType: LinkType = 'N';
  @Input() elementColor: string = 'var(--light-gray)';
  @ViewChild('tooltip') tooltip?: ElementRef<HTMLElement>;

  title?: string;

  descriptionNodes: AstNode[] = [];
  tooltipPosition: 'top' | 'bottom' = 'bottom';

  private readonly tooltipHeightEstimate = 150;
  private readonly viewportMargin = 8;

  // The link whose tooltip contains this link, if any
  private readonly parentLink = inject(HyperlinkComponent, { optional: true, skipSelf: true });

  constructor(
    private hyperlinkService: HyperlinkService,
    private characterService: CharacterService,
    private formatter: FormatterService,
    private stateService: TalentEditorStateService,
    private elementRef: ElementRef,
    private changeDetector: ChangeDetectorRef
  ) {}

  private get linkKey(): string {
    return `${this.linkType}${this.id}`;
  }

  private get ancestorLinkKeys(): string[] {
    return this.parentLink ? [...this.parentLink.ancestorLinkKeys, this.parentLink.linkKey] : [];
  }

  private resolveTarget(): Observable<LinkTarget | undefined> {
    switch (this.linkType) {
      case 'S':
        return this.characterService.getSkill(this.id as number).pipe(
          map(
            (skill) =>
              skill && {
                name: skill.name,
                description: skill.descriptionRaw,
              }
          )
        );
      case 'P':
        return this.characterService.getPassiveTalent(this.id as number).pipe(
          map(
            (passive) =>
              passive && {
                name: passive.name,
                description: passive.descriptionRaw,
              }
          )
        );
      case 'T':
        return this.characterService.getConstellation(this.id as number).pipe(
          map(
            (constellation) =>
              constellation && {
                name: constellation.name,
                description: constellation.descriptionRaw,
              }
          )
        );
      case 'Z':
        // Type Z: Brief field reference (e.g., "mavuika-combat1")
        return this.resolveBriefFieldLink(this.id as string);
      case 'C':
        // Type C: Custom concept from custom-hyperlinks.json
        return this.hyperlinkService.getHyperlink(this.id).pipe(
          map(
            (hyperlink) =>
              hyperlink && {
                name: hyperlink.name,
                description: hyperlink.description,
              }
          )
        );
      default:
        // Default to game hyperlink lookup (N type or custom string ID)
        return this.hyperlinkService.getHyperlink(this.id).pipe(
          map(
            (hyperlink) =>
              hyperlink && {
                name: hyperlink.name,
                description: hyperlink.description,
              }
          )
        );
    }
  }

  private resolveBriefFieldLink(id: string): Observable<LinkTarget | undefined> {
    // Parse id: "character-fieldname" (e.g., "mavuika-combat1")
    const parts = id.split('-');
    if (parts.length < 2) {
      console.warn(`Invalid brief field link format: ${id}`);
      return of(undefined);
    }

    const characterName = parts[0];
    const fieldName = parts.slice(1).join('-'); // Allow for multi-part field names

    return this.characterService.getCharacterDetails(characterName).pipe(
      switchMap((character) => {
        if (!character) {
          console.warn(`Character not found: ${characterName}`);
          return of(undefined);
        }

        return this.characterService.getBriefDescriptions(characterName).pipe(
          map((briefs) => {
            // Check if there's an edited version in state service (storage has priority)
            const editedBriefText = this.stateService.getEditedDescription(
              fieldName as keyof CharacterBriefDescriptions,
              characterName
            );

            // Use storage version if available, otherwise fall back to JSON
            const briefText =
              editedBriefText !== undefined
                ? editedBriefText
                : (briefs as Record<string, string>)?.[fieldName];

            // If neither storage nor JSON has the content, no tooltip
            if (!briefText) {
              console.warn(`Brief field not found: ${fieldName} in ${characterName}`);
              return undefined;
            }

            const talentName = this.getTalentNameForField(character, fieldName);

            return {
              name: talentName || `${characterName} - ${fieldName}`,
              description: briefText,
            };
          })
        );
      })
    );
  }

  private getTalentNameForField(character: Character, fieldName: string): string | undefined {
    // Character.skills contains talents keyed by field name
    // character.skills.combat1, character.skills.combat2, etc.
    // character.skills.passive1, character.skills.passive2, etc.

    // Check if it's a constellation (c1-c6)
    if (fieldName.match(/^c[1-6]$/)) {
      const constellationKey = fieldName as keyof Omit<CharacterConstellation, 'images'>;
      return character.constellation?.[constellationKey]?.name;
    }

    // Check if it's a talent field (combat1-3, passive1-4)
    const talentKey = fieldName as keyof Omit<CharacterTalents, 'costs' | 'images'>;
    return character.skills?.[talentKey]?.name;
  }

  @HostListener('mouseenter')
  onMouseEnter(): void {
    // Stop here if this link's target is already open higher in the tooltip chain
    if (this.ancestorLinkKeys.includes(this.linkKey)) {
      return;
    }

    // Resolved only on hover: tooltips that link to each other would otherwise render endlessly
    this.updateLinkContent();
  }

  private updateLinkContent(): void {
    this.resolveTarget()
      .pipe(take(1))
      .subscribe((target) => {
        this.title = target?.name;

        if (!target) {
          return;
        }

        this.descriptionNodes = this.formatter.parse(target.description);
        // Render the tooltip first so its size can be measured for positioning
        this.changeDetector.detectChanges();
        this.updateTooltipPosition();
      });
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.updateTooltipPosition();
  }

  private updateTooltipPosition(): void {
    if (!this.title || !this.tooltip) {
      return;
    }

    const link = this.elementRef.nativeElement.querySelector('.game-link') as HTMLElement | null;

    if (!link) {
      return;
    }

    const linkRect = link.getBoundingClientRect();
    const tooltipEl = this.tooltip.nativeElement;
    const tooltipHeight = tooltipEl.offsetHeight;
    const tooltipWidth = tooltipEl.offsetWidth;

    const navbarBottom = this.getNavbarBottom();
    const spaceBelow = window.innerHeight - linkRect.bottom;
    const spaceAbove = linkRect.top - navbarBottom;

    this.tooltipPosition =
      spaceBelow < tooltipHeight && spaceAbove >= tooltipHeight ? 'top' : 'bottom';

    // Keep the tooltip from overflowing the left/right edges of the viewport
    // by nudging it horizontally away from its default centered position.
    const centerX = linkRect.left + linkRect.width / 2;
    const idealLeft = centerX - tooltipWidth / 2;
    const idealRight = centerX + tooltipWidth / 2;

    let shift = 0;
    if (idealLeft < this.viewportMargin) {
      shift = this.viewportMargin - idealLeft;
    } else if (idealRight > window.innerWidth - this.viewportMargin) {
      shift = window.innerWidth - this.viewportMargin - idealRight;
    }

    tooltipEl.style.setProperty('--tooltip-shift', `${shift}px`);
  }

  // The sticky navbar covers the top of the viewport. The mobile menu can extend
  // past its 65px container, so the navbar's links block is included as well.
  private getNavbarBottom(): number {
    const navContainer = document.querySelector('.nav-container') as HTMLElement | null;

    if (!navContainer) {
      return 0;
    }

    const navLinks = navContainer.querySelector('.navbar-center') as HTMLElement | null;
    const navLinksBottom = navLinks?.getBoundingClientRect().bottom ?? 0;

    return Math.max(navContainer.getBoundingClientRect().bottom, navLinksBottom);
  }
}
