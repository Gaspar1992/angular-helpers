import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import { PACKAGES } from '../../core/config/packages.data';
import { DOCS_NAV_LIBRARIES } from '../../docs/config/docs-nav.data';
import { DOCS_DEMO_RESOLVER, type DocsDemoSection } from '../../docs/services/docs-demo-registry';
import type { ServiceDoc } from '../../docs/models/doc-meta.model';
import { CodeBlockComponent } from '../../shared/components/code-block/code-block.component';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
import { ScrollableRegionDirective } from '../../shared/directives/scrollable-region.directive';
import { StudioIconComponent } from '../studio-icon.component';
import { StudioWorkspaceService } from '../studio-workspace.service';

async function loadLibraryDocs(section: string): Promise<ServiceDoc[]> {
  switch (section) {
    case 'ai':
      return (await import('../../docs/data/ai.data')).AI_SERVICES;
    case 'browser-web-apis':
      return (await import('../../docs/data/browser-web-apis.data')).BROWSER_WEB_APIS_SERVICES;
    case 'core':
      return (await import('../../docs/data/core.data')).CORE_SERVICES;
    case 'openlayers':
      return (await import('../../docs/data/openlayers.data')).OPENLAYERS_SERVICES;
    case 'schematics':
      return (await import('../../docs/data/schematics.data')).SCHEMATICS_SERVICES;
    case 'security':
      return (await import('../../docs/data/security.data')).SECURITY_SERVICES;
    case 'storage':
      return (await import('../../docs/data/storage.data')).STORAGE_SERVICES;
    case 'testing':
      return (await import('../../docs/data/testing.data')).TESTING_SERVICES;
    case 'worker-http':
      return (await import('../../docs/data/worker-http.data')).WORKER_HTTP_ENTRIES;
    case 'yjs':
      return (await import('../../docs/data/yjs.data')).YJS_SERVICES;
    default:
      return [];
  }
}

