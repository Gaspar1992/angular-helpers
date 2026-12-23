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
import { ActivatedRoute, Router, UrlTree, convertToParamMap, type ParamMap } from '@angular/router';
import { BehaviorSubject, EMPTY } from 'rxjs';
import { DocsHistoryService } from '../../services/docs-history.service';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';
import { SearchService } from '../../../core/services/search.service';
import { signal } from '@angular/core';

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
    expect(cmp.contentTabs().length).toBe(3);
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
    expect(markdownService.currentPage()).toBeNull();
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
    expect(headerMeta?.textContent).toContain('providedIn: provided');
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
    expect(headerMeta?.textContent).toContain('providedIn: root');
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
});
