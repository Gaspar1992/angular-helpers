import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UnifiedOverviewComponent, type OverviewConfig } from './unified-overview.component';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';

describe('UnifiedOverviewComponent', () => {
  let fixture: ComponentFixture<UnifiedOverviewComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [UnifiedOverviewComponent],
      providers: [provideRouter([{ path: '**', children: [] }])],
    }).compileComponents();

    fixture = TestBed.createComponent(UnifiedOverviewComponent);
  });

  it('strips nested anchor tags from service descriptions while preserving inner text', () => {
    const config: OverviewConfig = {
      packageName: 'openlayers',
      npmPackage: '@angular-helpers/openlayers',
      lead: 'OpenLayers wrapper.',
      providerExample: 'const x = 1;',
      serviceGroups: [
        {
          label: 'Core',
          icon: '🗺️',
          items: [
            {
              id: 'map',
              name: 'OlMapComponent',
              description:
                'Root component for <a href="https://openlayers.org/" target="_blank">OpenLayers</a> maps.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('a.demo-card') as HTMLAnchorElement | null;
    expect(card).not.toBeNull();
    expect(card?.querySelector('a')).toBeNull();
    expect(card?.textContent).toContain('Root component for OpenLayers maps.');
  });

  it('formats inline backtick code spans in service descriptions', () => {
    const config: OverviewConfig = {
      packageName: 'core',
      npmPackage: '@angular-helpers/core',
      lead: 'Core utilities.',
      providerExample: 'const x = 1;',
      serviceGroups: [
        {
          label: 'Utilities',
          icon: '⚡',
          items: [
            {
              id: 'signal-helper',
              name: 'signalHelper',
              description: 'Uses `signal()` under the hood.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const code = fixture.nativeElement.querySelector(
      'a.demo-card code.docs-inline-code',
    ) as HTMLElement | null;
    expect(code).not.toBeNull();
    expect(code?.textContent).toBe('signal()');

    fixture.componentRef.setInput('config', {
      ...config,
      serviceGroups: [
        {
          label: 'Utilities',
          icon: '⚡',
          items: [
            {
              id: 'component-resource',
              name: 'componentResource',
              description: 'Typed `inputBinding`/`outputBinding`/`twoWayBinding` support.',
            },
          ],
        },
      ],
    });
    fixture.detectChanges();

    const description = fixture.nativeElement.querySelector(
      'a.demo-card p',
    ) as HTMLParagraphElement | null;
    expect(description?.querySelectorAll('wbr').length).toBe(2);
    expect(description?.textContent).toBe(
      'Typed inputBinding/outputBinding/twoWayBinding support.',
    );
  });

  it('registers overview config with DocsMarkdownService and clears on destroy', async () => {
    const { DocsMarkdownService } = await import('../../services/docs-markdown.service');
    const markdownService = TestBed.inject(DocsMarkdownService);

    const config: OverviewConfig = {
      packageName: 'core',
      npmPackage: '@angular-helpers/core',
      lead: 'Core utilities.',
      providerExample: 'const x = 1;',
      serviceGroups: [],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    expect(markdownService.toMarkdown()).toContain('# core');
    expect(markdownService.toMarkdown()).toContain('Core utilities.');

    fixture.destroy();
    expect(markdownService.currentPage()).toBeNull();
  });

  it('renders "On this page:" pills as RouterLink fragment links preserving query parameters', async () => {
    const { Router } = await import('@angular/router');
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?v=21');

    const config: OverviewConfig = {
      packageName: 'browser-web-apis',
      npmPackage: '@angular-helpers/browser-web-apis',
      lead: 'Browser Web APIs.',
      providerExample: 'provideBrowserWebApis();',
      serviceGroups: [
        {
          label: 'Observers & DOM',
          icon: '👁️',
          items: [
            {
              id: 'intersection-observer',
              name: 'IntersectionObserverService',
              description: 'Tracks element visibility.',
            },
          ],
        },
        {
          label: 'Media & Audio',
          icon: '🎥',
          items: [
            {
              id: 'camera',
              name: 'CameraService',
              description: 'Accesses camera streams.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const pills = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>(
        'nav[aria-label="On this page"] a',
      ),
    );
    expect(pills.length).toBe(2);
    expect(pills[0].getAttribute('href')).toBe('/?v=21#group-observers-dom');
    expect(pills[1].getAttribute('href')).toBe('/?v=21#group-media-audio');
  });

  it('passes an external npmjs.com URL to DocsPageHeaderComponent for the npm badge', () => {
    const config: OverviewConfig = {
      packageName: 'browser-web-apis',
      npmPackage: '@angular-helpers/browser-web-apis',
      lead: 'Browser Web APIs.',
      providerExample: 'provideBrowserWebApis();',
      serviceGroups: [],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const npmLink = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      'app-docs-page-header a.badge',
    );
    expect(npmLink).toBeTruthy();
    expect(npmLink?.getAttribute('href')).toBe(
      'https://www.npmjs.com/package/@angular-helpers/browser-web-apis',
    );
    expect(npmLink?.getAttribute('target')).toBe('_blank');
    expect(npmLink?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('renders heading permalink anchors on group headings and collapsible mobile TOC', () => {
    const config: OverviewConfig = {
      packageName: 'browser-web-apis',
      npmPackage: '@angular-helpers/browser-web-apis',
      lead: 'Browser Web APIs.',
      providerExample: 'provideBrowserWebApis();',
      serviceGroups: [
        { label: 'Observers & DOM', icon: '👁️', items: [] },
        { label: 'Media & Audio', icon: '🎥', items: [] },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const permalinks = el.querySelectorAll('section h2 a[data-testid="heading-permalink"]');
    expect(permalinks.length).toBe(2);
    expect(permalinks[0].getAttribute('aria-label')).toBe('Copy link to Observers & DOM');

    const mobileToc = el.querySelector('details[data-purpose="mobile-toc"]');
    expect(mobileToc).not.toBeNull();
    expect(mobileToc?.querySelector('summary')?.textContent).toContain('On this page (2)');
  });

  it('renders npmPackage title, LinkedIn share button with docs-share UTM, and spotlight SEO metadata', async () => {
    const { Meta, Title } = await import('@angular/platform-browser');
    const router = TestBed.inject(Router);
    const title = TestBed.inject(Title);
    const meta = TestBed.inject(Meta);

    await router.navigateByUrl('/docs/schematics?v=21#group-core');

    const config: OverviewConfig = {
      packageName: 'schematics',
      npmPackage: '@angular-helpers/schematics',
      lead: 'Angular CLI schematics.',
      providerExample: 'ng add @angular-helpers/schematics',
      serviceGroups: [],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const h1 = host.querySelector('h1');
    expect(h1?.textContent?.trim()).toBe('@angular-helpers/schematics');

    const linkedInLink = host.querySelector<HTMLAnchorElement>('[data-testid="share-linkedin"]');
    expect(linkedInLink).not.toBeNull();
    const href = linkedInLink?.getAttribute('href') ?? '';
    const sharedTarget = new URL(decodeURIComponent(new URL(href).searchParams.get('url') ?? ''));
    expect(sharedTarget.pathname).toBe('/angular-helpers/docs/schematics');
    expect(sharedTarget.searchParams.get('v')).toBe('21');
    expect(sharedTarget.searchParams.get('utm_source')).toBe('linkedin');
    expect(sharedTarget.searchParams.get('utm_medium')).toBe('social');
    expect(sharedTarget.searchParams.get('utm_campaign')).toBe('docs-share');
    expect(sharedTarget.hash).toBe('#group-core');

    expect(title.getTitle()).toBe('@angular-helpers/schematics — Angular Helpers');
    expect(meta.getTag('property="og:title"')?.content).toBe(
      '@angular-helpers/schematics — Angular Helpers',
    );
    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/schematics.png',
    );
    expect(meta.getTag('property="og:image:width"')?.content).toBe('2400');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('1350');
    expect(meta.getTag('name="twitter:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/assets/social/spotlights/schematics.png',
    );
  });

  it('defaults provider code block to TypeScript and main.ts and supports custom language/filename', () => {
    const defaultConfig: OverviewConfig = {
      packageName: 'core',
      npmPackage: '@angular-helpers/core',
      lead: 'Core utilities.',
      providerExample: 'const x = 1;',
      serviceGroups: [],
    };

    fixture.componentRef.setInput('config', defaultConfig);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.lang-badge')?.textContent?.trim()).toBe('TypeScript');
    expect(el.querySelector('.filename-badge')?.textContent?.trim()).toBe('main.ts');

    const schematicsConfig: OverviewConfig = {
      packageName: 'schematics',
      npmPackage: '@angular-helpers/schematics',
      lead: 'Angular CLI schematics.',
      providerExample: 'ng add @angular-helpers/schematics',
      providerLanguage: 'bash',
      providerFilename: 'terminal',
      serviceGroups: [],
    };

    fixture.componentRef.setInput('config', schematicsConfig);
    fixture.detectChanges();

    expect(el.querySelector('.lang-badge')?.textContent?.trim()).toBe('Bash');
    expect(el.querySelector('.filename-badge')?.textContent?.trim()).toBe('terminal');
    expect(el.querySelector('code.hljs')?.classList.contains('language-bash')).toBe(true);
  });

  it('renders Requires Angular v22 recovery panel when viewing empty v21 overview groups', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/?v=21');

    const versionService = TestBed.inject(DocsVersionService);
    const setVersionSpy = vi.spyOn(versionService, 'setVersion');

    const config: OverviewConfig = {
      packageName: 'yjs',
      npmPackage: '@angular-helpers/yjs',
      lead: 'Bidirectional Angular Signal bindings for Yjs CRDT real-time collaborative state.',
      providerExample: 'const yjs = inject(YjsDocService);',
      compatibilityChips: ['Angular 20–22', 'Zoneless Ready'],
      serviceGroups: [{ label: 'Signals & State', icon: '🔄', items: [] }],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const panel = el.querySelector('[data-testid="version-unavailable-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('Requires Angular v22');
    expect(panel?.textContent).toContain('@angular-helpers/yjs is not available in Angular v21');

    // Setup blocks, compatibility chips, and empty TOC entries must not render when unavailable
    expect(el.querySelector('[data-testid="overview-compatibility-strip"]')).toBeNull();
    expect(el.querySelector('app-package-manager-switcher')).toBeNull();
    expect(el.querySelector('app-code-block')).toBeNull();
    expect(el.querySelector('app-docs-toc')).toBeNull();
    expect(el.querySelector('nav[aria-label="On this page"]')).toBeNull();
    expect(el.querySelector('details[data-purpose="mobile-toc"]')).toBeNull();

    const docsLink = panel?.querySelector(
      '[data-testid="version-unavailable-docs-link"]',
    ) as HTMLAnchorElement | null;
    expect(docsLink).not.toBeNull();
    expect(docsLink?.textContent?.trim()).toBe('Browse Angular v21 Docs');
    expect(docsLink?.getAttribute('href')).toBe('/docs?v=21');

    const switchBtn = panel?.querySelector(
      '[data-testid="switch-version-btn"]',
    ) as HTMLButtonElement | null;
    expect(switchBtn).not.toBeNull();
    expect(switchBtn?.textContent?.trim()).toBe('Switch to Angular v22');

    switchBtn?.click();
    expect(setVersionSpy).toHaveBeenCalledWith(AngularVersion.v22);

    // Switching back to v22 restores install switcher, code block, and compatibility chips
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="version-unavailable-panel"]')).toBeNull();
    expect(el.querySelector('[data-testid="overview-compatibility-strip"]')).not.toBeNull();
    expect(el.querySelector('app-package-manager-switcher')).not.toBeNull();
    expect(el.querySelector('app-code-block')).not.toBeNull();
  });

  it('scopes overview API card links to ?v= only and strips route-local query params', async () => {
    const { Router } = await import('@angular/router');
    const router = TestBed.inject(Router);
    await router.navigateByUrl(
      '/?tab=example&variant=fn&q=http&pkg=core&fn=1&exp=1&sort=name&v=21',
    );

    const config: OverviewConfig = {
      packageName: 'core',
      npmPackage: '@angular-helpers/core',
      lead: 'Core utilities.',
      providerExample: 'const x = 1;',
      serviceGroups: [
        {
          label: 'Utilities',
          icon: '⚡',
          items: [
            {
              id: 'inject-platform',
              name: 'injectPlatform',
              description: 'Platform helper.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('a.demo-card') as HTMLAnchorElement | null;
    expect(card?.getAttribute('href')).toBe('/inject-platform?v=21');

    // Without ?v=, card link has no query string even when route-local params are present
    await router.navigateByUrl('/?tab=example&variant=fn&q=http');
    fixture.detectChanges();
    expect(card?.getAttribute('href')).toBe('/inject-platform');
  });

  it('renders compatibility chips, entry-point filter pills, and filters groups by entry point', () => {
    const config: OverviewConfig = {
      packageName: 'ai',
      npmPackage: '@angular-helpers/ai',
      lead: 'Chrome Prompt API and WebMCP tool bridging for Angular.',
      providerExample: 'provideAngularHelpersAI()',
      compatibilityChips: ['Angular 20–22', 'Zoneless Ready', 'WebMCP (v22+)'],
      entryPointFilters: [
        { id: 'all', label: 'All', count: 2 },
        { id: 'prompt-api', label: 'Prompt API', count: 1 },
        { id: 'webmcp', label: 'WebMCP (v22+)', count: 1 },
      ],
      serviceGroups: [
        {
          label: 'Prompt API & Providers',
          icon: '✨',
          filterId: 'prompt-api',
          items: [
            {
              id: 'inject-language-model',
              name: 'injectLanguageModel',
              description: 'Signal-driven Prompt API wrapper.',
            },
          ],
        },
        {
          label: 'WebMCP Tool Bridging',
          icon: '🔌',
          filterId: 'webmcp',
          badge: 'Angular v22',
          items: [
            {
              id: 'expose-signal-as-tool',
              name: 'exposeSignalAsTool',
              description: 'Expose Angular signals as WebMCP tools.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const compatStrip = el.querySelector('[data-testid="overview-compatibility-strip"]');
    expect(compatStrip).not.toBeNull();
    expect(compatStrip?.textContent).toContain('Angular 20–22');
    expect(compatStrip?.textContent).toContain('Zoneless Ready');
    expect(compatStrip?.textContent).toContain('WebMCP (v22+)');

    const filterGroup = el.querySelector('[data-testid="entry-point-filter-bar"]');
    expect(filterGroup).not.toBeNull();
    const pills = Array.from(filterGroup!.querySelectorAll<HTMLButtonElement>('button'));
    expect(pills.map((p) => p.querySelector('span')?.textContent?.trim())).toEqual([
      'All',
      'Prompt API',
      'WebMCP (v22+)',
    ]);
    expect(pills[0].getAttribute('aria-pressed')).toBe('true');

    // Both groups visible initially, with Angular v22 badge on WebMCP group
    expect(el.querySelectorAll('section h2').length).toBe(2);
    expect(el.textContent).toContain('Angular v22');

    // Filter to WebMCP (v22+) only
    pills[2].click();
    fixture.detectChanges();
    expect(pills[2].getAttribute('aria-pressed')).toBe('true');
    expect(pills[0].getAttribute('aria-pressed')).toBe('false');
    const visibleHeadings = Array.from(el.querySelectorAll('section h2')).map((h) =>
      h.textContent?.trim(),
    );
    expect(visibleHeadings.length).toBe(1);
    expect(visibleHeadings[0]).toContain('WebMCP Tool Bridging');

    // Filter to Prompt API only
    pills[1].click();
    fixture.detectChanges();
    const promptHeadings = Array.from(el.querySelectorAll('section h2')).map((h) =>
      h.textContent?.trim(),
    );
    expect(promptHeadings.length).toBe(1);
    expect(promptHeadings[0]).toContain('Prompt API & Providers');

    // Reset to All
    pills[0].click();
    fixture.detectChanges();
    expect(el.querySelectorAll('section h2').length).toBe(2);
  });

  it('renders @next install command and prerelease badge when overview targets next channel', () => {
    const config: OverviewConfig = {
      packageName: 'ai',
      npmPackage: '@angular-helpers/ai',
      releaseChannel: 'next',
      lead: 'Browser-native AI utilities.',
      providerExample: 'provideAi();',
      serviceGroups: [],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/ai@next',
    );
    expect(el.querySelector('[data-testid="install-channel-badge"]')?.textContent?.trim()).toBe(
      'Prerelease (@next)',
    );
  });

  it('inserts semantic <wbr> break points at camelCase and PascalCase boundaries while preserving exact symbol text', () => {
    const config: OverviewConfig = {
      packageName: 'browser-web-apis',
      npmPackage: '@angular-helpers/browser-web-apis',
      lead: 'Browser Web APIs.',
      providerExample: 'provideBrowserWebApis();',
      serviceGroups: [
        {
          label: 'APIs',
          icon: '🌐',
          items: [
            {
              id: 'network-information',
              name: 'injectNetworkInformationResource',
              description: 'Reactive network state.',
            },
            {
              id: 'webgl-vector-layer',
              name: 'OlWebGLVectorLayerComponent',
              description: 'WebGL vector layer.',
            },
            {
              id: 'generic-helper',
              name: 'createStore<T>',
              description: 'Generic store helper.',
            },
          ],
        },
      ],
    };

    fixture.componentRef.setInput('config', config);
    fixture.detectChanges();

    const cards = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a.demo-card'),
    );
    expect(cards.length).toBe(3);

    for (const card of cards) {
      expect(card.classList.contains('min-w-0')).toBe(true);
      expect(card.classList.contains('overflow-hidden')).toBe(true);

      const heading = card.querySelector('h3');
      expect(heading?.classList.contains('min-w-0')).toBe(true);
      expect(heading?.classList.contains('wrap-anywhere')).toBe(true);
    }

    const headings = cards.map((card) => card.querySelector('h3') as HTMLHeadingElement);

    expect(headings[0].innerHTML).toBe('inject<wbr>Network<wbr>Information<wbr>Resource');
    expect(headings[0].textContent).toBe('injectNetworkInformationResource');

    expect(headings[1].innerHTML).toBe('Ol<wbr>Web<wbr>GL<wbr>Vector<wbr>Layer<wbr>Component');
    expect(headings[1].textContent).toBe('OlWebGLVectorLayerComponent');

    expect(headings[2].innerHTML).toBe('create<wbr>Store&lt;T&gt;');
    expect(headings[2].textContent).toBe('createStore<T>');
  });
});
