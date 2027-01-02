import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GettingStartedComponent } from './getting-started.component';
import { DocsMarkdownService } from '../../services/docs-markdown.service';
import { DocsVersionService, AngularVersion } from '../../services/docs-version.service';
import { GettingStartedSectionService } from '../../services/getting-started-section.service';
import {
  ANGULAR_VERSION_MATRIX,
  PACKAGE_COMPATIBILITY_MATRIX,
} from '../../config/getting-started.data';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

vi.mock('@angular-helpers/browser-web-apis', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@angular-helpers/browser-web-apis')>();
  return {
    ...actual,
    injectClipboard: vi.fn(),
  };
});

import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';

describe('GettingStartedComponent', () => {
  let fixture: ComponentFixture<GettingStartedComponent>;
  let versionService: DocsVersionService;

  beforeEach(async () => {
    vi.mocked(injectClipboard).mockReturnValue({
      text: signal<string | null>(null).asReadonly(),
      error: signal<string | null>(null).asReadonly(),
      busy: signal(false).asReadonly(),
      isSupported: signal(true).asReadonly(),
      writeText: vi.fn().mockResolvedValue(true),
      readText: vi.fn().mockResolvedValue(null),
    });

    await TestBed.configureTestingModule({
      imports: [GettingStartedComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: vi.fn() },
        },
      ],
    }).compileComponents();

    versionService = TestBed.inject(DocsVersionService);
    versionService.setVersion(AngularVersion.v22);

    fixture = TestBed.createComponent(GettingStartedComponent);
    fixture.detectChanges();
  });

  it('renders all four Getting Started sections and on-this-page anchor links', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#installation')).toBeTruthy();
    expect(el.querySelector('#compatibility')).toBeTruthy();
    expect(el.querySelector('#ssr-zoneless')).toBeTruthy();
    expect(el.querySelector('#migration')).toBeTruthy();

    const anchorLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('nav[aria-label="On this page"] a'),
    );
    expect(anchorLinks.length).toBe(4);
    expect(anchorLinks.map((a) => a.getAttribute('href'))).toEqual([
      '/#installation',
      '/#compatibility',
      '/#ssr-zoneless',
      '/#migration',
    ]);
  });

  it('renders the 9-package compatibility table with external npmjs.com links', () => {
    const el = fixture.nativeElement as HTMLElement;
    const rows = Array.from(
      el.querySelectorAll<HTMLTableRowElement>('[data-testid="peer-dependencies-table"] tbody tr'),
    );
    expect(rows.length).toBe(PACKAGE_COMPATIBILITY_MATRIX.length);

    for (let i = 0; i < PACKAGE_COMPATIBILITY_MATRIX.length; i++) {
      const entry = PACKAGE_COMPATIBILITY_MATRIX[i];
      const npmLink = rows[i].querySelector<HTMLAnchorElement>('a[target="_blank"]');
      expect(npmLink?.getAttribute('href')).toBe(
        `https://www.npmjs.com/package/${entry.npmPackage}`,
      );
      expect(npmLink?.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('renders mobile cards for Angular versions and all 9 packages with accessible links', () => {
    const el = fixture.nativeElement as HTMLElement;

    const desktopTableWrappers = Array.from(
      el.querySelectorAll<HTMLElement>('#compatibility > div.hidden.md\\:block'),
    );
    expect(desktopTableWrappers.length).toBe(2);

    const versionList = el.querySelector<HTMLUListElement>(
      '[data-testid="angular-versions-mobile-cards"]',
    );
    expect(versionList?.classList.contains('md:hidden')).toBe(true);
    expect(versionList?.getAttribute('aria-label')).toBe('Angular version support matrix');

    const versionCards = Array.from(versionList?.querySelectorAll('article') ?? []);
    expect(versionCards.length).toBe(ANGULAR_VERSION_MATRIX.length);
    for (let i = 0; i < ANGULAR_VERSION_MATRIX.length; i++) {
      const row = ANGULAR_VERSION_MATRIX[i];
      const text = versionCards[i].textContent ?? '';
      expect(text).toContain(row.angular);
      expect(text).toContain(row.status);
      expect(text).toContain(row.packageSupport);
      expect(text).toContain(row.notes);
    }

    const peerList = el.querySelector<HTMLUListElement>(
      '[data-testid="peer-dependencies-mobile-cards"]',
    );
    expect(peerList?.classList.contains('md:hidden')).toBe(true);
    expect(peerList?.getAttribute('aria-label')).toBe('Package peer dependencies');

    const packageCards = Array.from(peerList?.querySelectorAll('article') ?? []);
    expect(packageCards.length).toBe(PACKAGE_COMPATIBILITY_MATRIX.length);

    for (let i = 0; i < PACKAGE_COMPATIBILITY_MATRIX.length; i++) {
      const entry = PACKAGE_COMPATIBILITY_MATRIX[i];
      const card = packageCards[i];
      const docsLink = card.querySelector<HTMLAnchorElement>('h3 a');
      expect(docsLink?.textContent?.trim()).toBe(entry.npmPackage);
      expect(docsLink?.getAttribute('href')).toBe(entry.docsLink);

      const npmLink = card.querySelector<HTMLAnchorElement>('a[target="_blank"]');
      expect(npmLink?.getAttribute('href')).toBe(
        `https://www.npmjs.com/package/${entry.npmPackage}`,
      );
      expect(npmLink?.getAttribute('rel')).toBe('noopener noreferrer');
      expect(npmLink?.getAttribute('aria-label')).toBe(
        `npm — view ${entry.npmPackage} on npmjs.com (opens in a new tab)`,
      );

      expect(card.textContent).toContain(entry.angularRange);
      if (entry.externalPeers.length === 0) {
        expect(card.textContent).toContain('None');
      } else {
        for (const peer of entry.externalPeers) {
          expect(card.textContent).toContain(`${peer.name} ${peer.range}`);
        }
      }
    }
  });

  it('reuses PackageManagerSwitcherComponent and CodeBlockComponent', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-package-manager-switcher')).toBeTruthy();
    const codeBlocks = el.querySelectorAll('app-code-block');
    expect(codeBlocks.length).toBe(3);
  });

  it('renders responsive lg:hidden single-row anchor nav and inline Recommended badge row', () => {
    const el = fixture.nativeElement as HTMLElement;

    const anchorNav = el.querySelector<HTMLElement>('[data-testid="getting-started-anchor-nav"]');
    expect(anchorNav).toBeTruthy();
    expect(anchorNav?.classList.contains('lg:hidden')).toBe(true);
    expect(anchorNav?.classList.contains('flex-nowrap')).toBe(true);
    expect(anchorNav?.classList.contains('overflow-x-auto')).toBe(true);
    expect(anchorNav?.classList.contains('flex-wrap')).toBe(false);

    const anchorLinks = Array.from(anchorNav?.querySelectorAll<HTMLAnchorElement>('a') ?? []);
    expect(anchorLinks.length).toBe(4);
    for (const link of anchorLinks) {
      expect(link.classList.contains('shrink-0')).toBe(true);
      expect(link.classList.contains('whitespace-nowrap')).toBe(true);
    }

    const heading = el.querySelector<HTMLElement>('#installation-heading');
    const headingRow = heading?.parentElement;
    expect(headingRow?.classList.contains('flex')).toBe(true);
    expect(headingRow?.classList.contains('items-center')).toBe(true);
    expect(headingRow?.classList.contains('justify-between')).toBe(true);
    expect(headingRow?.classList.contains('flex-wrap')).toBe(false);

    const badge = headingRow?.querySelector<HTMLElement>('span');
    expect(badge?.textContent?.trim()).toBe('Recommended');
    expect(badge?.classList.contains('shrink-0')).toBe(true);

    const subtitle = headingRow?.nextElementSibling;
    expect(subtitle?.tagName).toBe('P');
    expect(subtitle?.textContent).toContain('Use Angular CLI schematics');
  });

  it('updates version-specific contextual notes when switching between Angular v21 and v22', () => {
    const el = fixture.nativeElement as HTMLElement;
    const noteEl = () => el.querySelector<HTMLElement>('[data-testid="version-context-note"]');
    const summaryEl = () =>
      el.querySelector<HTMLElement>('[data-testid="version-context-summary"]');
    const badge = () =>
      el.querySelector('[data-testid="getting-started-version-badge"]')?.textContent?.trim();

    expect(badge()).toBe('Angular v22');
    expect(noteEl()).toBeNull();
    expect(summaryEl()?.textContent).toContain(`${PACKAGE_COMPATIBILITY_MATRIX.length} packages`);
    expect(summaryEl()?.textContent).toContain('new v22 APIs enabled');

    versionService.setVersion(AngularVersion.v21);
    fixture.detectChanges();

    expect(badge()).toBe('Angular v21');
    expect(summaryEl()).toBeNull();
    expect(noteEl()).toBeTruthy();
    expect(noteEl()?.classList.contains('bg-warning/10')).toBe(true);
    expect(noteEl()?.textContent).toContain('Viewing Angular v21 LTS docs:');
    expect(noteEl()?.textContent).toContain(
      `All ${PACKAGE_COMPATIBILITY_MATRIX.length} packages include Angular v21 API docs.`,
    );

    const v22ApisGrid = el.querySelector<HTMLElement>('[data-testid="v22-apis-grid"]');
    expect(v22ApisGrid?.textContent).toContain('injectYjsBroadcastChannel');
    expect(v22ApisGrid?.textContent).not.toContain('YjsDocService');
    const v22GroupLabels = Array.from(
      v22ApisGrid?.querySelectorAll<HTMLElement>('span.font-bold.text-base-content') ?? [],
    ).map((node) => node.textContent?.trim());
    expect(v22GroupLabels).toContain('Worker HTTP');
    expect(v22GroupLabels).not.toContain('Testing');

    const migrationLink = noteEl()?.querySelector<HTMLAnchorElement>('a');
    expect(migrationLink?.getAttribute('href')).toContain('#migration');
    expect(migrationLink?.textContent?.trim()).toBe('v21 → v22 Migration');
  });

  it('registers Getting Started Markdown with DocsMarkdownService and clears on destroy', () => {
    const markdownService = TestBed.inject(DocsMarkdownService);
    const md = markdownService.toMarkdown('https://example.com/docs/getting-started');

    expect(md).toContain('# Getting Started');
    expect(md).toContain('## Compatibility & Peer Dependencies');
    expect(md).toContain('https://www.npmjs.com/package/@angular-helpers/openlayers');
    expect(md).toContain('## SSR & Zoneless Setup');
    expect(md).toContain('## Angular v21 to v22 Migration');

    fixture.destroy();
    expect(markdownService.toMarkdown()).toBeNull();
  });

  it('hosts ScrollableRegionDirective on both inner table scroll containers and enables keyboard focus on overflow', () => {
    const callbacks: ResizeObserverCallback[] = [];
    const originalResizeObserver = globalThis.ResizeObserver;

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb);
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    const localFixture = TestBed.createComponent(GettingStartedComponent);

    try {
      const compatibilitySection = localFixture.debugElement.query(By.css('#compatibility'));
      const directiveDebugEls = compatibilitySection.queryAll(
        By.directive(ScrollableRegionDirective),
      );
      expect(directiveDebugEls.length).toBe(2);

      const scrollContainers = directiveDebugEls.map((de) => de.nativeElement as HTMLElement);
      for (const container of scrollContainers) {
        expect(container.classList.contains('overflow-x-auto')).toBe(true);
        expect(container.parentElement?.classList.contains('overflow-hidden')).toBe(true);
        expect(container.parentElement?.getAttribute('tabindex')).toBeNull();
      }

      let scrollWidth = 400;
      for (const container of scrollContainers) {
        Object.defineProperty(container, 'clientWidth', { configurable: true, value: 400 });
        Object.defineProperty(container, 'scrollWidth', {
          configurable: true,
          get: () => scrollWidth,
        });
      }

      localFixture.detectChanges();

      for (const container of scrollContainers) {
        expect(container.getAttribute('tabindex')).toBeNull();
        expect(container.getAttribute('role')).toBeNull();
        expect(container.getAttribute('aria-label')).toBeNull();
      }

      scrollWidth = 720;
      for (const cb of callbacks) {
        cb([], {} as ResizeObserver);
      }
      localFixture.detectChanges();

      expect(scrollContainers[0].getAttribute('tabindex')).toBe('0');
      expect(scrollContainers[0].getAttribute('role')).toBe('region');
      expect(scrollContainers[0].getAttribute('aria-label')).toBe('Angular version support matrix');

      expect(scrollContainers[1].getAttribute('tabindex')).toBe('0');
      expect(scrollContainers[1].getAttribute('role')).toBe('region');
      expect(scrollContainers[1].getAttribute('aria-label')).toBe(
        'Package peer dependencies table',
      );

      for (const container of scrollContainers) {
        expect(container.parentElement?.getAttribute('tabindex')).toBeNull();
        expect(container.parentElement?.getAttribute('role')).toBeNull();
      }
    } finally {
      localFixture.destroy();
      vi.stubGlobal('ResizeObserver', originalResizeObserver);
    }
  });

  it('updates active pill styling, aria-current="location", and GettingStartedSectionService on pill click', () => {
    const sectionService = TestBed.inject(GettingStartedSectionService);
    const el = fixture.nativeElement as HTMLElement;
    const pills = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('nav[aria-label="On this page"] a'),
    );

    expect(pills[0].getAttribute('aria-current')).toBe('location');
    expect(pills[0].className).toContain('bg-primary/15');
    expect(pills[1].getAttribute('aria-current')).toBeNull();
    expect(sectionService.activeSection()).toBe('installation');

    pills[1].click();
    fixture.detectChanges();

    expect(sectionService.activeSection()).toBe('compatibility');
    expect(pills[0].getAttribute('aria-current')).toBeNull();
    expect(pills[0].className).not.toContain('bg-primary/15');
    expect(pills[1].getAttribute('aria-current')).toBe('location');
    expect(pills[1].className).toContain('bg-primary/15');
    expect(sectionService.activeSection()).toBe('compatibility');

    pills[2].click();
    fixture.detectChanges();
    expect(pills[2].getAttribute('aria-current')).toBe('location');
    expect(sectionService.activeSection()).toBe('ssr-zoneless');

    pills[3].click();
    fixture.detectChanges();
    expect(pills[3].getAttribute('aria-current')).toBe('location');
    expect(sectionService.activeSection()).toBe('migration');

    fixture.destroy();
    expect(sectionService.activeSection()).toBeNull();
  });

  it('updates active pill and GettingStartedSectionService from IntersectionObserver scrollspy and disconnects on destroy', async () => {
    const { GettingStartedSectionService } =
      await import('../../services/getting-started-section.service');
    const originalIO = globalThis.IntersectionObserver;
    let observerCallback: IntersectionObserverCallback | null = null;
    const observeMock = vi.fn();
    const disconnectMock = vi.fn();

    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = observeMock;
      unobserve = vi.fn();
      disconnect = disconnectMock;
      takeRecords = vi.fn().mockReturnValue([]);
      root = null;
      rootMargin = '';
      thresholds = [];
    }

    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;

    try {
      const localFixture = TestBed.createComponent(GettingStartedComponent);
      localFixture.detectChanges();

      const sectionService = TestBed.inject(GettingStartedSectionService);
      const el = localFixture.nativeElement as HTMLElement;
      const pills = Array.from(
        el.querySelectorAll<HTMLAnchorElement>('nav[aria-label="On this page"] a'),
      );

      expect(observeMock).toHaveBeenCalledTimes(4);
      expect(observerCallback).toBeTruthy();

      const compatibilityEl = el.querySelector('#compatibility') as HTMLElement;
      const migrationEl = el.querySelector('#migration') as HTMLElement;

      observerCallback!(
        [
          {
            target: compatibilityEl,
            isIntersecting: true,
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
      localFixture.detectChanges();

      expect(pills[1].getAttribute('aria-current')).toBe('location');
      expect(pills[1].className).toContain('bg-primary/15');
      expect(pills[0].getAttribute('aria-current')).toBeNull();
      expect(sectionService.activeSection()).toBe('compatibility');

      observerCallback!(
        [
          {
            target: compatibilityEl,
            isIntersecting: false,
          } as unknown as IntersectionObserverEntry,
          {
            target: migrationEl,
            isIntersecting: true,
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
      localFixture.detectChanges();

      expect(pills[3].getAttribute('aria-current')).toBe('location');
      expect(sectionService.activeSection()).toBe('migration');

      localFixture.destroy();
      expect(disconnectMock).toHaveBeenCalledOnce();
    } finally {
      globalThis.IntersectionObserver = originalIO;
    }
  });

  it('registers @angular-helpers/ai@next in DocsMarkdownService when @angular-helpers/ai is selected', () => {
    const el = fixture.nativeElement as HTMLElement;
    const select = el.querySelector<HTMLSelectElement>('app-package-manager-switcher select');
    expect(select).toBeTruthy();

    select!.value = '@angular-helpers/ai';
    select!.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const markdownService = TestBed.inject(DocsMarkdownService);
    const md = markdownService.toMarkdown('https://example.com/docs/getting-started');
    expect(md).toContain('pnpm add @angular-helpers/ai@next');
  });
});
