import { Component, InjectionToken, PLATFORM_ID, inject, signal } from '@angular/core';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  UnifiedServiceDetailComponent,
  type ServiceDetailConfig,
} from './unified-service-detail.component';
import {
  METHODS_COLUMNS,
  FN_FIELDS_COLUMNS,
  type ServiceDoc,
} from '../../../docs/models/doc-meta.model';
import {
  ActivatedRoute,
  Router,
  UrlTree,
  convertToParamMap,
  provideRouter,
  type ParamMap,
} from '@angular/router';
import { BehaviorSubject, EMPTY } from 'rxjs';
import { DocsHistoryService } from '../../services/docs-history.service';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';
import { SearchService } from '../../../core/services/search.service';
import { DOCS_DEMO_RESOLVER } from '../../services/docs-demo-registry';
import { resolveDocsSourceUrl } from '../../data/docs-source-map.generated';
import { DemoCardComponent, type DemoCardConfig } from '../../../demo/shared/demo-card.component';
import { StackBlitzService } from '../../../demo/shared/stackblitz.service';

const TEST_DEMO_TOKEN = new InjectionToken<string>('TEST_DEMO_TOKEN');

@Component({
  selector: 'app-test-embedded-demo',
  imports: [DemoCardComponent],
  template: `
    <app-demo-card [demo]="demo">
      <p data-testid="embedded-demo-value">{{ tokenValue }}</p>
    </app-demo-card>
  `,
})
class TestEmbeddedDemoComponent {
  readonly tokenValue = inject(TEST_DEMO_TOKEN);
  readonly demo: DemoCardConfig = {
    id: 'clipboard',
    title: 'Clipboard API',
    docsRoute: '/docs/browser-web-apis/clipboard',
    sourcePath: 'apps/web/src/app/demo/services/clipboard/clipboard-demo.component.ts',
    packageName: '@angular-helpers/browser-web-apis',
    tsCode: 'export class ClipboardDemoComponent {}',
    htmlCode: '<p>Clipboard</p>',
  };
}

@Component({
  selector: 'app-crashing-demo',
  template: `<p>{{ explode() }}</p>`,
})
class CrashingDemoComponent {
  explode(): string {
    throw new Error('Simulated demo runtime crash');
  }
}

