import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GettingStartedComponent } from './getting-started.component';
import { DocsMarkdownService } from '../../services/docs-markdown.service';
import { DocsVersionService, AngularVersion } from '../../services/docs-version.service';
import {
  ANGULAR_VERSION_MATRIX,
  PACKAGE_COMPATIBILITY_MATRIX,
} from '../../config/getting-started.data';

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
});
