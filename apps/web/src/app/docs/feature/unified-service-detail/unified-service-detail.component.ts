import { NgComponentOutlet, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EnvironmentInjector,
  PLATFORM_ID,
  type Type,
  computed,
  createEnvironmentInjector,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DemoStylesComponent } from '../../../demo/services/demo-styles.component';
import { CodeBlockComponent } from '../../../shared/components/code-block/code-block.component';
import { DocsPageHeaderComponent } from '../../../docs/shared/page-header/docs-page-header.component';
import { DocsApiTableComponent } from '../../../docs/shared/api-table/docs-api-table.component';
import {
  type ApiSymbolMap,
  type ApiSymbolTarget,
  isValidSymbolIdentifier,
  stripGenericParams,
} from '../../../docs/shared/api-table/docs-api-symbol.utils';
import { getNavLibrariesForVersion } from '../../config/docs-nav.data';
import { DocsTabsComponent, type DocTab } from '../../../docs/shared/tabs/docs-tabs.component';
import { DocsHeadingAnchorComponent } from '../../../docs/shared/heading-anchor/docs-heading-anchor.component';
import { DocsTocComponent } from '../../../shared/components/toc/docs-toc.component';
import { DocsTocScrollSpyService } from '../../../shared/components/toc/docs-toc-scroll-spy.service';
import {
  type DocsTocItem,
  deduplicateTocItems,
  slugifyHeading,
} from '../../../shared/components/toc/docs-toc.utils';
import { PACKAGES } from '../../../core/config/packages.data';
import { resolveReleaseChannel, type ReleaseChannel } from '../../../core/config/release-channel';
import {
  ApiVariantPreferenceService,
  type ApiVariant,
} from '../../../core/services/api-variant-preference.service';
import { PackageManagerSwitcherComponent } from '../../../shared/components/package-manager-switcher/package-manager-switcher.component';
import { WidgetErrorFallbackComponent } from '../../../shared/components/widget-error-fallback/widget-error-fallback.component';
import { NotFoundComponent } from '../../../shared/components/not-found/not-found.component';
import { DEMO_CARD_HIDE_DOCS_LINK } from '../../../shared/tokens/demo-card.tokens';
import {
  StackBlitzService,
  isRunnableComponentSnippet,
  type StackBlitzDemoOptions,
} from '../../../demo/shared/stackblitz.service';
import { resolveDocStackBlitzProviders } from '../../utils/stackblitz-providers';
import { DOCS_DEMO_RESOLVER, type DocsDemoEntry } from '../../services/docs-demo-registry';
import {
  DocsMarkdownService,
  type ServiceDetailMarkdownData,
} from '../../services/docs-markdown.service';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';
import type { ServiceDetailResolution } from '../../services/service-detail.resolver';
import { resolveDocsSourceUrl } from '../../data/docs-source-map.generated';
import {
  type ServiceDoc,
  type ApiRow,
  METHODS_COLUMNS,
  FN_FIELDS_COLUMNS,
  INPUTS_COLUMNS,
  OUTPUTS_COLUMNS,
  type GuideDoc,
  type GuideFile,
  type RelatedApiLink,
} from '../../../docs/models/doc-meta.model';

export interface InterfaceDoc {
  name: string;
  description: string;
  properties: { name: string; type: string; description: string }[];
}

export interface ServiceDetailConfig {
  service: ServiceDoc;
  section:
    | 'core'
    | 'browser-web-apis'
    | 'security'
    | 'worker-http'
    | 'openlayers'
    | 'storage'
    | 'yjs'
    | 'ai'
    | 'testing'
    | 'schematics';
  backRoute: string;
  backLabel: string;
  interfaces?: InterfaceDoc[];
  since?: AngularVersion;
  experimental?: boolean;
  relatedLinks?: readonly RelatedApiLink[];
}

const INTERFACE_COLUMNS = [
  { key: 'name', header: 'Property', cellClass: '' },
  { key: 'type', header: 'Type', cellClass: '' },
  { key: 'description', header: 'Description', cellClass: 'docs-cell-desc' },
];