describe('UnifiedServiceDetailComponent', () => {
  let fixture: ComponentFixture<UnifiedServiceDetailComponent>;
  let component: UnifiedServiceDetailComponent;
  let queryParamMap$: BehaviorSubject<ParamMap>;
  let navigateSpy: ReturnType<typeof vi.fn>;
  let activatedRouteMock: {
    queryParamMap: BehaviorSubject<ParamMap>;
    readonly snapshot: { readonly queryParamMap: ParamMap };
  };

  const mockServiceDoc: ServiceDoc = {
    id: 'clipboard',
    name: 'ClipboardService',
    symbolKind: 'service',
    category: 'system',
    description: 'Reactive clipboard wrapper',
    importPath: '@angular-helpers/browser-web-apis',
    inputs: [
      {
        name: 'target',
        type: 'string',
        defaultValue: "'body'",
        description: 'Target selector',
      },
      {
        name: 'optionalInput',
        type: 'boolean',
        description: 'Input without defaultValue',
      },
    ],
    outputs: [
      {
        name: 'copied',
        type: 'EventEmitter<string>',
        description: 'Emits copied text',
      },
    ],
    methods: [
      {
        signature: 'writeText(text: string)',
        returns: 'Promise<boolean>',
        description: 'Writes text to clipboard',
      },
    ],
    example: 'const svc = inject(ClipboardService);',
    fnVersion: {
      name: 'injectClipboard',
      importPath: '@angular-helpers/browser-web-apis',
      fields: [
        {
          field: 'writeText',
          type: '(text: string) => Promise<boolean>',
          description: 'Writes text via function API',
        },
      ],
      example: 'const clipboard = injectClipboard();',
    },
    guides: [
      {
        title: 'Multi-file Guide',
        description: 'Guide with explorer files',
        files: [
          { name: 'comp.ts', language: 'ts', content: 'export class Comp {}' },
          { name: 'comp.html', language: 'html', content: '<div>Hello</div>' },
          { name: 'notes.txt', language: 'text', content: 'Some notes' },
        ],
      },
      {
        title: 'Single Snippet Guide',
        description: 'Guide without files array',
        code: 'console.log("pattern");',
      },
    ],
  };

  const fullConfig: ServiceDetailConfig = {
    service: mockServiceDoc,
    section: 'browser-web-apis',
    backRoute: '/docs/browser-web-apis',
    backLabel: 'browser-web-apis',
    interfaces: [
      {
        name: 'ClipboardConfig',
        description: 'Configuration options',
        properties: [{ name: 'timeout', type: 'number', description: 'Reset delay' }],
      },
    ],
  };

  let setVersionSpy: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    setVersionSpy = vi.fn();
    window.localStorage.clear();
    queryParamMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({}));
    activatedRouteMock = {
      queryParamMap: queryParamMap$,
      get snapshot() {
        return { queryParamMap: queryParamMap$.value };
      },
    };
    navigateSpy = vi.fn(
      (_commands: unknown[], extras?: { queryParams?: Record<string, string | null> }) => {
        const current: Record<string, string> = {};
        for (const key of queryParamMap$.value.keys) {
          const val = queryParamMap$.value.get(key);
          if (val !== null) {
            current[key] = val;
          }
        }
        if (extras?.queryParams) {
          for (const [key, val] of Object.entries(extras.queryParams)) {
            if (val === null || val === undefined) {
              delete current[key];
            } else {
              current[key] = val;
            }
          }
        }
        queryParamMap$.next(convertToParamMap(current));
        return Promise.resolve(true);
      },
    );

    await TestBed.configureTestingModule({
      imports: [UnifiedServiceDetailComponent],
      providers: [
        {
          provide: Router,
          useValue: {
            url: '/docs/browser-web-apis/clipboard',
            navigate: navigateSpy,
            events: EMPTY,
            createUrlTree: (commands: unknown[]) => {
              const path = commands.map(String).join('/');
              const tree = new UrlTree();
              (tree as unknown as { __path: string }).__path = path;
              return tree;
            },
            serializeUrl: (tree: UrlTree) => (tree as unknown as { __path?: string }).__path ?? '/',
          },
        },
        { provide: ActivatedRoute, useValue: activatedRouteMock },
        {
          provide: DocsVersionService,
          useValue: {
            version: signal(AngularVersion.v21),
            versionQueryParams: signal<Record<string, string> | null>({ v: '21' }),
            setVersion: setVersionSpy,
          },
        },
        {
          provide: SearchService,
          useValue: {
            open: vi.fn(),
            searchSuggestions: vi.fn().mockResolvedValue([]),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            isBookmarked: () => false,
            toggleBookmark: () => undefined,
            bookmarkedItems: signal([]),
            historyItems: signal([]),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UnifiedServiceDetailComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('should handle undefined config gracefully', () => {
    fixture.detectChanges();
    const cmp = component as any;

    expect(cmp.service()).toBeUndefined();
    expect(cmp.hasInputs()).toBe(false);
    expect(cmp.hasOutputs()).toBe(false);
    expect(cmp.hasMethods()).toBe(false);
    expect(cmp.inputRows()).toEqual([]);
    expect(cmp.outputRows()).toEqual([]);
    expect(cmp.methodRows()).toEqual([]);
    expect(cmp.importExample()).toBe('');
    expect(cmp.exampleCode()).toBe('');
    expect(cmp.contentTabs().length).toBe(2);
  });

  it('should render API reference tab, inputs, outputs, methods, and interfaces when config is provided', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const cmp = component as any;
    expect(cmp.apiVariant()).toBe('service');
    expect(cmp.activeTab()).toBe('api');
    expect(cmp.contentTabs().map((t: { id: string }) => t.id)).toEqual([
      'api',
      'demo',
      'example',
      'guides',
    ]);
    expect(cmp.hasInputs()).toBe(true);
    expect(cmp.hasOutputs()).toBe(true);
    expect(cmp.hasMethods()).toBe(true);
    expect(cmp.inputRows()).toEqual([
      {
        name: 'target',
        type: 'string',
        defaultValue: "'body'",
        description: 'Target selector',
      },
      {
        name: 'optionalInput',
        type: 'boolean',
        defaultValue: '-',
        description: 'Input without defaultValue',
      },
    ]);
    expect(cmp.outputRows().length).toBe(1);
    expect(cmp.currentColumns()).toBe(METHODS_COLUMNS);
    expect(cmp.importExample()).toBe(
      "import { ClipboardService } from '@angular-helpers/browser-web-apis'",
    );
    expect(cmp.exampleCode()).toBe('const svc = inject(ClipboardService);');

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('ClipboardService');
    expect(text).toContain('ClipboardConfig');
  });

  it('should switch between Service and Function API variants and persist to URL and localStorage', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const cmp = component as any;
    cmp.selectApiVariant('fn');
    fixture.detectChanges();

    expect(navigateSpy).toHaveBeenCalledWith([], {
      relativeTo: activatedRouteMock,
      queryParams: { variant: 'fn' },
      queryParamsHandling: 'merge',
    });
    expect(window.localStorage.getItem('ah-preferred-api-variant')).toBe('fn');
    expect(cmp.apiVariant()).toBe('fn');
    expect(cmp.hasMethods()).toBe(true);
    expect(cmp.currentColumns()).toBe(FN_FIELDS_COLUMNS);
    expect(cmp.methodRows()).toEqual(mockServiceDoc.fnVersion!.fields);
    expect(cmp.importExample()).toBe(
      "import { injectClipboard } from '@angular-helpers/browser-web-apis'",
    );
    expect(cmp.exampleCode()).toBe('const clipboard = injectClipboard();');
  });

  it('should default apiVariant to fn when service has fnVersion and 0 methods', () => {
    const fnOnlyConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        methods: [],
      },
    };

    fixture.componentRef.setInput('config', fnOnlyConfig);
    fixture.detectChanges();

    const cmp = component as any;
    expect(cmp.apiVariant()).toBe('fn');
  });

  it('should render Example and Guides tabs and allow selecting guide files', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const cmp = component as any;

    // Switch to example tab
    cmp.selectTab('example');
    fixture.detectChanges();
    expect(navigateSpy).toHaveBeenCalledWith([], {
      relativeTo: activatedRouteMock,
      queryParams: { tab: 'example' },
      queryParamsHandling: 'merge',
    });
    expect(fixture.nativeElement.querySelector('#panel-example')).toBeTruthy();

    // Switch to guides tab
    cmp.selectTab('guides');
    fixture.detectChanges();
    const guidesPanel = fixture.nativeElement.querySelector('#panel-guides');
    expect(guidesPanel).toBeTruthy();
    expect(guidesPanel.textContent).toContain('Multi-file Guide');
    expect(guidesPanel.textContent).toContain('Single Snippet Guide');

    // Selecting 'api' tab omits tab from queryParams
    cmp.selectTab('api');
    fixture.detectChanges();
    expect(navigateSpy).toHaveBeenLastCalledWith([], {
      relativeTo: activatedRouteMock,
      queryParams: { tab: null },
      queryParamsHandling: 'merge',
    });
    expect(cmp.activeTab()).toBe('api');

    const files = mockServiceDoc.guides![0].files!;
    expect(cmp.getActiveFile(0, files).name).toBe('comp.ts');

    cmp.selectFile(0, 'comp.html');
    fixture.detectChanges();
    expect(cmp.getActiveFile(0, files).name).toBe('comp.html');

    // Fallback to first file if selected file name is not found
    cmp.selectFile(0, 'non-existent.ts');
    expect(cmp.getActiveFile(0, files).name).toBe('comp.ts');
  });

  it('registers service detail config with DocsMarkdownService and clears on destroy', async () => {
    const { DocsMarkdownService } = await import('../../services/docs-markdown.service');
    const markdownService = TestBed.inject(DocsMarkdownService);

    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const md = markdownService.toMarkdown();
    expect(md).toContain('# ClipboardService');
    expect(md).toContain('## Methods');
    expect(md).toContain('ClipboardConfig');

    fixture.destroy();
    expect(markdownService.toMarkdown()).toBeNull();
  });

  it('should render scope, requiresSecureContext, browserSupport, and notes when populated', () => {
    const metadataConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        scope: 'provided',
        requiresSecureContext: true,
        browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
        notes: [
          'Requires permission.',
          'Use `watchPosition()` with `DestroyRef` for automatic cleanup.',
        ],
      },
    };

    fixture.componentRef.setInput('config', metadataConfig);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const headerMeta = el.querySelector('.header-meta');
    expect(headerMeta?.textContent).toContain('Injection Context');
    expect(headerMeta?.textContent).not.toContain('providedIn: provided');
    expect(headerMeta?.textContent).toContain('Requires HTTPS');

    const browserSupportCard = el.querySelector('[data-testid="browser-support-card"]');
    expect(browserSupportCard).toBeTruthy();
    expect(browserSupportCard?.textContent).toContain('Browser Support');
    expect(browserSupportCard?.textContent).toContain('Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓');

    const usageNotesCard = el.querySelector('[data-testid="usage-notes-card"]');
    expect(usageNotesCard).toBeTruthy();
    expect(usageNotesCard?.textContent).toContain('Usage Notes');
    expect(usageNotesCard?.textContent).toContain('Requires permission.');
    const inlineCodes = usageNotesCard?.querySelectorAll('code.docs-inline-code');
    expect(inlineCodes?.length).toBe(2);
    expect(inlineCodes?.[0].textContent).toBe('watchPosition()');
    expect(inlineCodes?.[1].textContent).toBe('DestroyRef');
  });

  it('should hide HTTPS badge, browserSupport card, and notes card when false or empty', () => {
    const minimalMetadataConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        scope: 'root',
        requiresSecureContext: false,
        browserSupport: '   ',
        notes: [],
      },
    };

    fixture.componentRef.setInput('config', minimalMetadataConfig);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const headerMeta = el.querySelector('.header-meta');
    expect(headerMeta?.textContent).toContain("providedIn: 'root'");
    expect(headerMeta?.textContent).not.toContain('Requires HTTPS');
    expect(el.querySelector('[data-testid="browser-support-card"]')).toBeNull();
    expect(el.querySelector('[data-testid="usage-notes-card"]')).toBeNull();
  });

  it('should render the compact package install bar mapped from config().section', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const switcher = el.querySelector('app-package-manager-switcher');
    expect(switcher).toBeTruthy();
    expect(switcher?.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/browser-web-apis',
    );
  });

  it('omits Live Demo tab when service has no registered demo', () => {
    const unmappedConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        id: 'battery',
        name: 'BatteryService',
      },
    };

    fixture.componentRef.setInput('config', unmappedConfig);
    fixture.detectChanges();

    const cmp = component as any;
    expect(cmp.contentTabs().map((t: { id: string }) => t.id)).toEqual([
      'api',
      'example',
      'guides',
    ]);
  });

  it('lazily loads demo only when Live Demo tab is activated, injects scoped providers, and hides duplicate Docs link', async () => {
    const loadSpy = vi.fn().mockResolvedValue({
      component: TestEmbeddedDemoComponent,
      providers: [{ provide: TEST_DEMO_TOKEN, useValue: 'scoped-provider-ok' }],
    });

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [UnifiedServiceDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: DocsHistoryService,
          useValue: {
            isBookmarked: () => false,
            toggleBookmark: () => undefined,
            bookmarkedItems: signal([]),
            historyItems: signal([]),
          },
        },
        {
          provide: DOCS_DEMO_RESOLVER,
          useValue: () => ({ id: 'clipboard', section: 'browser-web-apis', load: loadSpy }),
        },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(UnifiedServiceDetailComponent);
    localFixture.componentRef.setInput('config', fullConfig);
    localFixture.detectChanges();

    // Must not eagerly load demo while on API Reference tab
    expect(loadSpy).not.toHaveBeenCalled();

    // Activate Live Demo tab
    const demoTabBtn = localFixture.nativeElement.querySelector(
      '#tab-demo',
    ) as HTMLButtonElement | null;
    expect(demoTabBtn).toBeTruthy();
    demoTabBtn?.click();
    localFixture.detectChanges();
    await localFixture.whenStable();
    localFixture.detectChanges();

    expect(loadSpy).toHaveBeenCalledTimes(1);
    const panel = localFixture.nativeElement.querySelector('#panel-demo') as HTMLElement | null;
    expect(panel).toBeTruthy();
    expect(panel?.querySelector('[data-testid="embedded-demo-value"]')?.textContent?.trim()).toBe(
      'scoped-provider-ok',
    );
    // Duplicate Docs link inside embedded DemoCardComponent must be hidden
    expect(panel?.querySelector('a[aria-label^="Docs for"]')).toBeNull();
    // Source, Report Issue, and StackBlitz controls remain visible
    expect(panel?.querySelector('a[aria-label^="Source for"]')).toBeTruthy();
    expect(panel?.querySelector('button[aria-label^="Open in StackBlitz:"]')).toBeTruthy();

    localFixture.destroy();
  });

  it('does not load or instantiate demo components during SSR (PLATFORM_ID = server)', async () => {
    const loadSpy = vi.fn().mockResolvedValue({ component: TestEmbeddedDemoComponent });

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [UnifiedServiceDetailComponent],
      providers: [
        provideRouter([]),
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: DocsHistoryService,
          useValue: {
            isBookmarked: () => false,
            toggleBookmark: () => undefined,
            bookmarkedItems: signal([]),
            historyItems: signal([]),
          },
        },
        {
          provide: DOCS_DEMO_RESOLVER,
          useValue: () => ({ id: 'clipboard', section: 'browser-web-apis', load: loadSpy }),
        },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(UnifiedServiceDetailComponent);
    localFixture.componentRef.setInput('config', fullConfig);
    localFixture.detectChanges();

    const demoTabBtn = localFixture.nativeElement.querySelector(
      '#tab-demo',
    ) as HTMLButtonElement | null;
    demoTabBtn?.click();
    localFixture.detectChanges();
    await localFixture.whenStable();
    localFixture.detectChanges();

    expect(loadSpy).not.toHaveBeenCalled();
    expect(
      localFixture.nativeElement.querySelector('[data-testid="demo-ssr-placeholder"]'),
    ).toBeTruthy();

    localFixture.destroy();
  });

  it('catches runtime errors inside @boundary and renders WidgetErrorFallbackComponent', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [UnifiedServiceDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: DocsHistoryService,
          useValue: {
            isBookmarked: () => false,
            toggleBookmark: () => undefined,
            bookmarkedItems: signal([]),
            historyItems: signal([]),
          },
        },
        {
          provide: DOCS_DEMO_RESOLVER,
          useValue: () => ({
            id: 'clipboard',
            section: 'browser-web-apis',
            load: () => Promise.resolve({ component: CrashingDemoComponent }),
          }),
        },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(UnifiedServiceDetailComponent);
    localFixture.componentRef.setInput('config', fullConfig);
    localFixture.detectChanges();

    const demoTabBtn = localFixture.nativeElement.querySelector(
      '#tab-demo',
    ) as HTMLButtonElement | null;
    demoTabBtn?.click();
    localFixture.detectChanges();
    await localFixture.whenStable();
    localFixture.detectChanges();

    const fallback = localFixture.nativeElement.querySelector(
      '#panel-demo app-widget-error-fallback',
    );
    expect(fallback).toBeTruthy();
    expect(fallback?.textContent).toContain('ClipboardService');
    // Surrounding doc page header stays intact
    expect(localFixture.nativeElement.querySelector('app-docs-page-header')).toBeTruthy();

    localFixture.destroy();
  });

  it('renders WidgetErrorFallbackComponent when async demo loader rejects and retries on click', async () => {
    let shouldFail = true;
    const loadSpy = vi.fn().mockImplementation(async () => {
      if (shouldFail) {
        throw new Error('Chunk load failed');
      }
      return {
        component: TestEmbeddedDemoComponent,
        providers: [{ provide: TEST_DEMO_TOKEN, useValue: 'recovered-ok' }],
      };
    });

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [UnifiedServiceDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: DocsHistoryService,
          useValue: {
            isBookmarked: () => false,
            toggleBookmark: () => undefined,
            bookmarkedItems: signal([]),
            historyItems: signal([]),
          },
        },
        {
          provide: DOCS_DEMO_RESOLVER,
          useValue: () => ({ id: 'clipboard', section: 'browser-web-apis', load: loadSpy }),
        },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(UnifiedServiceDetailComponent);
    localFixture.componentRef.setInput('config', fullConfig);
    localFixture.detectChanges();

    (localFixture.nativeElement.querySelector('#tab-demo') as HTMLButtonElement).click();
    localFixture.detectChanges();
    await localFixture.whenStable();
    localFixture.detectChanges();

    const fallback = localFixture.nativeElement.querySelector(
      '#panel-demo app-widget-error-fallback',
    ) as HTMLElement | null;
    expect(fallback).toBeTruthy();
    expect(fallback?.textContent).toContain('Unable to load live demo');

    shouldFail = false;
    const retryBtn = fallback?.querySelector('button') as HTMLButtonElement | null;
    retryBtn?.click();
    localFixture.detectChanges();
    await localFixture.whenStable();
    localFixture.detectChanges();

    expect(loadSpy).toHaveBeenCalledTimes(2);
    expect(
      localFixture.nativeElement
        .querySelector('[data-testid="embedded-demo-value"]')
        ?.textContent?.trim(),
    ).toBe('recovered-ok');

    localFixture.destroy();
  });

  it('renders inline version-unavailable panel and switches version in one click', () => {
    fixture.componentRef.setInput('config', {
      status: 'version-unavailable',
      section: 'core',
      itemId: 'inject-error-boundary-reporter',
      itemName: 'injectErrorBoundaryReporter',
      currentVersion: AngularVersion.v21,
      availableVersion: AngularVersion.v22,
      backRoute: '/docs/core',
      backLabel: 'core',
      sectionLabel: 'Core',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const panel = el.querySelector('[data-testid="version-unavailable-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('injectErrorBoundaryReporter');
    expect(panel?.textContent).toContain('Angular v22');

    const switchBtn = el.querySelector<HTMLButtonElement>('[data-testid="switch-version-btn"]');
    expect(switchBtn?.textContent?.trim()).toBe('Switch to Angular v22');
    switchBtn?.click();
    expect(setVersionSpy).toHaveBeenCalledWith(AngularVersion.v22);

    const overviewLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="version-unavailable-overview-link"]',
    );
    expect(overviewLink?.getAttribute('href')).toContain('/docs/core');
  });

  it('renders scoped NotFoundComponent when resolution status is not-found', () => {
    fixture.componentRef.setInput('config', {
      status: 'not-found',
      section: 'core',
      itemId: 'missing-api',
      backRoute: '/docs/core',
      backLabel: 'core',
      requestedPath: '/docs/core/missing-api',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-not-found')).not.toBeNull();
    expect(el.querySelector('[data-testid="requested-url-pill"]')?.textContent?.trim()).toBe(
      '/docs/core/missing-api',
    );
  });

  it('should hydrate activeTab and apiVariant from URL query params and fall back on invalid tabs', () => {
    queryParamMap$.next(convertToParamMap({ tab: 'example', variant: 'fn' }));
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const cmp = component as any;
    expect(cmp.activeTab()).toBe('example');
    expect(cmp.apiVariant()).toBe('fn');
    expect(fixture.nativeElement.querySelector('#panel-example')).toBeTruthy();

    // Opening ?tab=guides on a service without guides falls back to 'api'
    const noGuidesConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        guides: [],
      },
    };
    queryParamMap$.next(convertToParamMap({ tab: 'guides', variant: 'fn' }));
    fixture.componentRef.setInput('config', noGuidesConfig);
    fixture.detectChanges();

    expect(cmp.activeTab()).toBe('api');
    expect(cmp.apiVariant()).toBe('fn');
  });

  it('should persist preferred API variant across route changes via localStorage', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const cmp = component as any;
    cmp.selectApiVariant('fn');
    fixture.detectChanges();
    expect(cmp.apiVariant()).toBe('fn');

    // Simulate navigating to another dual-variant service without ?variant query param
    queryParamMap$.next(convertToParamMap({}));
    fixture.componentRef.setInput('config', {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        id: 'battery',
        name: 'BatteryService',
      },
    });
    fixture.detectChanges();

    expect(cmp.apiVariant()).toBe('fn');
  });

  it('should clamp apiVariant for single-variant services regardless of URL or localStorage', () => {
    // Save 'fn' preference and request ?variant=fn on a service without fnVersion
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();
    const cmp = component as any;
    cmp.selectApiVariant('fn');
    fixture.detectChanges();

    const serviceOnlyConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        fnVersion: undefined,
      },
    };
    queryParamMap$.next(convertToParamMap({ variant: 'fn' }));
    fixture.componentRef.setInput('config', serviceOnlyConfig);
    fixture.detectChanges();
    expect(cmp.apiVariant()).toBe('service');

    // Save 'service' preference and request ?variant=service on a function-only service
    cmp.selectApiVariant('service');
    const fnOnlyConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        methods: [],
      },
    };
    queryParamMap$.next(convertToParamMap({ variant: 'service' }));
    fixture.componentRef.setInput('config', fnOnlyConfig);
    fixture.detectChanges();
    expect(cmp.apiVariant()).toBe('fn');
  });

  it('shows Open in StackBlitz in Example tab only for runnable @Component snippets and passes expected payload', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openDemoSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => undefined);

    // Non-component snippet (plain statement) hides StackBlitz button
    queryParamMap$.next(convertToParamMap({ tab: 'example' }));
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#panel-example .stackblitz-btn')).toBeNull();

    // Runnable @Component snippet shows StackBlitz button and opens StackBlitz with payload
    const componentSnippet = [
      "import { Component } from '@angular/core';",
      "import { injectPlatform } from '@angular-helpers/core';",
      '',
      '@Component({',
      "  selector: 'app-platform-aware',",
      "  template: '<p>{{ platform.isBrowser }}</p>',",
      '})',
      'export class PlatformAwareComponent {',
      '  protected readonly platform = injectPlatform();',
      '}',
    ].join('\n');

    const runnableConfig: ServiceDetailConfig = {
      service: {
        ...mockServiceDoc,
        id: 'inject-platform',
        name: 'injectPlatform',
        description: 'SSR-safe platform detection',
        importPath: '@angular-helpers/core',
        example: componentSnippet,
        fnVersion: undefined,
      },
      section: 'core',
      backRoute: '/docs/core',
      backLabel: 'core',
    };

    fixture.componentRef.setInput('config', runnableConfig);
    fixture.detectChanges();

    const sbBtn = fixture.nativeElement.querySelector(
      '#panel-example .stackblitz-btn',
    ) as HTMLButtonElement | null;
    expect(sbBtn).toBeTruthy();
    expect(sbBtn?.getAttribute('aria-label')).toBe('Open in StackBlitz: injectPlatform');

    sbBtn?.click();

    expect(openDemoSpy).toHaveBeenCalledTimes(1);
    expect(openDemoSpy).toHaveBeenCalledWith({
      title: 'injectPlatform',
      description: 'SSR-safe platform detection',
      packageName: '@angular-helpers/core',
      tsCode: componentSnippet,
      htmlCode: '',
    });
  });

  it('hides StackBlitz button for incomplete @Component snippets and injects providers for provided-scope services', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openDemoSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => undefined);

    queryParamMap$.next(convertToParamMap({ tab: 'example' }));

    // Incomplete @Component snippet missing selector, template, and @angular/core import
    fixture.componentRef.setInput('config', {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        id: 'incomplete',
        name: 'IncompleteService',
        scope: 'provided',
        example: `@Component({ providers: [IncompleteService] })\nexport class IncompleteComponent {}`,
        fnVersion: undefined,
      },
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#panel-example .stackblitz-btn')).toBeNull();

    // Valid provided-scope security service automatically injects matching provider
    const validSecuritySnippet = [
      "import { Component, inject } from '@angular/core';",
      "import { JwtService } from '@angular-helpers/security';",
      '@Component({ selector: "app-jwt-demo", template: "<p>JWT</p>" })',
      'export class JwtDemoComponent { private readonly jwt = inject(JwtService); }',
    ].join('\n');

    fixture.componentRef.setInput('config', {
      service: {
        ...mockServiceDoc,
        id: 'jwt',
        name: 'JwtService',
        scope: 'provided',
        importPath: '@angular-helpers/security',
        example: validSecuritySnippet,
        fnVersion: undefined,
      },
      section: 'security',
      backRoute: '/docs/security',
      backLabel: 'security',
    });
    fixture.detectChanges();

    const sbBtn = fixture.nativeElement.querySelector(
      '#panel-example .stackblitz-btn',
    ) as HTMLButtonElement | null;
    expect(sbBtn).toBeTruthy();
    sbBtn?.click();

    expect(openDemoSpy).toHaveBeenCalledWith({
      title: 'JwtService',
      description: 'Reactive clipboard wrapper',
      packageName: '@angular-helpers/security',
      tsCode: validSecuritySnippet,
      htmlCode: '',
      providers: [
        {
          importFrom: '@angular-helpers/security',
          imports: ['provideSecurity', 'withJwt'],
          expression: 'provideSecurity(withJwt())',
        },
      ],
    });
  });

  it('opens multi-file runnable guides in StackBlitz with extraFiles and hides button for non-component guides', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openDemoSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => undefined);

    const componentTs = [
      "import { Component } from '@angular/core';",
      "import type { Product } from './product.model';",
      '',
      '@Component({',
      "  selector: 'app-product-list',",
      "  templateUrl: './product-list.component.html',",
      '})',
      'export class ProductListComponent {',
      '  items: Product[] = [];',
      '}',
    ].join('\n');
    const componentHtml =
      '<ul>@for (item of items; track item.id) { <li>{{ item.name }}</li> }</ul>';
    const modelTs = 'export interface Product { id: string; name: string; }';

    const guidesConfig: ServiceDetailConfig = {
      ...fullConfig,
      section: 'storage',
      service: {
        ...mockServiceDoc,
        id: 'inject-entity-store',
        name: 'injectEntityStore',
        importPath: '@angular-helpers/storage',
        guides: [
          {
            title: 'Hexagonal Repository Guide',
            description: 'Multi-file component guide with companion model',
            files: [
              { name: 'product.model.ts', language: 'ts', content: modelTs },
              { name: 'product-list.component.ts', language: 'ts', content: componentTs },
              { name: 'product-list.component.html', language: 'html', content: componentHtml },
            ],
          },
          {
            title: 'CLI Command Pattern',
            description: 'Non-component CLI snippet',
            code: 'ng add @angular-helpers/schematics',
          },
        ],
      },
    };

    queryParamMap$.next(convertToParamMap({ tab: 'guides' }));
    fixture.componentRef.setInput('config', guidesConfig);
    fixture.detectChanges();

    const sbButtons = fixture.nativeElement.querySelectorAll(
      '#panel-guides .stackblitz-btn',
    ) as NodeListOf<HTMLButtonElement>;
    // Only the runnable component guide shows the StackBlitz button
    expect(sbButtons.length).toBe(1);
    expect(sbButtons[0].getAttribute('aria-label')).toBe(
      'Open in StackBlitz: Hexagonal Repository Guide',
    );

    sbButtons[0].click();

    expect(openDemoSpy).toHaveBeenCalledTimes(1);
    expect(openDemoSpy).toHaveBeenCalledWith({
      title: 'injectEntityStore — Hexagonal Repository Guide',
      description: 'Multi-file component guide with companion model',
      packageName: '@angular-helpers/storage',
      tsCode: componentTs,
      htmlCode: componentHtml,
      extraFiles: {
        'src/app/product.model.ts': modelTs,
      },
    });
  });

  it('opens single-snippet runnable guides and multi-file guides with fallback or missing HTML in StackBlitz', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openDemoSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => undefined);

    const singleComponentTs = [
      "import { Component } from '@angular/core';",
      '@Component({ selector: "app-single", template: "<p>Single</p>" })',
      'export class SingleGuideComponent {}',
    ].join('\n');
    const fallbackHtml = '<section>Fallback template</section>';
    const tsOnlyComponent = [
      "import { Component } from '@angular/core';",
      '@Component({ selector: "app-inline", template: "<span>Inline</span>" })',
      'export class InlineComponent {}',
    ].join('\n');

    const guidesConfig: ServiceDetailConfig = {
      ...fullConfig,
      section: 'core',
      service: {
        ...mockServiceDoc,
        id: 'inject-platform',
        name: 'injectPlatform',
        importPath: '@angular-helpers/core',
        guides: [
          {
            title: 'Single Snippet Component Guide',
            description: 'Runnable single-snippet guide',
            code: singleComponentTs,
          },
          {
            title: 'Fallback HTML Guide',
            description: 'Non-matching HTML filename with no extra files',
            files: [
              { name: 'custom.component.ts', language: 'typescript', content: tsOnlyComponent },
              { name: 'layout-view.html', language: 'HTML', content: fallbackHtml },
            ],
          },
          {
            title: 'Inline Template Multi-file Guide',
            description: 'TypeScript-only multi-file guide without HTML file',
            files: [{ name: 'inline-only.ts', language: 'txt', content: tsOnlyComponent }],
          },
        ],
      },
    };

    queryParamMap$.next(convertToParamMap({ tab: 'guides' }));
    fixture.componentRef.setInput('config', guidesConfig);
    fixture.detectChanges();

    const sbButtons = fixture.nativeElement.querySelectorAll(
      '#panel-guides .stackblitz-btn',
    ) as NodeListOf<HTMLButtonElement>;
    expect(sbButtons.length).toBe(3);

    sbButtons[0].click();
    expect(openDemoSpy).toHaveBeenNthCalledWith(1, {
      title: 'injectPlatform — Single Snippet Component Guide',
      description: 'Runnable single-snippet guide',
      packageName: '@angular-helpers/core',
      tsCode: singleComponentTs,
      htmlCode: '',
    });

    sbButtons[1].click();
    expect(openDemoSpy).toHaveBeenNthCalledWith(2, {
      title: 'injectPlatform — Fallback HTML Guide',
      description: 'Non-matching HTML filename with no extra files',
      packageName: '@angular-helpers/core',
      tsCode: tsOnlyComponent,
      htmlCode: fallbackHtml,
    });

    sbButtons[2].click();
    expect(openDemoSpy).toHaveBeenNthCalledWith(3, {
      title: 'injectPlatform — Inline Template Multi-file Guide',
      description: 'TypeScript-only multi-file guide without HTML file',
      packageName: '@angular-helpers/core',
      tsCode: tsOnlyComponent,
      htmlCode: '',
    });
  });

  it('guards StackBlitz helpers when package name or runnable component snippet is missing', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openDemoSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => undefined);
    const cmp = component as any;

    const noPackageConfig: ServiceDetailConfig = {
      ...fullConfig,
      section: 'unknown-section',
      service: {
        ...mockServiceDoc,
        importPath: '',
        example: 'const x = 1;',
      },
    };
    fixture.componentRef.setInput('config', noPackageConfig);
    fixture.detectChanges();

    expect(
      cmp.canOpenGuideInStackBlitz({
        title: 'No Package',
        description: 'Desc',
        code: '@Component({ template: "" }) export class A {}',
      }),
    ).toBe(false);
    cmp.openExampleInStackBlitz();
    cmp.openGuideInStackBlitz({
      title: 'No Package',
      description: 'Desc',
      code: '@Component({ template: "" }) export class A {}',
    });
    expect(openDemoSpy).not.toHaveBeenCalled();

    // Valid package name, but non-component examples & guides
    fixture.componentRef.setInput('config', {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        example: 'const plain = true;',
      },
    });
    fixture.detectChanges();

    cmp.openExampleInStackBlitz();
    cmp.openGuideInStackBlitz({
      title: 'Empty Code Guide',
      description: 'No code field',
    });
    cmp.openGuideInStackBlitz({
      title: 'Non-component Multi-file Guide',
      description: 'Only interface files',
      files: [{ name: 'types.ts', language: 'ts', content: 'export interface Foo { a: string; }' }],
    });
    expect(openDemoSpy).not.toHaveBeenCalled();
  });

  it('renders deterministic heading IDs, permalink anchors, and recomputes TOC on variant and tab switches', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // API Reference tab headings & IDs
    expect(el.querySelector('h2#inputs')).not.toBeNull();
    expect(el.querySelector('h2#outputs')).not.toBeNull();
    expect(el.querySelector('h2#methods')).not.toBeNull();
    expect(el.querySelector('h3#clipboard-config')).not.toBeNull();

    // Every heading has a clickable permalink anchor placed after the heading text
    for (const selector of ['h2#inputs', 'h2#outputs', 'h2#methods', 'h3#clipboard-config']) {
      const heading = el.querySelector(selector);
      expect(heading).not.toBeNull();
      const labelSpan = heading?.querySelector(':scope > span');
      const permalink = heading?.querySelector('a[data-testid="heading-permalink"]');
      expect(labelSpan).not.toBeNull();
      expect(permalink).not.toBeNull();
      expect(labelSpan?.compareDocumentPosition(permalink!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }

    // Desktop right rail & mobile disclosure render the same API TOC items
    const getDesktopTocLabels = () =>
      Array.from(el.querySelectorAll('nav[aria-label="On this page"] a')).map((a) =>
        a.textContent?.trim(),
      );
    expect(getDesktopTocLabels()).toEqual(['Inputs', 'Outputs', 'Methods', 'ClipboardConfig']);
    expect(el.querySelector('details[data-purpose="mobile-toc"] summary')?.textContent).toContain(
      'On this page (4)',
    );

    // Toggle Service -> Function updates Methods -> Properties immediately
    const cmp = component as any;
    cmp.selectApiVariant('fn');
    fixture.detectChanges();

    expect(el.querySelector('h2#properties')).not.toBeNull();
    expect(el.querySelector('h2#methods')).toBeNull();
    expect(getDesktopTocLabels()).toEqual(['Inputs', 'Outputs', 'Properties', 'ClipboardConfig']);

    // Switch to Guides & Patterns tab recomputes TOC to guide headings
    cmp.selectTab('guides');
    fixture.detectChanges();

    expect(el.querySelector('h2#multi-file-guide')).not.toBeNull();
    expect(el.querySelector('h2#single-snippet-guide')).not.toBeNull();
    expect(
      el.querySelector('h2#multi-file-guide a[data-testid="heading-permalink"]'),
    ).not.toBeNull();
    expect(getDesktopTocLabels()).toEqual(['Multi-file Guide', 'Single Snippet Guide']);

    // Switch to Example tab (no section headings) clears TOC without stale links
    cmp.selectTab('example');
    fixture.detectChanges();

    expect(el.querySelector('nav[aria-label="On this page"]')).toBeNull();
    expect(el.querySelector('details[data-purpose="mobile-toc"]')).toBeNull();
  });

  it('applies xl two-column grid and renders right-rail wrapper only when tocItems is non-empty', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cmp = component as any;
    const getServiceWrapper = () =>
      el.querySelector('app-docs-page-header')?.parentElement?.parentElement as HTMLElement | null;
    const getRightRailWrapper = () =>
      getServiceWrapper()?.querySelector(':scope > div.xl\\:sticky') as HTMLElement | null;

    const assertTwoColumnLayout = (expected: boolean) => {
      const wrapper = getServiceWrapper();
      expect(wrapper).not.toBeNull();
      for (const cls of [
        'xl:grid',
        'xl:grid-cols-[minmax(0,1fr)_220px]',
        'xl:gap-8',
        '2xl:gap-10',
        'items-start',
      ]) {
        expect(wrapper!.classList.contains(cls)).toBe(expected);
      }
      if (expected) {
        const rightRail = getRightRailWrapper();
        expect(rightRail).not.toBeNull();
        expect(rightRail?.querySelector('app-docs-toc')).not.toBeNull();
      } else {
        expect(getRightRailWrapper()).toBeNull();
        expect(el.querySelector('app-docs-toc')).toBeNull();
      }
    };

    // API tab with inputs/outputs/methods/interfaces -> two-column layout + right rail
    assertTwoColumnLayout(true);

    // Guides tab with guide entries -> two-column layout + right rail
    cmp.selectTab('guides');
    fixture.detectChanges();
    assertTwoColumnLayout(true);

    // Example tab -> empty TOC -> collapses to single column with no right-rail wrapper
    cmp.selectTab('example');
    fixture.detectChanges();
    assertTwoColumnLayout(false);

    // Demo tab -> empty TOC -> collapses to single column with no right-rail wrapper
    cmp.selectTab('demo');
    fixture.detectChanges();
    assertTwoColumnLayout(false);

    // API tab with no inputs, outputs, methods, or interfaces -> empty TOC -> collapses to single column
    const emptyApiConfig: ServiceDetailConfig = {
      ...fullConfig,
      interfaces: [],
      service: {
        ...mockServiceDoc,
        inputs: [],
        outputs: [],
        methods: [],
        fnVersion: undefined,
      },
    };
    cmp.selectTab('api');
    fixture.componentRef.setInput('config', emptyApiConfig);
    fixture.detectChanges();
    assertTwoColumnLayout(false);
  });

  it('renders focused widget inside chromeless embedded frame with a single h1 and no demo hero', async () => {
    const { resolveDocsDemo } = await import('../../services/docs-demo-registry');
    const workerHttpConfig: ServiceDetailConfig = {
      service: {
        ...mockServiceDoc,
        id: 'transport',
        name: 'WorkerTransport',
        importPath: '@angular-helpers/worker-http/transport',
      },
      section: 'worker-http',
      backRoute: '/docs/worker-http',
      backLabel: 'worker-http',
    };

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [UnifiedServiceDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: DocsHistoryService,
          useValue: {
            isBookmarked: () => false,
            toggleBookmark: () => undefined,
            bookmarkedItems: signal([]),
            historyItems: signal([]),
          },
        },
        {
          provide: DOCS_DEMO_RESOLVER,
          useValue: resolveDocsDemo,
        },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(UnifiedServiceDetailComponent);
    localFixture.componentRef.setInput('config', workerHttpConfig);
    localFixture.detectChanges();

    const demoTabBtn = localFixture.nativeElement.querySelector(
      '#tab-demo',
    ) as HTMLButtonElement | null;
    expect(demoTabBtn).toBeTruthy();
    demoTabBtn?.click();

    const root = localFixture.nativeElement as HTMLElement;
    await vi.waitFor(
      () => {
        localFixture.detectChanges();
        const frame = root.querySelector('[data-testid="docs-demo-frame"]') as HTMLElement | null;
        expect(frame?.querySelector('.docs-demo-widget-frame')).toBeTruthy();
      },
      { timeout: 5000 },
    );

    const frame = root.querySelector('[data-testid="docs-demo-frame"]') as HTMLElement | null;
    expect(frame).toBeTruthy();
    expect(frame?.classList.contains('demo-embedded-frame')).toBe(true);
    expect(root.querySelectorAll('h1').length).toBe(1);
    expect(frame?.querySelector('app-demo-hero')).toBeNull();
    expect(frame?.querySelectorAll('app-demo-card').length).toBe(1);

    localFixture.destroy();
  });

  it('scopes version-unavailable overview link to ?v= only and strips route-local query params', async () => {
    const { Router } = await import('@angular/router');
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [UnifiedServiceDetailComponent],
      providers: [
        provideRouter([]),
        {
          provide: DocsHistoryService,
          useValue: {
            isBookmarked: () => false,
            toggleBookmark: () => undefined,
            bookmarkedItems: signal([]),
            historyItems: signal([]),
          },
        },
      ],
    }).compileComponents();

    const router = TestBed.inject(Router);
    await router.navigateByUrl(
      '/?tab=example&variant=fn&q=http&pkg=core&fn=1&exp=1&sort=name&v=21',
    );

    const localFixture = TestBed.createComponent(UnifiedServiceDetailComponent);
    localFixture.componentRef.setInput('config', {
      status: 'version-unavailable',
      section: 'core',
      itemId: 'inject-error-boundary-reporter',
      itemName: 'injectErrorBoundaryReporter',
      currentVersion: AngularVersion.v21,
      availableVersion: AngularVersion.v22,
      backRoute: '/docs/core',
      backLabel: 'core',
      sectionLabel: 'Core Foundation',
    });
    localFixture.detectChanges();

    const overviewLink = localFixture.nativeElement.querySelector(
      '[data-testid="version-unavailable-overview-link"]',
    ) as HTMLAnchorElement | null;
    expect(overviewLink?.getAttribute('href')).toBe('/docs/core?v=21');

    // Without ?v=, overview fallback link omits query string even when route-local params are present
    await router.navigateByUrl('/?tab=example&variant=fn');
    localFixture.detectChanges();
    expect(overviewLink?.getAttribute('href')).toBe('/docs/core');

    localFixture.destroy();
  });

  it('memoizes parsedNotes and guideViewModels across repeated checks and resets activeFiles on service switch', () => {
    const notesAndGuidesConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        notes: [
          'Use `injectEntityStore()` with `DestroyRef`.',
          'Supports `OnPush` and zoneless Angular.',
        ],
        guides: [
          {
            title: 'Multi-file Guide',
            description: 'Guide with explorer files',
            files: [
              {
                name: 'comp.ts',
                language: 'ts',
                content:
                  "import { Component } from '@angular/core';\n@Component({ selector: 'app-comp', template: '' }) export class Comp {}",
              },
              { name: 'comp.html', language: 'html', content: '<div>Hello</div>' },
            ],
          },
          {
            title: 'Single Snippet Guide',
            description: 'Guide without files array',
            code: 'console.log("pattern");',
          },
        ],
      },
    };

    fixture.componentRef.setInput('config', notesAndGuidesConfig);
    (component as any).selectTab('guides');
    fixture.detectChanges();

    const cmp = component as any;
    const getActiveFileSpy = vi.spyOn(cmp, 'getActiveFile');
    const canOpenGuideSpy = vi.spyOn(cmp, 'canOpenGuideInStackBlitz');
    const parseNotesSpy = vi.spyOn(cmp, 'parseNoteSegments');

    // 60 repeated checks / resize ticks must not recompute memoized view helpers
    for (let i = 0; i < 60; i++) {
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
    }

    expect(getActiveFileSpy).toHaveBeenCalledTimes(0);
    expect(canOpenGuideSpy).toHaveBeenCalledTimes(0);
    expect(parseNotesSpy).toHaveBeenCalledTimes(0);

    // Switching a multi-file guide tab updates the active file under OnPush
    cmp.selectFile(0, 'comp.html');
    fixture.detectChanges();
    expect(cmp.guideViewModels()[0].activeFile?.name).toBe('comp.html');
    expect(cmp.guideViewModels()[0].canOpenInStackBlitz).toBe(true);
    expect(cmp.guideViewModels()[1].canOpenInStackBlitz).toBe(false);

    // Switching to another service resets activeFiles so stale tab selections do not leak
    fixture.componentRef.setInput('config', {
      ...notesAndGuidesConfig,
      service: {
        ...notesAndGuidesConfig.service,
        id: 'other-service',
        name: 'OtherService',
      },
    });
    fixture.detectChanges();
    expect(cmp.activeFiles()).toEqual({});
    expect(cmp.guideViewModels()[0].activeFile?.name).toBe('comp.ts');
  });

  it('appends @next to install command and threads releaseChannel: next into StackBlitz for next-channel APIs', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openDemoSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => undefined);

    const componentSnippet = [
      "import { Component } from '@angular/core';",
      "import { injectAiAgent } from '@angular-helpers/ai';",
      '',
      '@Component({',
      "  selector: 'app-ai-agent',",
      "  template: '<p>Agent</p>',",
      '})',
      'export class AiAgentComponent {',
      '  protected readonly agent = injectAiAgent();',
      '}',
    ].join('\n');

    queryParamMap$.next(convertToParamMap({ tab: 'example' }));
    fixture.componentRef.setInput('config', {
      service: {
        ...mockServiceDoc,
        id: 'inject-ai-agent',
        name: 'injectAiAgent',
        description: 'Multi-step agent loop',
        importPath: '@angular-helpers/ai',
        releaseChannel: 'next',
        example: componentSnippet,
        fnVersion: undefined,
      },
      section: 'ai',
      backRoute: '/docs/ai',
      backLabel: 'ai',
    } satisfies ServiceDetailConfig);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/ai@next');

    const sbBtn = fixture.nativeElement.querySelector(
      '#panel-example .stackblitz-btn',
    ) as HTMLButtonElement | null;
    expect(sbBtn).toBeTruthy();
    sbBtn?.click();

    expect(openDemoSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'injectAiAgent',
        packageName: '@angular-helpers/ai@next',
        releaseChannel: 'next',
      }),
    );
  });

  it('suppresses StackBlitz CTA and renders Coming in next release badges for unpublished APIs', () => {
    const stackBlitz = TestBed.inject(StackBlitzService);
    const openDemoSpy = vi.spyOn(stackBlitz, 'openDemo').mockImplementation(() => undefined);

    const componentSnippet = [
      "import { Component } from '@angular/core';",
      "import { aiResource } from '@angular-helpers/ai';",
      '',
      '@Component({',
      "  selector: 'app-ai-resource',",
      "  template: '<p>Resource</p>',",
      '})',
      'export class AiResourceComponent {',
      '  protected readonly res = aiResource({ request: () => undefined });',
      '}',
    ].join('\n');

    queryParamMap$.next(convertToParamMap({ tab: 'example' }));
    fixture.componentRef.setInput('config', {
      service: {
        ...mockServiceDoc,
        id: 'ai-resource',
        name: 'aiResource',
        description: 'Declarative AI resource',
        importPath: '@angular-helpers/ai',
        releaseChannel: 'unpublished',
        example: componentSnippet,
        fnVersion: undefined,
      },
      section: 'ai',
      backRoute: '/docs/ai',
      backLabel: 'ai',
    } satisfies ServiceDetailConfig);
    fixture.detectChanges();

    expect(
      fixture.nativeElement
        .querySelector('[data-testid="install-channel-badge"]')
        ?.textContent?.trim(),
    ).toBe('Coming in next release');
    expect(
      fixture.nativeElement.querySelector('[data-testid="unreleased-api-banner"]'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="next-channel-api-banner"]'),
    ).toBeNull();
    expect(fixture.nativeElement.querySelector('#panel-example .stackblitz-btn')).toBeNull();
    expect(
      fixture.nativeElement
        .querySelector('#panel-example [data-testid="stackblitz-unpublished-badge"]')
        ?.textContent?.trim(),
    ).toBe('Coming in next release');

    (component as any).openExampleInStackBlitz();
    expect(openDemoSpy).not.toHaveBeenCalled();
  });

  it('inherits next releaseChannel and renders prerelease banner for AI services without explicit releaseChannel', () => {
    fixture.componentRef.setInput('config', {
      service: {
        ...mockServiceDoc,
        id: 'provide-ai',
        name: 'provideAi',
        description: 'Configures AI providers',
        importPath: '@angular-helpers/ai',
        releaseChannel: undefined,
        fnVersion: undefined,
      },
      section: 'ai',
      backRoute: '/docs/ai',
      backLabel: 'ai',
    } satisfies ServiceDetailConfig);
    fixture.detectChanges();

    const cmp = component as any;
    expect(cmp.releaseChannel()).toBe('next');
    expect(cmp.npmPackage()).toBe('@angular-helpers/ai@next');
    expect(
      fixture.nativeElement.querySelector('[data-testid="next-channel-api-banner"]'),
    ).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="unreleased-api-banner"]')).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/ai@next');
  });

  it('omits prerelease and unpublished banners for latest-channel packages without explicit releaseChannel', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const cmp = component as any;
    expect(cmp.releaseChannel()).toBe('latest');
    expect(cmp.npmPackage()).toBe('@angular-helpers/browser-web-apis');
    expect(
      fixture.nativeElement.querySelector('[data-testid="next-channel-api-banner"]'),
    ).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="unreleased-api-banner"]')).toBeNull();
  });

  it('passes exact blob/main sourceUrl to DocsPageHeaderComponent and switches to fnSource on fn variant', () => {
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    const expectedServiceUrl = resolveDocsSourceUrl('/docs/browser-web-apis/clipboard', 'service');
    const expectedFnUrl = resolveDocsSourceUrl('/docs/browser-web-apis/clipboard', 'fn');
    expect(expectedServiceUrl).toMatch(
      /^https:\/\/github\.com\/Gaspar1992\/angular-helpers\/blob\/main\/libs\/.+\.ts#L\d+-L\d+$/,
    );
    expect(expectedFnUrl).toMatch(
      /^https:\/\/github\.com\/Gaspar1992\/angular-helpers\/blob\/main\/libs\/.+\.ts#L\d+-L\d+$/,
    );
    expect(expectedFnUrl).not.toBe(expectedServiceUrl);

    const viewSourceLink = fixture.nativeElement.querySelector(
      '[data-testid="view-source-link"]',
    ) as HTMLAnchorElement | null;
    expect(viewSourceLink).toBeTruthy();
    expect(viewSourceLink?.getAttribute('href')).toBe(expectedServiceUrl);

    (component as any).selectApiVariant('fn');
    fixture.detectChanges();

    const updatedLink = fixture.nativeElement.querySelector(
      '[data-testid="view-source-link"]',
    ) as HTMLAnchorElement | null;
    expect(updatedLink?.getAttribute('href')).toBe(expectedFnUrl);
  });

  it('builds a two-tier version-aware apiSymbolMap prioritizing same-page interfaces over portal APIs', () => {
    const versionSignal = TestBed.inject(DocsVersionService).version as ReturnType<
      typeof signal<AngularVersion>
    >;
    const queryParamsSignal = TestBed.inject(DocsVersionService).versionQueryParams as ReturnType<
      typeof signal<Record<string, string> | null>
    >;

    const configWithGenericInterface: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        methods: [
          {
            name: 'createResource',
            signature:
              'createResource<T, R>(opts: StorageResourceOptions<T, R>): WorkerPool | null',
            returns: 'StorageResourceOptions<T, R>',
            description: 'Uses same-page interface and portal API.',
          },
        ],
      },
      interfaces: [
        {
          name: 'StorageResourceOptions<T, R>',
          description: 'Options interface with generic params',
          properties: [{ name: 'key', type: 'string', description: 'Storage key' }],
        },
        {
          name: 'WorkerPool',
          description: 'Same-page interface colliding with portal API name',
          properties: [{ name: 'size', type: 'number', description: 'Pool size' }],
        },
      ],
    };

    // Under v21 (default in this spec): v22-only APIs like debouncedSignal must be excluded
    versionSignal.set(AngularVersion.v21);
    queryParamsSignal.set({ v: '21' });
    fixture.componentRef.setInput('config', configWithGenericInterface);
    fixture.detectChanges();

    const cmp = component as any;
    const v21Map = cmp.apiSymbolMap();

    // Tier 1 strips <T, R> and links to same-page fragment
    expect(v21Map.get('StorageResourceOptions')).toEqual({
      route: [],
      fragment: 'storage-resource-options-t-r',
    });
    // Tier 1 overrides Tier 2 portal API of the same name
    expect(v21Map.get('WorkerPool')).toEqual({
      route: [],
      fragment: 'worker-pool',
    });
    // Tier 2 includes v21 portal APIs with versionQueryParams
    expect(v21Map.get('injectPlatform')).toEqual({
      route: ['/docs/core/inject-platform'],
      queryParams: { v: '21' },
    });
    // Tier 2 excludes v22-only APIs when viewing v21
    expect(v21Map.has('debouncedSignal')).toBe(false);
    // Tier 2 skips self-route (/docs/browser-web-apis/clipboard -> label 'Clipboard')
    expect(v21Map.has('Clipboard')).toBe(false);

    // Under v22: v22-only APIs become available
    versionSignal.set(AngularVersion.v22);
    queryParamsSignal.set({ v: '22' });
    fixture.detectChanges();

    const v22Map = cmp.apiSymbolMap();
    expect(v22Map.get('debouncedSignal')).toEqual({
      route: ['/docs/core/debounced-signal'],
      queryParams: { v: '22' },
    });
  });

  it('renders section-scoped row IDs, row permalinks, and inline symbol links across all API tables', () => {
    const richConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        methods: [
          {
            name: 'configure',
            signature: 'configure(opts: ClipboardConfig): injectPlatform',
            returns: 'ClipboardConfig',
            description: 'Configures clipboard options.',
          },
        ],
      },
    };

    fixture.componentRef.setInput('config', richConfig);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('tr#inputs-target')).not.toBeNull();
    expect(host.querySelector('tr#outputs-copied')).not.toBeNull();
    expect(host.querySelector('tr#methods-configure')).not.toBeNull();
    expect(host.querySelector('tr#clipboard-config-timeout')).not.toBeNull();

    // Every anchored row renders a permalink trigger
    expect(
      host.querySelector('tr#methods-configure a[data-testid="heading-permalink"]'),
    ).not.toBeNull();
    expect(
      host.querySelector('tr#clipboard-config-timeout a[data-testid="heading-permalink"]'),
    ).not.toBeNull();

    // Method row renders symbol links for both same-page interface and portal API
    const methodLinks = Array.from(
      host.querySelectorAll('tr#methods-configure a.api-symbol-link'),
    ).map((el) => el.textContent);
    expect(methodLinks).toEqual(['ClipboardConfig', 'injectPlatform', 'ClipboardConfig']);
  });

  it('renders Deprecated header badge, deprecation callout banner, and deprecated input/output/method rows', () => {
    const deprecatedConfig: ServiceDetailConfig = {
      ...fullConfig,
      service: {
        ...mockServiceDoc,
        deprecated: {
          message: 'Prefer `provideSecurity(withWebCrypto())` for tree-shaking.',
          replacement: 'provideSecurity',
          since: 'v22',
        },
        inputs: [
          {
            name: 'legacyTarget',
            type: 'string',
            description: 'Old selector input',
            deprecated: {
              message: 'Use `target` instead.',
              replacement: 'target',
            },
          },
        ],
        outputs: [
          {
            name: 'legacyCopied',
            type: 'EventEmitter<string>',
            description: 'Old output',
            deprecated: {
              message: 'Use `copied` instead.',
              replacement: 'copied',
            },
          },
        ],
        methods: [
          {
            name: 'getStatus',
            signature: 'getStatus(name: string): Observable<string>',
            returns: 'Observable<string>',
            description: 'Legacy status stream',
            deprecated: {
              message: 'Use `getStatusSignal` instead.',
              replacement: 'getStatusSignal',
            },
          },
        ],
      },
    };

    fixture.componentRef.setInput('config', deprecatedConfig);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const headerBadge = host.querySelector('[data-testid="deprecated-badge"]');
    expect(headerBadge?.textContent?.trim()).toBe('Deprecated');

    const banner = host.querySelector('[data-testid="deprecated-api-banner"]');
    expect(banner).toBeTruthy();
    expect(banner?.getAttribute('role')).toBe('alert');
    expect(banner?.textContent).toContain('Deprecated (since v22):');
    expect(banner?.textContent).toContain('provideSecurity(withWebCrypto())');

    expect(
      host.querySelector('tr#inputs-legacy-target [data-testid="api-row-deprecated-badge"]'),
    ).toBeTruthy();
    expect(
      host.querySelector('tr#outputs-legacy-copied [data-testid="api-row-deprecated-badge"]'),
    ).toBeTruthy();
    expect(
      host.querySelector('tr#methods-get-status [data-testid="api-row-deprecated-note"]')
        ?.textContent,
    ).toContain('getStatusSignal');
  });

  it('renders next-channel-api-banner for AI services inheriting next from package defaults and omits banners for latest services', () => {
    fixture.componentRef.setInput('config', {
      service: {
        ...mockServiceDoc,
        id: 'provide-ai',
        name: 'provideAi',
        description: 'Configures @angular-helpers/ai',
        importPath: '@angular-helpers/ai',
        releaseChannel: undefined,
        fnVersion: undefined,
      },
      section: 'ai',
      backRoute: '/docs/ai',
      backLabel: 'ai',
    } satisfies ServiceDetailConfig);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const nextBanner = host.querySelector('[data-testid="next-channel-api-banner"]');
    expect(nextBanner).not.toBeNull();
    expect(nextBanner?.textContent).toContain('provideAi');
    expect(nextBanner?.textContent).toContain('@next');
    expect(host.querySelector('[data-testid="unreleased-api-banner"]')).toBeNull();
    expect(host.querySelector('[data-testid="install-channel-badge"]')?.textContent?.trim()).toBe(
      'Prerelease (@next)',
    );
    expect(host.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/ai@next',
    );

    // Unpublished per-API override renders unreleased-api-banner instead
    fixture.componentRef.setInput('config', {
      service: {
        ...mockServiceDoc,
        id: 'ai-resource',
        name: 'aiResource',
        description: 'Declarative AI resource',
        importPath: '@angular-helpers/ai',
        releaseChannel: 'unpublished',
        fnVersion: undefined,
      },
      section: 'ai',
      backRoute: '/docs/ai',
      backLabel: 'ai',
    } satisfies ServiceDetailConfig);
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="unreleased-api-banner"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="next-channel-api-banner"]')).toBeNull();

    // Latest package renders neither banner
    fixture.componentRef.setInput('config', fullConfig);
    fixture.detectChanges();

    expect(host.querySelector('[data-testid="unreleased-api-banner"]')).toBeNull();
    expect(host.querySelector('[data-testid="next-channel-api-banner"]')).toBeNull();
  });
});
