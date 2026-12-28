import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GettingStartedComponent } from './getting-started.component';
import { DocsMarkdownService } from '../../services/docs-markdown.service';
import { DocsVersionService, AngularVersion } from '../../services/docs-version.service';
import { GettingStartedSectionService } from '../../services/getting-started-section.service';
import { PACKAGE_COMPATIBILITY_MATRIX } from '../../config/getting-started.data';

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

  it('reuses PackageManagerSwitcherComponent and CodeBlockComponent', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-package-manager-switcher')).toBeTruthy();
    const codeBlocks = el.querySelectorAll('app-code-block');
    expect(codeBlocks.length).toBe(3);
  });

  it('updates version-specific contextual notes when switching between Angular v21 and v22', () => {
    const el = fixture.nativeElement as HTMLElement;
    const note = () => el.querySelector('[data-testid="version-context-note"]')?.textContent ?? '';
    const badge = () =>
      el.querySelector('[data-testid="getting-started-version-badge"]')?.textContent?.trim();

    expect(badge()).toBe('Angular v22');
    expect(note()).toContain('Viewing Angular v22 docs:');

    versionService.setVersion(AngularVersion.v21);
    fixture.detectChanges();

    expect(badge()).toBe('Angular v21');
    expect(note()).toContain('Viewing Angular v21 LTS docs:');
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
    expect(markdownService.currentPage()).toBeNull();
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
});