@Component({
  selector: 'app-studio-docs-viewer-pane',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ScrollableRegionDirective,
    CodeBlockComponent,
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
          @if (parsed().slug) {
            <button
              type="button"
              class="btn btn-xs btn-ghost gap-1 focus-visible:outline-2 focus-visible:outline-primary"
              (click)="openOverview()"
            >
              <app-studio-icon name="back" [size]="12" />
              <span>{{ navLib()?.label || parsed().section }}</span>
            </button>
          } @else {
            <span class="badge badge-xs badge-primary font-mono">DOCS</span>
            <h2 class="text-sm font-semibold m-0 truncate">
              {{ pkg()?.npmPackage || navLib()?.label || 'Angular Helpers Docs' }}
            </h2>
          }
        </div>

        <div class="flex items-center gap-1.5">
          @if (detailDoc(); as doc) {
            @if (linkedDemo()) {
              <button
                type="button"
                class="btn btn-xs btn-primary gap-1 focus-visible:outline-2 focus-visible:outline-primary"
                (click)="openLinkedDemo()"
              >
                <app-studio-icon name="play" [size]="11" />
                <span>Live Demo</span>
              </button>
            }
            <button
              type="button"
              class="btn btn-xs btn-outline focus-visible:outline-2 focus-visible:outline-primary"
              (click)="saveDocAsNote(doc)"
            >
              Save as Note
            </button>
          } @else if (pkg(); as currentPkg) {
            <button
              type="button"
              class="btn btn-xs btn-outline focus-visible:outline-2 focus-visible:outline-primary"
              (click)="copyText(currentPkg.installCmd)"
            >
              {{ clipboard.copied() ? 'Copied' : 'Copy Install' }}
            </button>
          }
          <a
            class="btn btn-xs btn-ghost gap-1 focus-visible:outline-2 focus-visible:outline-primary"
            [href]="docRoute()"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>Open full page</span>
            <app-studio-icon name="external" [size]="12" />
          </a>
        </div>
      </div>

      <div appScrollableRegion class="min-h-0 flex-1 overflow-y-auto p-5 space-y-6">
        @if (isLoading()) {
          <div class="flex items-center gap-2 text-xs text-base-content/75">
            <span class="loading loading-spinner loading-xs text-primary" aria-hidden="true"></span>
            <span>Loading documentation…</span>
          </div>
        } @else if (parsed().slug && detailDoc(); as doc) {
          <header class="space-y-2.5">
            <h1 class="text-lg font-bold m-0">{{ doc.name }}</h1>
            @if (doc.importPath) {
              <div class="flex flex-wrap items-center gap-2">
                <code class="rounded bg-base-200 px-2 py-0.5 text-xs">{{ doc.importPath }}</code>
                <button type="button" class="btn btn-xs btn-ghost" (click)="copyImport(doc)">
                  Copy import
                </button>
              </div>
            }
            <p class="text-sm leading-relaxed text-base-content/85 m-0">{{ doc.description }}</p>
          </header>

          @if (doc.methods && doc.methods.length > 0) {
            <section class="space-y-3">
              <h2 class="text-xs font-bold uppercase tracking-wider text-base-content/75 m-0">
                API Signatures
              </h2>
              <ul class="m-0 list-none space-y-2.5 p-0">
                @for (method of doc.methods.slice(0, 10); track method.signature) {
                  <li
                    class="rounded-lg border border-base-300 bg-base-200 p-3.5 space-y-1.5 text-xs"
                  >
                    <code class="block font-mono font-semibold break-words text-primary">{{
                      method.signature
                    }}</code>
                    @if (method.description) {
                      <p class="m-0 leading-relaxed text-base-content/80">
                        {{ method.description }}
                      </p>
                    }
                  </li>
                }
              </ul>
            </section>
          }

          @if (doc.example) {
            <section class="space-y-1">
              <h2 class="text-xs font-bold uppercase tracking-wider text-base-content/75 m-0">
                Example
              </h2>
              <app-code-block
                [code]="doc.example"
                language="typescript"
                [filename]="doc.name + '.ts'"
                [showLineNumbers]="true"
              />
            </section>
          }
        } @else if (parsed().slug && !detailDoc()) {
          <div class="rounded-lg border border-base-300 bg-base-200 p-4 text-xs space-y-2">
            <p class="m-0 font-semibold">
              API entry not found for <code>{{ docRoute() }}</code
              >.
            </p>
            <button type="button" class="btn btn-xs btn-primary" (click)="openOverview()">
              View {{ navLib()?.label || parsed().section }} overview
            </button>
          </div>
        } @else if (pkg(); as currentPkg) {
          <header class="space-y-2.5">
            <h1 class="text-lg font-bold m-0">{{ currentPkg.title || currentPkg.npmPackage }}</h1>
            <p class="text-sm leading-relaxed text-base-content/85 m-0">{{ currentPkg.tagline }}</p>
            <p class="text-xs leading-relaxed text-base-content/75 m-0">
              {{ currentPkg.description }}
            </p>
            <div class="pt-1">
              <app-code-block [code]="currentPkg.installCmd" language="bash" filename="Terminal" />
            </div>
          </header>

          @if (currentPkg.highlights.length > 0) {
            <section class="space-y-2.5">
              <h2 class="text-xs font-bold uppercase tracking-wider text-base-content/75 m-0">
                {{ currentPkg.highlightsLabel }}
              </h2>
              <ul class="m-0 pl-5 space-y-2 text-xs leading-relaxed text-base-content/85">
                @for (item of currentPkg.highlights; track item) {
                  <li>{{ item }}</li>
                }
              </ul>
            </section>
          }

          @if (navLib(); as lib) {
            <section class="space-y-4">
              <h2 class="text-xs font-bold uppercase tracking-wider text-base-content/75 m-0">
                Documented APIs (click to open in-pane)
              </h2>
              @for (section of lib.sections; track section.title) {
                <div class="space-y-2">
                  <h3 class="text-xs font-semibold text-base-content/80 m-0">
                    {{ section.title }}
                  </h3>
                  <div class="flex flex-wrap gap-2">
                    @for (item of section.items; track item.route) {
                      <button
                        type="button"
                        class="btn btn-xs btn-outline font-mono focus-visible:outline-2 focus-visible:outline-primary"
                        (click)="workspace.openItem('docs', item.route)"
                      >
                        {{ item.label }}
                      </button>
                    }
                  </div>
                </div>
              }
            </section>
          }
        } @else {
          <p class="text-xs text-base-content/75 m-0">
            Select a library or API from the Docs sidebar.
          </p>
        }
      </div>
    </div>
  `,
})
export class StudioDocsViewerPaneComponent {
  readonly workspace = inject(StudioWorkspaceService);
  readonly clipboard = injectClipboard();
  private readonly demoResolver = inject(DOCS_DEMO_RESOLVER);
  readonly docRoute = input.required<string>();

  readonly isLoading = signal(false);
  readonly detailDoc = signal<ServiceDoc | null>(null);

  private loadSeq = 0;

  readonly parsed = computed(() => {
    const clean = this.docRoute().replace(/^\/+/, '').replace(/\/+$/, '');
    const parts = clean.split('/');
    // Expects ['docs', section, slug?]
    const section = parts[1] ?? 'ai';
    const slug = parts[2] ?? '';
    return { section, slug };
  });

  readonly navLib = computed(() =>
    DOCS_NAV_LIBRARIES.find((lib) => lib.id === this.parsed().section),
  );

  readonly pkg = computed(() => PACKAGES.find((p) => p.name === this.parsed().section));

  readonly linkedDemo = computed(() => {
    const { section, slug } = this.parsed();
    if (!slug) return null;
    return this.demoResolver(section as DocsDemoSection, slug);
  });

  constructor() {
    effect(() => {
      const { section, slug } = this.parsed();
      if (!slug) {
        this.detailDoc.set(null);
        this.isLoading.set(false);
        return;
      }
      void this.fetchDetail(section, slug);
    });
  }

  private async fetchDetail(section: string, slug: string): Promise<void> {
    const seq = ++this.loadSeq;
    this.isLoading.set(true);
    try {
      const docs = await loadLibraryDocs(section);
      if (seq !== this.loadSeq) return;
      const lowerSlug = slug.toLowerCase();
      const match =
        docs.find((d) => d.id.toLowerCase() === lowerSlug) ??
        docs.find((d) => d.name.toLowerCase() === lowerSlug) ??
        docs.find((d) => d.name.toLowerCase().includes(lowerSlug.replaceAll('-', ''))) ??
        null;
      this.detailDoc.set(match);
    } catch {
      if (seq === this.loadSeq) {
        this.detailDoc.set(null);
      }
    } finally {
      if (seq === this.loadSeq) {
        this.isLoading.set(false);
      }
    }
  }

  openOverview(): void {
    const route = this.navLib()?.overviewRoute ?? `/docs/${this.parsed().section}`;
    this.workspace.openItem('docs', route);
  }

  openLinkedDemo(): void {
    const { section, slug } = this.parsed();
    if (!slug) return;
    this.workspace.openItem('demo', `${section}/${slug}`, { split: true });
  }

  async copyText(value: string): Promise<void> {
    await this.clipboard.writeText(value);
  }

  async copyImport(doc: ServiceDoc): Promise<void> {
    await this.clipboard.writeText(`import { ${doc.name} } from '${doc.importPath}';`);
  }

  saveDocAsNote(doc: ServiceDoc): void {
    const lines = [
      `# ${doc.name}`,
      '',
      doc.description,
      ...(doc.importPath ? ['', `Import: \`${doc.importPath}\``] : []),
      ...(doc.example ? ['', '## Example', '```ts', doc.example, '```'] : []),
    ];
    this.workspace.createDocument(`${doc.name} Notes`, lines.join('\n'));
  }
}
