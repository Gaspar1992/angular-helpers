import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DOCS_DEMO_RESOLVER, type DocsDemoSection } from '../../docs/services/docs-demo-registry';
import { DemoHostComponent } from '../../shared/components/demo-host/demo-host.component';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { StudioIconComponent } from '../studio-icon.component';
import { StudioWorkspaceService } from '../studio-workspace.service';

@Component({
  selector: 'app-studio-demo-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ScrollableRegionDirective,
    DemoHostComponent,
    PackageIconComponent,
    StudioIconComponent,
  ],
  template: `
    <div class="flex h-full flex-col bg-base-100 text-base-content">
      <div
        class="flex flex-wrap items-center justify-between gap-2 border-b border-base-300 bg-base-200 px-3 py-2"
      >
        <div class="flex items-center gap-2 min-w-0">
          <app-package-icon [pkg]="parsed().section" [size]="16" />
          <span class="badge badge-xs badge-secondary font-mono">DEMO</span>
          <h2 class="text-sm font-semibold m-0 truncate">
            {{ parsed().section }} / {{ parsed().serviceId }}
          </h2>
        </div>

        <div class="flex items-center gap-1.5">
          <button
            type="button"
            class="btn btn-xs btn-outline focus-visible:outline-2 focus-visible:outline-primary"
            (click)="openDocs()"
          >
            Open Docs
          </button>
          <a
            class="btn btn-xs btn-ghost gap-1 focus-visible:outline-2 focus-visible:outline-primary"
            [href]="entry()?.demoRoute || '/demo'"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Open full page</span>
            <app-studio-icon name="external" [size]="12" />
          </a>
        </div>
      </div>

      <div appScrollableRegion class="min-h-0 flex-1 overflow-y-auto p-4">
        @if (parsed().section && parsed().serviceId) {
          <app-demo-host [section]="parsed().section" [serviceId]="parsed().serviceId" />
        } @else {
          <p class="text-xs text-base-content/75 m-0">
            Select a documented API with a live demo from the Docs sidebar.
          </p>
        }
      </div>
    </div>
  `,
})
export class StudioDemoPaneComponent {
  readonly workspace = inject(StudioWorkspaceService);
  private readonly demoResolver = inject(DOCS_DEMO_RESOLVER);

  readonly demoKey = input.required<string>();

  readonly parsed = computed(() => {
    const raw = this.demoKey().replace(/^\/+/, '').replace(/\/+$/, '');
    const slash = raw.indexOf('/');
    const section = (slash === -1 ? '' : raw.slice(0, slash)) as DocsDemoSection;
    const serviceId = slash === -1 ? raw : raw.slice(slash + 1);
    return { section, serviceId };
  });

  readonly entry = computed(() => {
    const { section, serviceId } = this.parsed();
    if (!section || !serviceId) return null;
    return this.demoResolver(section, serviceId);
  });

  openDocs(): void {
    const { section, serviceId } = this.parsed();
    if (!section || !serviceId) return;
    this.workspace.openItem('docs', `/docs/${section}/${serviceId}`);
  }
}