@Component({
  selector: 'app-unified-service-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgComponentOutlet,
    DemoStylesComponent,
    RouterLink,
    DocsPageHeaderComponent,
    DocsApiTableComponent,
    CodeBlockComponent,
    DocsTabsComponent,
    DocsHeadingAnchorComponent,
    DocsTocComponent,
    PackageManagerSwitcherComponent,
    WidgetErrorFallbackComponent,
    NotFoundComponent,
  ],
  providers: [DocsTocScrollSpyService],
  template: `
    @if (notFoundResolution(); as missing) {
      <app-not-found [scoped]="true" [requestedPathOverride]="missing.requestedPath" />
    } @else if (versionUnavailableResolution(); as unavailable) {
      <div class="max-width-container py-12 sm:py-16 max-w-[900px]">
        <section
          aria-labelledby="version-unavailable-heading"
          data-testid="version-unavailable-panel"
          class="rounded-2xl border border-warning/30 bg-base-200/80 p-6 sm:p-10 shadow-xl space-y-6"
        >
          <div class="flex flex-wrap items-center gap-3">
            <span
              class="inline-flex items-center rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1 font-mono text-xs font-semibold uppercase tracking-wider text-warning"
            >
              Requires Angular {{ unavailable.availableVersion }}
            </span>
            <span class="font-mono text-xs text-text-muted">
              Viewing Angular {{ unavailable.currentVersion }}
            </span>
          </div>

          <div class="space-y-3">
            <h1
              id="version-unavailable-heading"
              class="text-2xl sm:text-3xl font-bold tracking-tight text-base-content m-0"
            >
              {{ unavailable.itemName }} is not available in Angular
              {{ unavailable.currentVersion }}
            </h1>
            <p class="text-base leading-relaxed text-text-secondary max-w-2xl m-0">
              <code class="docs-inline-code">{{ unavailable.itemName }}</code> is available starting
              in Angular {{ unavailable.availableVersion }}. Switch documentation versions to read
              this API reference, or browse the {{ unavailable.sectionLabel }} overview.
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              data-testid="switch-version-btn"
              (click)="switchToVersion(unavailable.availableVersion)"
              class="btn btn-primary rounded-lg px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Switch to Angular {{ unavailable.availableVersion }}
            </button>
            <a
              [routerLink]="unavailable.backRoute"
              [queryParams]="versionQueryParams()"
              data-testid="version-unavailable-overview-link"
              class="btn rounded-lg border border-border bg-base-100 px-5 text-sm font-medium text-base-content hover:border-primary/40 hover:bg-base-300/60 no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Open {{ unavailable.sectionLabel }} overview
            </a>
          </div>
        </section>
      </div>
    } @else {
      <div class="mx-auto py-8 sm:py-12 max-w-[900px] xl:max-w-[1160px]">
        @if (service(); as s) {
          <div
            [class]="
              tocItems().length > 0
                ? 'xl:grid xl:grid-cols-[minmax(0,1fr)_220px] xl:gap-8 2xl:gap-10 items-start'
                : ''
            "
          >
            <div class="min-w-0">
              <app-docs-page-header
                [title]="s.name"
                [lead]="s.description"
                [scope]="s.scope"
                [requiresSecureContext]="s.requiresSecureContext ?? false"
                [since]="resolvedConfig()?.since"
                [experimental]="resolvedConfig()?.experimental ?? false"
                [deprecated]="s.deprecated"
                [ssrSupport]="s.ssrSupport"
                [relatedLinks]="resolvedConfig()?.relatedLinks ?? []"
                [versionQueryParams]="versionQueryParams()"
                [showShareActions]="true"
                [sourceUrl]="sourceUrl()"
              />

              @if (s.deprecated; as dep) {
                <div
                  role="alert"
                  data-testid="deprecated-api-banner"
                  aria-label="Deprecation notice"
                  class="mb-6 rounded-xl border border-error/40 bg-error/10 px-4 py-3 text-sm text-base-content"
                >
                  <strong class="font-bold">{{
                    dep.since ? 'Deprecated (since ' + dep.since + '):' : 'Deprecated:'
                  }}</strong>
                  <span class="ms-1">
                    @for (seg of parseNoteSegments(dep.message); track $index) {
                      @if (seg.isCode) {
                        <code class="docs-inline-code">{{ seg.text }}</code>
                      } @else {
                        {{ seg.text }}
                      }
                    }
                  </span>
                  @if (dep.replacement && !dep.message.includes(dep.replacement)) {
                    <span class="ms-1">
                      Use <code class="docs-inline-code">{{ dep.replacement }}</code> instead.
                    </span>
                  }
                </div>
              }

              @if (releaseChannel() === 'unpublished') {
                <div
                  role="note"
                  data-testid="unreleased-api-banner"
                  class="mb-6 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-base-content"
                >
                  <strong class="font-bold">Upcoming API (not yet published to npm):</strong>
                  <code class="docs-inline-code">{{ s.name }}</code> is under active development in
                  the repository and is not yet available in published npm releases.
                </div>
              } @else if (releaseChannel() === 'next') {
                <div
                  role="note"
                  data-testid="next-channel-api-banner"
                  class="mb-6 rounded-xl border border-info/40 bg-info/10 px-4 py-3 text-sm text-base-content"
                >
                  <strong class="font-bold">Prerelease (<code>@next</code>) API:</strong>
                  <code class="docs-inline-code">{{ s.name }}</code> requires installing the
                  <code class="docs-inline-code">@next</code> dist-tag shown below and is not
                  included in <code class="docs-inline-code">latest</code>.
                </div>
              }

              @if (npmPackage(); as pkg) {
                <div class="mb-6">
                  <app-package-manager-switcher
                    [pkg]="pkg"
                    [releaseChannel]="releaseChannel()"
                    [compact]="true"
                  />
                </div>
              }
              @if (hasBrowserSupport() || hasNotes()) {
                <section
                  aria-label="Service metadata"
                  class="grid grid-cols-1 gap-4 mb-8"
                  [class.md:grid-cols-2]="hasBrowserSupport() && hasNotes()"
                >
                  @if (hasBrowserSupport()) {
                    <div
                      class="bg-base-200/50 border border-border-subtle rounded-2xl p-4 sm:p-5"
                      data-testid="browser-support-card"
                    >
                      <h2
                        class="text-[11px] font-bold uppercase tracking-widest text-text-muted mb-2 leading-none"
                      >
                        Browser Support
                      </h2>
                      <p
                        class="text-sm text-base-content/85 font-medium leading-relaxed break-words"
                      >
                        {{ s.browserSupport }}
                      </p>
                    </div>
                  }
                  @if (hasNotes()) {
                    <div
                      class="bg-base-200/50 border border-border-subtle rounded-2xl p-4 sm:p-5"
                      data-testid="usage-notes-card"
                    >
                      <h2
                        class="text-[11px] font-bold uppercase tracking-widest text-text-muted mb-2 leading-none"
                      >
                        Usage Notes
                      </h2>
                      <ul class="text-sm text-base-content/85 space-y-1.5 leading-relaxed">
                        @for (item of parsedNotes(); track item.note) {
                          <li class="flex items-start gap-2">
                            <span class="text-primary/70 select-none" aria-hidden="true">•</span>
                            <span class="min-w-0 break-words">
                              @for (seg of item.segments; track $index) {
                                @if (seg.isCode) {
                                  <code class="docs-inline-code">{{ seg.text }}</code>
                                } @else {
                                  {{ seg.text }}
                                }
                              }
                            </span>
                          </li>
                        }
                      </ul>
                    </div>
                  }
                </section>
              }

              @if (s.fnVersion && s.methods.length > 0) {
                <div
                  class="demo-card flex flex-wrap items-center justify-between gap-4 p-3.5 px-5 mb-8"
                >
                  <div class="flex flex-col gap-0.5 ml-2">
                    <span class="text-xs font-black uppercase tracking-widest text-base-content/70"
                      >API Variant</span
                    >
                    <span class="text-xs text-base-content/70 font-medium">Saved across docs</span>
                  </div>
                  <div
                    role="group"
                    aria-label="API Variant"
                    class="flex gap-1.5 p-1 bg-base-content/5 rounded-2xl border border-border-subtle shadow-inner"
                  >
                    <button
                      type="button"
                      class="px-5 py-2 text-sm font-bold rounded-xl transition-all"
                      [class.bg-primary]="apiVariant() === 'service'"
                      [class.text-primary-content]="apiVariant() === 'service'"
                      [class.shadow-lg]="apiVariant() === 'service'"
                      [class.text-base-content/70]="apiVariant() !== 'service'"
                      [class.hover:text-base-content]="apiVariant() !== 'service'"
                      [attr.aria-pressed]="apiVariant() === 'service'"
                      (click)="selectApiVariant('service')"
                    >
                      Service
                    </button>
                    <button
                      type="button"
                      class="px-5 py-2 text-sm font-bold rounded-xl transition-all"
                      [class.bg-primary]="apiVariant() === 'fn'"
                      [class.text-primary-content]="apiVariant() === 'fn'"
                      [class.shadow-lg]="apiVariant() === 'fn'"
                      [class.text-base-content/70]="apiVariant() !== 'fn'"
                      [class.hover:text-base-content]="apiVariant() !== 'fn'"
                      [attr.aria-pressed]="apiVariant() === 'fn'"
                      (click)="selectApiVariant('fn')"
                    >
                      Function
                    </button>
                  </div>
                </div>
              }

              <app-docs-tabs
                [tabs]="contentTabs()"
                [activeTab]="activeTab()"
                (tabChange)="selectTab($event)"
              />

              @if (tocItems().length > 0) {
                <div class="mt-6">
                  <app-docs-toc
                    variant="mobile"
                    [items]="tocItems()"
                    [activeId]="activeTocId()"
                    (itemSelect)="onTocItemSelect($event)"
                  />
                </div>
              }

              @switch (activeTab()) {
                @case ('api') {
                  <div
                    id="panel-api"
                    role="tabpanel"
                    aria-labelledby="tab-api"
                    class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500"
                  >
                    <app-code-block language="ts" filename="example.ts" [code]="importExample()" />

                    @if (hasInputs()) {
                      <h2
                        id="inputs"
                        class="scroll-mt-20 lg:scroll-mt-4 text-xl font-black text-base-content mt-16 mb-6 tracking-tight flex items-center gap-2 group"
                      >
                        <span>Inputs</span>
                        <app-docs-heading-anchor fragment="inputs" label="Inputs" />
                      </h2>
                      <app-docs-api-table
                        [columns]="INPUTS_COLUMNS"
                        [rows]="inputRows()"
                        anchorPrefix="inputs"
                        [symbolMap]="apiSymbolMap()"
                      />
                    }

                    @if (hasOutputs()) {
                      <h2
                        id="outputs"
                        class="scroll-mt-20 lg:scroll-mt-4 text-xl font-black text-base-content mt-16 mb-6 tracking-tight flex items-center gap-2 group"
                      >
                        <span>Outputs</span>
                        <app-docs-heading-anchor fragment="outputs" label="Outputs" />
                      </h2>
                      <app-docs-api-table
                        [columns]="OUTPUTS_COLUMNS"
                        [rows]="outputRows()"
                        anchorPrefix="outputs"
                        [symbolMap]="apiSymbolMap()"
                      />
                    }

                    @if (hasMethods()) {
                      <h2
                        [id]="methodsHeadingId()"
                        class="scroll-mt-20 lg:scroll-mt-4 text-xl font-black text-base-content mt-16 mb-6 tracking-tight flex items-center gap-2 group"
                      >
                        <span>{{ methodsHeadingLabel() }}</span>
                        <app-docs-heading-anchor
                          [fragment]="methodsHeadingId()"
                          [label]="methodsHeadingLabel()"
                        />
                      </h2>
                      <app-docs-api-table
                        [columns]="currentColumns()"
                        [rows]="methodRows()"
                        [anchorPrefix]="methodsHeadingId()"
                        [symbolMap]="apiSymbolMap()"
                      />
                    }

                    @if (interfaceEntries().length > 0) {
                      @for (iface of interfaceEntries(); track iface.id) {
                        <div class="mt-20">
                          <h3
                            [id]="iface.id"
                            class="scroll-mt-20 lg:scroll-mt-4 text-lg font-black text-base-content mb-3 tracking-tight flex items-center gap-2 group"
                          >
                            <span>{{ iface.name }}</span>
                            <app-docs-heading-anchor [fragment]="iface.id" [label]="iface.name" />
                          </h3>
                          <p
                            class="text-base text-base-content/70 mb-6 font-medium leading-relaxed"
                          >
                            {{ iface.description }}
                          </p>
                          <app-docs-api-table
                            [columns]="INTERFACE_COLUMNS"
                            [rows]="iface.properties"
                            [anchorPrefix]="iface.id"
                            [symbolMap]="apiSymbolMap()"
                          />
                        </div>
                      }
                    }
                  </div>
                }
                @case ('demo') {
                  <div
                    id="panel-demo"
                    role="tabpanel"
                    aria-labelledby="tab-demo"
                    data-testid="docs-demo-frame"
                    class="demo-surface demo-embedded-frame mt-10 animate-in fade-in slide-in-from-bottom-2 duration-500"
                  >
                    <app-demo-styles />
                    @if (!isBrowser) {
                      <div
                        class="p-6 rounded-2xl bg-base-200/50 border border-border-subtle text-sm text-base-content/75"
                        data-testid="demo-ssr-placeholder"
                      >
                        Interactive live demo is available in the browser.
                      </div>
                    } @else if (demoState() === 'loading') {
                      <div
                        class="p-8 rounded-2xl bg-base-200/50 border border-border-subtle flex items-center gap-3 text-sm text-base-content/75"
                        role="status"
                        aria-live="polite"
                        data-testid="demo-loading"
                      >
                        <span
                          class="loading loading-spinner loading-sm text-primary"
                          aria-hidden="true"
                        ></span>
                        <span>Loading interactive demo…</span>
                      </div>
                    } @else if (demoState() === 'error') {
                      <app-widget-error-fallback
                        [error]="demoLoadError()"
                        [widgetName]="s.name"
                        fallbackTitle="Unable to load live demo"
                        [compact]="true"
                        (retry)="retryDemoLoad()"
                      />
                    } @else if (loadedDemoComponent(); as demoComp) {
                      @boundary {
                        <div class="docs-demo-widget-frame w-full">
                          <ng-container
                            *ngComponentOutlet="
                              demoComp;
                              injector: loadedDemoInjector() ?? undefined
                            "
                          />
                        </div>
                      } @error (let err) {
                        <app-widget-error-fallback
                          [error]="err"
                          [widgetName]="s.name"
                          fallbackTitle="Live demo encountered an error"
                          [compact]="true"
                          (retry)="$reset()"
                        />
                      }
                    }
                  </div>
                }
                @case ('example') {
                  <div
                    id="panel-example"
                    role="tabpanel"
                    aria-labelledby="tab-example"
                    class="mt-10 animate-in fade-in slide-in-from-bottom-2 duration-500"
                  >
                    <app-code-block
                      language="ts"
                      filename="usage.example.ts"
                      [code]="exampleCode()"
                      [showStackBlitz]="canOpenExampleInStackBlitz()"
                      [stackBlitzBadge]="exampleUnpublishedBadge()"
                      [stackBlitzLabel]="'Open in StackBlitz: ' + s.name"
                      (stackBlitzClick)="openExampleInStackBlitz()"
                    />
                  </div>
                }
                @case ('guides') {
                  <div
                    id="panel-guides"
                    role="tabpanel"
                    aria-labelledby="tab-guides"
                    class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500 flex flex-col gap-12"
                  >
                    @for (vm of guideViewModels(); track vm.guide.id; let idx = $index) {
                      <div
                        class="p-8 sm:p-10 bg-base-200/50 backdrop-blur-md border border-border-subtle rounded-3xl shadow-sm relative overflow-hidden"
                      >
                        <div
                          class="absolute top-0 right-0 w-24 h-24 bg-primary/5 rounded-full blur-2xl pointer-events-none"
                        ></div>

                        <h2
                          [id]="vm.guide.id"
                          class="scroll-mt-20 lg:scroll-mt-4 text-xl sm:text-2xl font-black text-base-content tracking-tight mb-4 flex items-center gap-3 group"
                        >
                          <span
                            class="flex items-center justify-center w-8 h-8 rounded-xl bg-primary/10 text-primary text-sm font-black shrink-0"
                            >{{ idx + 1 }}</span
                          >
                          <span class="min-w-0">{{ vm.guide.title }}</span>
                          <app-docs-heading-anchor
                            [fragment]="vm.guide.id"
                            [label]="vm.guide.title"
                          />
                        </h2>

                        <p
                          class="text-base text-base-content/75 font-medium leading-relaxed mb-8 max-w-[800px] whitespace-pre-line"
                        >
                          {{ vm.guide.description }}
                        </p>

                        @if (vm.guide.files && vm.guide.files.length > 0 && vm.activeFile) {
                          <div
                            class="grid grid-cols-1 md:grid-cols-4 gap-6 bg-base-300/30 border border-border-subtle rounded-3xl p-4 min-h-[400px]"
                          >
                            <!-- Left Explorer Pane -->
                            <div
                              class="col-span-1 flex flex-col gap-2 bg-base-200/60 p-4 rounded-2xl border border-border-subtle h-fit"
                            >
                              <span
                                class="text-[0.6rem] font-black uppercase tracking-widest text-text-muted mb-2 ml-1"
                                >📂 Explorer</span
                              >
                              <div class="flex flex-col gap-1">
                                @for (file of vm.guide.files; track file.name) {
                                  <button
                                    type="button"
                                    class="flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-bold font-mono transition-all select-none w-full cursor-pointer"
                                    [class.bg-primary]="vm.activeFile.name === file.name"
                                    [class.text-primary-content]="vm.activeFile.name === file.name"
                                    [class.shadow-md]="vm.activeFile.name === file.name"
                                    [class.bg-base-content/5]="vm.activeFile.name !== file.name"
                                    [class.text-base-content/60]="vm.activeFile.name !== file.name"
                                    [class.hover:bg-base-content/10]="
                                      vm.activeFile.name !== file.name
                                    "
                                    [class.hover:text-base-content]="
                                      vm.activeFile.name !== file.name
                                    "
                                    (click)="selectFile(idx, file.name)"
                                  >
                                    @if (file.name.endsWith('.ts')) {
                                      <span
                                        class="text-[0.55rem] bg-info/10 text-info border border-info/20 px-1 py-0.5 rounded font-black tracking-wide"
                                        >TS</span
                                      >
                                    } @else if (file.name.endsWith('.html')) {
                                      <span
                                        class="text-[0.55rem] bg-warning/10 text-warning border border-warning/20 px-1 py-0.5 rounded font-black tracking-wide"
                                        >HTML</span
                                      >
                                    } @else {
                                      <span
                                        class="text-[0.55rem] bg-base-content/10 text-text-muted border border-border px-1 py-0.5 rounded font-black tracking-wide"
                                        >TXT</span
                                      >
                                    }
                                    <span class="truncate flex-1">{{ file.name }}</span>
                                  </button>
                                }
                              </div>
                            </div>

                            <!-- Right Code Pane -->
                            <div class="col-span-1 md:col-span-3 flex flex-col justify-between">
                              <div class="animate-in fade-in duration-300">
                                <app-code-block
                                  [language]="vm.activeFile.language"
                                  [filename]="vm.activeFile.name"
                                  [code]="vm.activeFile.content"
                                  [showLineNumbers]="
                                    vm.activeFile.showLineNumbers ??
                                    vm.guide.showLineNumbers ??
                                    false
                                  "
                                  [highlightLines]="
                                    vm.activeFile.highlightLines ?? vm.guide.highlightLines
                                  "
                                  [showStackBlitz]="vm.canOpenInStackBlitz"
                                  [stackBlitzBadge]="vm.unpublishedBadge"
                                  [stackBlitzLabel]="'Open in StackBlitz: ' + vm.guide.title"
                                  (stackBlitzClick)="openGuideInStackBlitz(vm.guide)"
                                />
                              </div>
                            </div>
                          </div>
                        } @else {
                          <app-code-block
                            language="ts"
                            [filename]="'pattern-' + (idx + 1) + '.ts'"
                            [code]="vm.guide.code || ''"
                            [showLineNumbers]="vm.guide.showLineNumbers ?? false"
                            [highlightLines]="vm.guide.highlightLines"
                            [showStackBlitz]="vm.canOpenInStackBlitz"
                            [stackBlitzBadge]="vm.unpublishedBadge"
                            [stackBlitzLabel]="'Open in StackBlitz: ' + vm.guide.title"
                            (stackBlitzClick)="openGuideInStackBlitz(vm.guide)"
                          />
                        }
                      </div>
                    }
                  </div>
                }
              }
            </div>

            @if (tocItems().length > 0) {
              <div class="hidden xl:block xl:sticky xl:top-4 shrink-0">
                <app-docs-toc
                  variant="desktop"
                  [items]="tocItems()"
                  [activeId]="activeTocId()"
                  (itemSelect)="onTocItemSelect($event)"
                />
              </div>
            }
          </div>
        }
      </div>
    }
  `,
  styles: [],
})
export class UnifiedServiceDetailComponent {
  /** Config or typed resolution provided by router resolver via withComponentInputBinding */
  readonly config = input<ServiceDetailResolution | ServiceDetailConfig | undefined>(undefined);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly apiVariantPreference = inject(ApiVariantPreferenceService);
  private readonly docsMarkdown = inject(DocsMarkdownService);
  private readonly docsVersion = inject(DocsVersionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly queryParamMap = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly platformId = inject(PLATFORM_ID);
  private readonly environmentInjector = inject(EnvironmentInjector);
  private readonly demoResolver = inject(DOCS_DEMO_RESOLVER);
  private readonly stackBlitz = inject(StackBlitzService);
  private readonly tocScrollSpy = inject(DocsTocScrollSpyService);
  private registeredPage?: ServiceDetailMarkdownData;
  private activeDemoInjector: EnvironmentInjector | null = null;
  private loadedDemoKey: string | null = null;
  private demoLoadToken = 0;

  protected readonly versionQueryParams = this.docsVersion.versionQueryParams;
  protected readonly isBrowser = isPlatformBrowser(this.platformId);
  protected readonly demoEntry = computed<DocsDemoEntry | null>(() => {
    const cfg = this.resolvedConfig();
    return this.demoResolver(cfg?.section, cfg?.service.id);
  });
  protected readonly demoState = signal<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  protected readonly loadedDemoComponent = signal<Type<unknown> | null>(null);
  protected readonly loadedDemoInjector = signal<EnvironmentInjector | null>(null);
  protected readonly demoLoadError = signal<unknown>(null);

  protected readonly resolvedConfig = computed<ServiceDetailConfig | undefined>(() => {
    const val = this.config();
    if (!val) return undefined;
    if ('status' in val) {
      return val.status === 'found' ? val.config : undefined;
    }
    return val;
  });

  protected readonly versionUnavailableResolution = computed(() => {
    const val = this.config();
    return val && 'status' in val && val.status === 'version-unavailable' ? val : undefined;
  });

  protected readonly notFoundResolution = computed(() => {
    const val = this.config();
    return val && 'status' in val && val.status === 'not-found' ? val : undefined;
  });

  constructor() {
    effect(() => {
      const cfg = this.resolvedConfig();
      if (cfg) {
        const entry: ServiceDetailMarkdownData = { kind: 'service-detail', config: cfg };
        this.registeredPage = entry;
        this.docsMarkdown.register(entry);
      } else if (this.registeredPage) {
        this.docsMarkdown.clear(this.registeredPage);
        this.registeredPage = undefined;
      }
    });

    effect(() => {
      const entry = this.demoEntry();
      const key = entry ? `${entry.section}:${entry.id}` : null;

      if (key !== this.loadedDemoKey) {
        untracked(() => this.resetLoadedDemo());
      }

      if (this.activeTab() === 'demo' && entry && this.isBrowser && this.loadedDemoKey !== key) {
        untracked(() => {
          void this.loadDemo(entry);
        });
      }
    });

    this.tocScrollSpy.connect(this.tocItems);

    this.destroyRef.onDestroy(() => {
      if (this.registeredPage) {
        this.docsMarkdown.clear(this.registeredPage);
      }
      this.resetLoadedDemo();
    });
  }

  protected switchToVersion(version: AngularVersion): void {
    this.docsVersion.setVersion(version);
  }

  protected readonly contentTabs = computed<DocTab[]>(() => {
    const s = this.service();
    const tabs: DocTab[] = [{ id: 'api', label: 'API Reference' }];
    if (this.demoEntry()) {
      tabs.push({ id: 'demo', label: 'Live Demo' });
    }
    tabs.push({ id: 'example', label: 'Example' });
    if (s?.guides && s.guides.length > 0) {
      tabs.push({ id: 'guides', label: 'Guides & Patterns' });
    }
    return tabs;
  });

  protected retryDemoLoad(): void {
    const entry = this.demoEntry();
    if (!entry || !this.isBrowser) {
      return;
    }
    this.resetLoadedDemo();
    void this.loadDemo(entry);
  }

  private resetLoadedDemo(): void {
    this.demoLoadToken++;
    this.loadedDemoKey = null;
    this.loadedDemoComponent.set(null);
    this.loadedDemoInjector.set(null);
    this.demoLoadError.set(null);
    this.demoState.set('idle');
    if (this.activeDemoInjector) {
      this.activeDemoInjector.destroy();
      this.activeDemoInjector = null;
    }
  }

  private async loadDemo(entry: DocsDemoEntry): Promise<void> {
    const token = ++this.demoLoadToken;
    const key = `${entry.section}:${entry.id}`;
    this.loadedDemoKey = key;
    this.demoLoadError.set(null);
    this.demoState.set('loading');

    try {
      const loaded = await entry.load();
      if (token !== this.demoLoadToken) {
        return;
      }

      const childInjector = createEnvironmentInjector(
        [{ provide: DEMO_CARD_HIDE_DOCS_LINK, useValue: true }, ...(loaded.providers ?? [])],
        this.environmentInjector,
      );

      if (this.activeDemoInjector) {
        this.activeDemoInjector.destroy();
      }
      this.activeDemoInjector = childInjector;
      this.loadedDemoInjector.set(childInjector);
      this.loadedDemoComponent.set(loaded.component);
      this.demoState.set('loaded');
    } catch (err) {
      if (token !== this.demoLoadToken) {
        return;
      }
      this.demoLoadError.set(err);
      this.demoState.set('error');
    }
  }

  /** Active tab derived from ?tab query param, validated against available tabs */
  protected readonly activeTab = computed<string>(() => {
    const tabParam = this.queryParamMap().get('tab');
    if (tabParam && this.contentTabs().some((t) => t.id === tabParam)) {
      return tabParam;
    }
    return 'api';
  });

  /** Active API variant derived from ?variant query param, saved preference, or service default */
  protected readonly apiVariant = computed<ApiVariant>(() => {
    const s = this.service();
    if (!s || !s.fnVersion) {
      return 'service';
    }
    if (s.methods.length === 0) {
      return 'fn';
    }
    const variantParam = this.queryParamMap().get('variant');
    if (variantParam === 'service' || variantParam === 'fn') {
      return variantParam;
    }
    return this.apiVariantPreference.preferred() ?? 'service';
  });

  protected selectTab(tab: string): void {
    const isValid = this.contentTabs().some((t) => t.id === tab);
    const nextTab = !isValid || tab === 'api' ? null : tab;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: nextTab },
      queryParamsHandling: 'merge',
    });
  }

  protected selectApiVariant(variant: ApiVariant): void {
    this.apiVariantPreference.setVariant(variant);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { variant },
      queryParamsHandling: 'merge',
    });
  }

  protected service = computed(() => this.resolvedConfig()?.service);

  protected readonly sourceUrl = computed<string | undefined>(() => {
    const cfg = this.resolvedConfig();
    if (!cfg) return undefined;
    return resolveDocsSourceUrl(`/docs/${cfg.section}/${cfg.service.id}`, this.apiVariant());
  });

  protected readonly npmPackage = computed(() => {
    const section = this.resolvedConfig()?.section;
    if (!section) return null;
    const basePkg = PACKAGES.find((p) => p.name === section)?.npmPackage ?? null;
    if (!basePkg) return null;
    const channel = resolveReleaseChannel(this.service()?.releaseChannel, basePkg);
    return channel === 'next' ? `${basePkg}@next` : basePkg;
  });

  protected readonly activeFiles = linkedSignal<string | undefined, Record<number, string>>({
    source: () => this.service()?.id,
    computation: () => ({}),
  });

  protected getActiveFile(guideIdx: number, files: GuideFile[]): GuideFile {
    const activeMap = this.activeFiles();
    const activeName = activeMap[guideIdx];
    if (activeName) {
      const match = files.find((f) => f.name === activeName);
      if (match) return match;
    }
    return files[0];
  }

  protected selectFile(guideIdx: number, fileName: string) {
    this.activeFiles.update((map) => ({ ...map, [guideIdx]: fileName }));
  }

  // Expose column constants to template
  protected readonly INPUTS_COLUMNS = INPUTS_COLUMNS;
  protected readonly OUTPUTS_COLUMNS = OUTPUTS_COLUMNS;

  protected hasBrowserSupport = computed(() => {
    const s = this.service();
    return Boolean(s?.browserSupport?.trim());
  });

  protected hasNotes = computed(() => {
    const s = this.service();
    return Boolean(s?.notes && s.notes.length > 0);
  });

  protected readonly parsedNotes = computed(() => {
    const notes = this.service()?.notes ?? [];
    return notes.map((note) => ({
      note,
      segments: this.parseNoteSegments(note),
    }));
  });

  protected parseNoteSegments(note: string): { text: string; isCode: boolean }[] {
    const segments: { text: string; isCode: boolean }[] = [];
    const regex = /`([^`]+)`/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(note)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ text: note.slice(lastIndex, match.index), isCode: false });
      }
      segments.push({ text: match[1], isCode: true });
      lastIndex = regex.lastIndex;
    }

    if (lastIndex < note.length) {
      segments.push({ text: note.slice(lastIndex), isCode: false });
    }

    return segments;
  }

  protected hasInputs = computed(() => {
    const s = this.service();
    return !!s && !!s.inputs && s.inputs.length > 0;
  });

  protected hasOutputs = computed(() => {
    const s = this.service();
    return !!s && !!s.outputs && s.outputs.length > 0;
  });

  protected hasMethods = computed(() => {
    const s = this.service();
    if (!s) return false;
    if (this.apiVariant() === 'fn' && s.fnVersion) {
      return s.fnVersion.fields.length > 0;
    }
    return s.methods.length > 0;
  });

  protected inputRows = computed<ApiRow[]>(() => {
    const s = this.service();
    if (!s?.inputs) return [];
    return s.inputs.map((input) => ({
      name: input.name,
      type: input.type,
      defaultValue: input.defaultValue ?? '-',
      description: input.description,
      ...(input.deprecated ? { deprecated: input.deprecated } : {}),
    }));
  });

  protected outputRows = computed<ApiRow[]>(() => {
    const s = this.service();
    if (!s?.outputs) return [];
    return s.outputs.map((output) => ({
      name: output.name,
      type: output.type,
      description: output.description,
      ...(output.deprecated ? { deprecated: output.deprecated } : {}),
    }));
  });

  protected importExample = computed(() => {
    const s = this.service();
    if (!s) return '';
    if (this.apiVariant() === 'fn' && s.fnVersion) {
      return `import { ${s.fnVersion.name} } from '${s.fnVersion.importPath}'`;
    }
    return `import { ${s.name} } from '${s.importPath}'`;
  });

  protected currentColumns = computed(() => {
    const s = this.service();
    if (s?.fnVersion && this.apiVariant() === 'fn') return FN_FIELDS_COLUMNS;
    return METHODS_COLUMNS;
  });

  protected methodRows = computed<ApiRow[]>(() => {
    const s = this.service();
    if (!s) return [];
    if (this.apiVariant() === 'fn' && s.fnVersion) {
      return s.fnVersion.fields as unknown as ApiRow[];
    }
    return s.methods as unknown as ApiRow[];
  });

  protected exampleCode = computed(() => {
    const s = this.service();
    if (!s) return '';
    if (this.apiVariant() === 'fn' && s.fnVersion?.example) {
      return s.fnVersion.example;
    }
    return s.example;
  });

  private readonly resolvedPackageName = computed(
    () => this.npmPackage() ?? this.service()?.importPath ?? null,
  );

  protected readonly releaseChannel = computed<ReleaseChannel>(() =>
    resolveReleaseChannel(
      this.service()?.releaseChannel,
      this.resolvedPackageName() ?? this.resolvedConfig()?.section,
    ),
  );

  protected readonly isUnpublished = computed(() => this.releaseChannel() === 'unpublished');

  protected readonly canOpenExampleInStackBlitz = computed(() => {
    return (
      !this.isUnpublished() &&
      Boolean(this.resolvedPackageName()) &&
      this.isRunnableComponentSnippet(this.exampleCode())
    );
  });

  protected readonly exampleUnpublishedBadge = computed<string | undefined>(() =>
    this.isUnpublished() &&
    Boolean(this.resolvedPackageName()) &&
    this.isRunnableComponentSnippet(this.exampleCode())
      ? 'Coming in next release'
      : undefined,
  );

  private isRunnableGuide(guide: GuideDoc): boolean {
    if (guide.files && guide.files.length > 0) {
      return guide.files.some(
        (file) => this.isTypeScriptFile(file) && this.isRunnableComponentSnippet(file.content),
      );
    }
    return this.isRunnableComponentSnippet(guide.code ?? '');
  }

  protected canOpenGuideInStackBlitz(guide: GuideDoc): boolean {
    if (this.isUnpublished() || !this.resolvedPackageName()) {
      return false;
    }
    return this.isRunnableGuide(guide);
  }

  protected openExampleInStackBlitz(): void {
    const options = this.buildExampleStackBlitzOptions();
    if (options) {
      this.stackBlitz.openDemo(options);
    }
  }

  protected openGuideInStackBlitz(guide: GuideDoc): void {
    const options = this.buildGuideStackBlitzOptions(guide);
    if (options) {
      this.stackBlitz.openDemo(options);
    }
  }

  private buildExampleStackBlitzOptions(): StackBlitzDemoOptions | null {
    const s = this.service();
    const packageName = this.resolvedPackageName();
    const releaseChannel = this.releaseChannel();
    const tsCode = this.exampleCode();
    if (
      !s ||
      !packageName ||
      releaseChannel === 'unpublished' ||
      !this.isRunnableComponentSnippet(tsCode)
    ) {
      return null;
    }
    const providers = resolveDocStackBlitzProviders(s, this.apiVariant(), tsCode);
    return {
      title: s.name,
      description: s.description,
      packageName,
      ...(releaseChannel !== 'latest' ? { releaseChannel } : {}),
      tsCode,
      htmlCode: '',
      ...(providers.length > 0 ? { providers } : {}),
    };
  }

  private buildGuideStackBlitzOptions(guide: GuideDoc): StackBlitzDemoOptions | null {
    const s = this.service();
    const packageName = this.resolvedPackageName();
    const releaseChannel = this.releaseChannel();
    if (!s || !packageName || releaseChannel === 'unpublished') {
      return null;
    }

    if (guide.files && guide.files.length > 0) {
      const primaryTsFile = guide.files.find(
        (file) => this.isTypeScriptFile(file) && this.isRunnableComponentSnippet(file.content),
      );
      if (!primaryTsFile) {
        return null;
      }

      const expectedHtmlName = primaryTsFile.name.replace(/\.ts$/, '.html');
      const primaryHtmlFile =
        guide.files.find((file) => file.name === expectedHtmlName) ??
        guide.files.find((file) => this.isHtmlFile(file));

      const extraFiles: Record<string, string> = {};
      for (const file of guide.files) {
        if (file !== primaryTsFile && file !== primaryHtmlFile) {
          extraFiles[`src/app/${file.name}`] = file.content;
        }
      }

      const providers = resolveDocStackBlitzProviders(s, this.apiVariant(), primaryTsFile.content);
      return {
        title: `${s.name} — ${guide.title}`,
        description: guide.description,
        packageName,
        ...(releaseChannel !== 'latest' ? { releaseChannel } : {}),
        tsCode: primaryTsFile.content,
        htmlCode: primaryHtmlFile?.content ?? '',
        ...(providers.length > 0 ? { providers } : {}),
        ...(Object.keys(extraFiles).length > 0 ? { extraFiles } : {}),
      };
    }

    const tsCode = guide.code ?? '';
    if (!this.isRunnableComponentSnippet(tsCode)) {
      return null;
    }

    const providers = resolveDocStackBlitzProviders(s, this.apiVariant(), tsCode);
    return {
      title: `${s.name} — ${guide.title}`,
      description: guide.description,
      packageName,
      ...(releaseChannel !== 'latest' ? { releaseChannel } : {}),
      tsCode,
      htmlCode: '',
      ...(providers.length > 0 ? { providers } : {}),
    };
  }

  private isRunnableComponentSnippet(code: string): boolean {
    return isRunnableComponentSnippet(code);
  }

  private isTypeScriptFile(file: GuideFile): boolean {
    const lang = file.language.toLowerCase();
    return lang === 'ts' || lang === 'typescript' || file.name.endsWith('.ts');
  }

  private isHtmlFile(file: GuideFile): boolean {
    const lang = file.language.toLowerCase();
    return lang === 'html' || file.name.endsWith('.html');
  }

  protected readonly activeTocId = this.tocScrollSpy.activeId;

  protected readonly methodsHeadingId = computed(() =>
    this.apiVariant() === 'fn' ? 'properties' : 'methods',
  );

  protected readonly methodsHeadingLabel = computed(() =>
    this.apiVariant() === 'fn' ? 'Properties' : 'Methods',
  );

  protected readonly interfaceEntries = computed(() => {
    const interfaces = this.resolvedConfig()?.interfaces ?? [];
    if (interfaces.length === 0) return [];

    const prefixItems: DocsTocItem[] = [];
    if (this.hasInputs()) prefixItems.push({ id: 'inputs', label: 'Inputs', level: 2 });
    if (this.hasOutputs()) prefixItems.push({ id: 'outputs', label: 'Outputs', level: 2 });
    if (this.hasMethods()) {
      prefixItems.push({
        id: this.methodsHeadingId(),
        label: this.methodsHeadingLabel(),
        level: 2,
      });
    }

    const deduped = deduplicateTocItems([
      ...prefixItems,
      ...interfaces.map((iface) => ({
        id: slugifyHeading(iface.name),
        label: iface.name,
        level: 3 as const,
      })),
    ]);

    const interfaceIds = deduped.slice(prefixItems.length);
    return interfaces.map((iface, idx) => ({
      ...iface,
      id: interfaceIds[idx].id,
    }));
  });

  protected readonly apiSymbolMap = computed<ApiSymbolMap>(() => {
    const cfg = this.resolvedConfig();
    if (!cfg) {
      return new Map();
    }

    const map = new Map<string, ApiSymbolTarget>();
    const currentRoute = `${cfg.backRoute}/${cfg.service.id}`;
    const version = this.docsVersion.version();
    const queryParams = this.versionQueryParams();

    // Tier 2: Version-aware portal APIs from docs navigation
    for (const lib of getNavLibrariesForVersion(version)) {
      for (const navSection of lib.sections) {
        for (const item of navSection.items) {
          if (item.route === currentRoute) {
            continue;
          }
          if (isValidSymbolIdentifier(item.label) && !map.has(item.label)) {
            map.set(item.label, {
              route: [item.route],
              queryParams,
            });
          }
        }
      }
    }

    // Tier 1: Same-page interface anchors (highest priority; overrides Tier 2)
    const seenSamePage = new Set<string>();
    for (const iface of this.interfaceEntries()) {
      const baseName = stripGenericParams(iface.name);
      if (isValidSymbolIdentifier(baseName) && !seenSamePage.has(baseName)) {
        seenSamePage.add(baseName);
        map.set(baseName, {
          route: [],
          fragment: iface.id,
        });
      }
    }

    return map;
  });

  protected readonly guideEntries = computed(() => {
    const guides = this.service()?.guides ?? [];
    if (guides.length === 0) return [];

    const deduped = deduplicateTocItems(
      guides.map((guide) => ({
        id: slugifyHeading(guide.title),
        label: guide.title,
        level: 2 as const,
      })),
    );

    return guides.map((guide, idx) => ({
      ...guide,
      id: deduped[idx].id,
    }));
  });

  protected readonly guideViewModels = computed(() => {
    const guides = this.guideEntries();
    if (guides.length === 0) return [];
    const hasPackage = Boolean(this.resolvedPackageName());
    const unpublished = this.isUnpublished();
    // Track activeFiles signal so file-tab switches recompute view models
    this.activeFiles();

    return guides.map((guide, idx) => {
      const files = guide.files && guide.files.length > 0 ? guide.files : null;
      const canOpenInStackBlitz = hasPackage ? this.canOpenGuideInStackBlitz(guide) : false;
      const unpublishedBadge =
        unpublished && hasPackage && this.isRunnableGuide(guide)
          ? 'Coming in next release'
          : undefined;
      return {
        guide,
        activeFile: files ? this.getActiveFile(idx, files) : null,
        canOpenInStackBlitz,
        unpublishedBadge,
      };
    });
  });

  protected readonly tocItems = computed<DocsTocItem[]>(() => {
    const tab = this.activeTab();
    if (tab === 'api') {
      const items: DocsTocItem[] = [];
      if (this.hasInputs()) {
        items.push({ id: 'inputs', label: 'Inputs', level: 2 });
      }
      if (this.hasOutputs()) {
        items.push({ id: 'outputs', label: 'Outputs', level: 2 });
      }
      if (this.hasMethods()) {
        items.push({
          id: this.methodsHeadingId(),
          label: this.methodsHeadingLabel(),
          level: 2,
        });
      }
      for (const iface of this.interfaceEntries()) {
        items.push({ id: iface.id, label: iface.name, level: 3 });
      }
      return items;
    }

    if (tab === 'guides') {
      return this.guideEntries().map((guide) => ({
        id: guide.id,
        label: guide.title,
        level: 2 as const,
      }));
    }

    return [];
  });

  protected onTocItemSelect(id: string): void {
    this.tocScrollSpy.selectHeading(id);
  }

  protected readonly INTERFACE_COLUMNS = INTERFACE_COLUMNS;
}
