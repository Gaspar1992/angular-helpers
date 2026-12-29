import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import {
  SchematicsRunnerWidgetComponent,
  type SchematicKind,
} from './widgets/schematics-runner-widget.component';

@Component({
  selector: 'app-schematics-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoHeroComponent, RovingFocusDirective, SchematicsRunnerWidgetComponent],
  template: `
    <div class="demo-page flex flex-col gap-6">
      <app-demo-hero
        icon="🛠️"
        eyebrow="@angular-helpers/schematics"
        title="Angular CLI Schematics Playground"
        subtitle="Configure ng-add, api-service, or signal-store options to preview generated files and copy the exact Angular CLI command."
        [tags]="[
          { label: 'ng-add', tone: 'primary' },
          { label: 'api-service', tone: 'secondary' },
          { label: 'signal-store', tone: 'accent' },
          { label: 'Client-side preview', tone: 'success' },
        ]"
      />

      <!-- Schematic Selector Tabs -->
      <div
        class="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-base-content/10 bg-base-200/70 p-1.5 w-fit"
        role="tablist"
        aria-label="Schematic generator"
        appRovingFocus="horizontal"
        (activeIndexChange)="selectSchematicByIndex($event)"
      >
        @for (tab of schematicTabs; track tab.id) {
          <button
            type="button"
            role="tab"
            [attr.aria-selected]="activeSchematic() === tab.id"
            [attr.tabindex]="activeSchematic() === tab.id ? 0 : -1"
            [attr.data-testid]="'schematics-tab-' + tab.id"
            class="px-4 py-2 rounded-xl text-xs font-bold border-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
            [class.bg-primary]="activeSchematic() === tab.id"
            [class.text-primary-content]="activeSchematic() === tab.id"
            [class.bg-transparent]="activeSchematic() !== tab.id"
            [class.text-base-content/75]="activeSchematic() !== tab.id"
            (click)="selectSchematic(tab.id)"
          >
            {{ tab.label }}
          </button>
        }
      </div>

      <app-schematics-runner-widget [schematic]="activeSchematic()" />
    </div>
  `,
})
export class SchematicsDemoComponent {
  private readonly deepLink = inject(DemoDeepLinkService);

  constructor() {
    this.deepLink.connect({
      section: 'schematics',
      validTabs: this.schematicTabs.map((t) => t.id),
      onTabSelect: (tab) => this.selectSchematic(tab as SchematicKind),
    });
  }

  protected readonly schematicTabs: ReadonlyArray<{ id: SchematicKind; label: string }> = [
    { id: 'ng-add', label: 'ng-add' },
    { id: 'api-service', label: 'api-service' },
    { id: 'signal-store', label: 'signal-store' },
  ];

  protected readonly activeSchematic = signal<SchematicKind>('ng-add');

  protected selectSchematic(kind: SchematicKind): void {
    this.activeSchematic.set(kind);
  }

  protected selectSchematicByIndex(index: number): void {
    const tab = this.schematicTabs[index];
    if (tab) {
      this.selectSchematic(tab.id);
    }
  }
}
