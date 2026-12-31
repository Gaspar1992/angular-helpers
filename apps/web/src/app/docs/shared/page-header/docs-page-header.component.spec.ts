import fs from 'node:fs';
import path from 'node:path';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { DocsPageHeaderComponent } from './docs-page-header.component';
import { DocsHistoryService } from '../../services/docs-history.service';
import { AngularVersion } from '../../models/angular-version.model';

describe('DocsPageHeaderComponent', () => {
  let fixture: ComponentFixture<DocsPageHeaderComponent>;
  let mockHistoryService: any;
  let mockRouter: any;

  beforeEach(() => {
    mockRouter = {
      url: '/docs/core/worker-pool',
    };

    mockHistoryService = {
      isBookmarked: vi.fn().mockReturnValue(false),
      toggleBookmark: vi.fn(),
    };

    TestBed.configureTestingModule({
      imports: [DocsPageHeaderComponent],
      providers: [
        { provide: Router, useValue: mockRouter },
        { provide: DocsHistoryService, useValue: mockHistoryService },
      ],
    });

    fixture = TestBed.createComponent(DocsPageHeaderComponent);
    fixture.componentRef.setInput('title', 'Worker Pool');
    fixture.componentRef.setInput('lead', 'Manage worker threads reactively.');
  });

  it('should render unfilled star button when page is not bookmarked', () => {
    mockHistoryService.isBookmarked.mockReturnValue(false);
    fixture.detectChanges();

    const starSvg = fixture.nativeElement.querySelector('.star-icon');
    expect(starSvg).toBeTruthy();
    expect(starSvg.classList.contains('filled')).toBe(false);
  });

  it('should render filled star button when page is bookmarked', () => {
    mockHistoryService.isBookmarked.mockReturnValue(true);
    fixture.detectChanges();

    const starSvg = fixture.nativeElement.querySelector('.star-icon');
    expect(starSvg).toBeTruthy();
    expect(starSvg.classList.contains('filled')).toBe(true);
  });

  it('should call toggleBookmark on click', () => {
    fixture.detectChanges();

    const button = fixture.nativeElement.querySelector('.bookmark-btn');
    button.click();

    expect(mockHistoryService.toggleBookmark).toHaveBeenCalledWith('/docs/core/worker-pool');
  });

  it('should define --spacing-5 in global theme styles and size .star-icon with it inside 36px .bookmark-btn', () => {
    const stylesCssPath = path.resolve(import.meta.dirname, '../../../../styles.css');
    const componentPath = path.resolve(import.meta.dirname, './docs-page-header.component.ts');

    const stylesCss = fs.readFileSync(stylesCssPath, 'utf8');
    const componentSource = fs.readFileSync(componentPath, 'utf8');

    expect(stylesCss).toMatch(/@theme\s*\{[\s\S]*?--spacing-5:\s*1\.25rem;/);
    expect(componentSource).toMatch(
      /\.bookmark-btn\s*\{[\s\S]*?width:\s*36px;[\s\S]*?height:\s*36px;/,
    );
    expect(componentSource).toMatch(
      /\.star-icon\s*\{[\s\S]*?width:\s*var\(--spacing-5\);[\s\S]*?height:\s*var\(--spacing-5\);/,
    );
  });

  it('should render badge as a static span when badgeHref is not provided', () => {
    fixture.componentRef.setInput('badge', 'npm');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('span.badge')?.textContent?.trim()).toBe('npm');
    expect(el.querySelector('a.badge')).toBeNull();
  });

  it('should render badge as an external link when badgeHref is provided', () => {
    fixture.componentRef.setInput('badge', 'npm');
    fixture.componentRef.setInput(
      'badgeHref',
      'https://www.npmjs.com/package/@angular-helpers/core',
    );
    fixture.componentRef.setInput(
      'badgeAriaLabel',
      'npm — view @angular-helpers/core on npmjs.com (opens in a new tab)',
    );
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a.badge') as HTMLAnchorElement | null;
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href')).toBe('https://www.npmjs.com/package/@angular-helpers/core');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('aria-label')).toBe(
      'npm — view @angular-helpers/core on npmjs.com (opens in a new tab)',
    );
    expect(link?.classList.contains('gap-1')).toBe(false);
  });

  it('renders share actions with utm_campaign=docs-share when showShareActions is enabled', () => {
    fixture.componentRef.setInput('showShareActions', true);
    fixture.componentRef.setInput('shareUrl', '/docs/core/worker-pool');
    fixture.detectChanges();

    const linkedInLink = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      '[data-testid="share-linkedin"]',
    );
    expect(linkedInLink).not.toBeNull();
    const href = linkedInLink?.getAttribute('href') ?? '';
    const sharedTarget = new URL(decodeURIComponent(new URL(href).searchParams.get('url') ?? ''));
    expect(sharedTarget.pathname).toBe('/angular-helpers/docs/core/worker-pool');
    expect(sharedTarget.searchParams.get('utm_source')).toBe('linkedin');
    expect(sharedTarget.searchParams.get('utm_medium')).toBe('social');
    expect(sharedTarget.searchParams.get('utm_campaign')).toBe('docs-share');
  });

  it('should place header-actions in header-meta-bar below the lead paragraph and decoupled from header-top', () => {
    fixture.componentRef.setInput('showShareActions', true);
    fixture.componentRef.setInput('shareUrl', '/docs/core/worker-pool');
    fixture.detectChanges();

    const headerTop = fixture.nativeElement.querySelector('.header-top') as HTMLElement;
    const headerLead = fixture.nativeElement.querySelector('.docs-page-lead') as HTMLElement;
    const headerMetaBar = fixture.nativeElement.querySelector('.header-meta-bar') as HTMLElement;
    const headerActions = fixture.nativeElement.querySelector('.header-actions') as HTMLElement;

    expect(headerTop.contains(headerActions)).toBe(false);
    expect(headerMetaBar.contains(headerActions)).toBe(true);
    expect(headerLead.compareDocumentPosition(headerMetaBar)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(headerActions.classList.contains('sm:ms-auto')).toBe(true);
  });

  it.each([
    ['root', "providedIn: 'root'", true],
    ['component', 'Component Scoped', false],
    ['provided', 'Injection Context', false],
    ['injection-context', 'Injection Context', false],
    ['helper', 'Standalone Helper', false],
    ['Custom Provider', 'Custom Provider', false],
  ])('should render semantic scope badge "%s" as "%s"', (scopeValue, expectedLabel, expectMono) => {
    fixture.componentRef.setInput('scope', scopeValue);
    fixture.detectChanges();

    const badge = fixture.nativeElement.querySelector('.scope-badge') as HTMLElement | null;
    expect(badge).toBeTruthy();
    expect(badge?.textContent?.trim()).toBe(expectedLabel);
    expect(badge?.classList.contains('font-mono')).toBe(expectMono);
  });

  it('should omit scope badge and header-meta when scope is undefined or blank', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.scope-badge')).toBeNull();
    expect(fixture.nativeElement.querySelector('.header-meta')).toBeNull();

    fixture.componentRef.setInput('scope', '   ');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.scope-badge')).toBeNull();
    expect(fixture.nativeElement.querySelector('.header-meta')).toBeNull();
  });

  it('should preserve Requires HTTPS badge without scope', () => {
    fixture.componentRef.setInput('requiresSecureContext', true);
    fixture.detectChanges();

    const headerMeta = fixture.nativeElement.querySelector('.header-meta') as HTMLElement | null;
    expect(headerMeta).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.scope-badge')).toBeNull();
    expect(headerMeta?.textContent).toContain('Requires HTTPS');
  });

  it('should render since, experimental, and ssrSupport metadata badges', () => {
    fixture.componentRef.setInput('scope', 'provided');
    fixture.componentRef.setInput('since', AngularVersion.v22);
    fixture.componentRef.setInput('experimental', true);
    fixture.componentRef.setInput('ssrSupport', 'ssr-noop');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="since-badge"]')?.textContent?.trim()).toBe(
      'Since Angular v22',
    );
    expect(el.querySelector('[data-testid="experimental-badge"]')?.textContent?.trim()).toBe(
      'Experimental',
    );
    const ssrBadge = el.querySelector('[data-testid="ssr-badge"]') as HTMLElement | null;
    expect(ssrBadge?.textContent?.trim()).toBe('SSR No-op');
    expect(ssrBadge?.classList.contains('badge-warning')).toBe(true);
  });

  it.each([
    ['ssr-safe', 'SSR Safe', 'badge-success'],
    ['ssr-noop', 'SSR No-op', 'badge-warning'],
    ['browser-only', 'Browser Only', 'badge-error'],
  ] as const)(
    'should render ssrSupport="%s" as "%s" with class "%s"',
    (ssrSupport, expectedLabel, expectedClass) => {
      fixture.componentRef.setInput('ssrSupport', ssrSupport);
      fixture.detectChanges();

      const ssrBadge = fixture.nativeElement.querySelector(
        '[data-testid="ssr-badge"]',
      ) as HTMLElement | null;
      expect(ssrBadge).toBeTruthy();
      expect(ssrBadge?.textContent?.trim()).toBe(expectedLabel);
      expect(ssrBadge?.classList.contains(expectedClass)).toBe(true);
    },
  );

  it('should omit optional metadata badges and related APIs row when omitted', () => {
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="since-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="experimental-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="deprecated-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="ssr-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="related-apis"]')).toBeNull();
  });

  it('should render an accessible Deprecated badge when deprecated metadata or boolean is provided', () => {
    fixture.componentRef.setInput('deprecated', {
      message: 'Use `provideSecurity(withWebCrypto())` instead.',
      replacement: 'provideSecurity',
      since: 'v22',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badge = el.querySelector('[data-testid="deprecated-badge"]') as HTMLElement | null;
    expect(badge).toBeTruthy();
    expect(badge?.textContent?.trim()).toBe('Deprecated');
    expect(badge?.classList.contains('badge-error')).toBe(true);
    expect(badge?.getAttribute('aria-label')).toBe('Deprecated API');
    expect(badge?.getAttribute('title')).toBe('Use provideSecurity(withWebCrypto()) instead.');

    fixture.componentRef.setInput('deprecated', true);
    fixture.detectChanges();
    expect(badge?.getAttribute('title')).toBe('This API is deprecated');
  });

  it('should render related API pill links with versionQueryParams when relatedLinks are provided', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [DocsPageHeaderComponent],
      providers: [provideRouter([]), { provide: DocsHistoryService, useValue: mockHistoryService }],
    });

    const routedFixture = TestBed.createComponent(DocsPageHeaderComponent);
    routedFixture.componentRef.setInput('title', 'WorkerPool / injectWorkerPool');
    routedFixture.componentRef.setInput('lead', 'Manages a pool of Web Workers.');
    routedFixture.componentRef.setInput('relatedLinks', [
      { label: 'isTransferable', route: '/docs/core/is-transferable' },
      { label: 'Web Worker', route: '/docs/browser-web-apis/web-worker' },
    ]);
    routedFixture.componentRef.setInput('versionQueryParams', { v: '22' });
    routedFixture.detectChanges();

    const el = routedFixture.nativeElement as HTMLElement;
    const relatedNav = el.querySelector('[data-testid="related-apis"]');
    expect(relatedNav).toBeTruthy();

    const links = Array.from(relatedNav?.querySelectorAll('a.related-pill') ?? []);
    expect(links.length).toBe(2);
    expect(links[0].textContent).toContain('isTransferable');
    expect(links[0].getAttribute('href')).toBe('/docs/core/is-transferable?v=22');
    expect(links[1].textContent).toContain('Web Worker');
    expect(links[1].getAttribute('href')).toBe('/docs/browser-web-apis/web-worker?v=22');
  });

  it('should omit the View source link when sourceUrl is not provided', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="view-source-link"]')).toBeNull();
  });

  it('should render an accessible View source link in .header-actions when sourceUrl is provided', () => {
    const expectedUrl =
      'https://github.com/Gaspar1992/angular-helpers/blob/main/libs/core/src/workers/worker-pool.ts#L111-L337';
    fixture.componentRef.setInput('sourceUrl', expectedUrl);
    fixture.detectChanges();

    const headerActions = fixture.nativeElement.querySelector('.header-actions') as HTMLElement;
    const link = headerActions.querySelector(
      '[data-testid="view-source-link"]',
    ) as HTMLAnchorElement | null;
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href')).toBe(expectedUrl);
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.getAttribute('aria-label')).toBe(
      'View source for Worker Pool on GitHub (opens in a new tab)',
    );
    expect(link?.textContent).toContain('View source');
  });
});
