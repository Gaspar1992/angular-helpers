import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { BlogPostComponent } from './blog-post.component';
import type { BlogPostData } from '../../services/blog-post.resolver';

const MOCK_POST: BlogPostData = {
  meta: {
    slug: 'worker-http-performance-boost',
    title: 'Boosting Angular Web Worker HTTP Performance',
    publishedAt: '2026-06-30',
    tags: ['angular', 'web-workers'],
    excerpt: 'Zero-copy transferables and smart routing.',
  },
  html: '<p>Article body content.</p>',
  readingTimeMinutes: 5,
  toc: [],
};

describe('BlogPostComponent', () => {
  const originalClipboard = navigator.clipboard;
  let announceMock: ReturnType<typeof vi.fn>;
  let writeTextMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    announceMock = vi.fn();
    writeTextMock = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    TestBed.configureTestingModule({
      imports: [BlogPostComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
    });
  });

  function createPostData(): BlogPostData {
    const sanitizer = TestBed.inject(DomSanitizer);
    return {
      meta: {
        slug: 'test-post',
        title: 'Test Post',
        publishedAt: '2026-01-01',
        tags: ['Angular'],
        excerpt: 'Test excerpt',
      },
      html: sanitizer.bypassSecurityTrustHtml(`
        <div class="code-block-wrapper">
          <div class="code-header">
            <span class="lang-badge">ts</span>
            <button type="button" class="copy-btn">Copy</button>
          </div>
          <pre><code>const x = 42;</code></pre>
        </div>
      `),
      readingTimeMinutes: 2,
    };
  }

  it('announces copy confirmation via LiveAnnouncerService and resets button text', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', createPostData());
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    expect(copyBtn).not.toBeNull();
    expect(copyBtn.textContent).toBe('Copy');

    copyBtn.click();
    await Promise.resolve();

    expect(writeTextMock).toHaveBeenCalledWith('const x = 42;');
    expect(copyBtn.textContent).toBe('Copied!');
    expect(announceMock).toHaveBeenCalledWith('Code copied to clipboard');

    vi.advanceTimersByTime(2000);
    expect(copyBtn.textContent).toBe('Copy');
  });

  it('ignores clicks outside .copy-btn', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', createPostData());
    fixture.detectChanges();

    const heading = fixture.nativeElement.querySelector('h1') as HTMLElement;
    heading.click();
    await Promise.resolve();

    expect(writeTextMock).not.toHaveBeenCalled();
    expect(announceMock).not.toHaveBeenCalled();
  });

  it('renders LinkedIn share link with UTM parameters while keeping canonicalUrl clean', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    const expectedCanonical =
      'https://gaspar1992.github.io/angular-helpers/blog/worker-http-performance-boost';
    const expectedShareTarget = `${expectedCanonical}?utm_source=linkedin&utm_medium=social&utm_campaign=blog-share`;
    const expectedShareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(expectedShareTarget)}`;

    expect(fixture.componentInstance.canonicalUrl()).toBe(expectedCanonical);

    const el = fixture.nativeElement as HTMLElement;
    const shareLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('a[href^="https://www.linkedin.com/sharing/"]'),
    );
    expect(shareLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of shareLinks) {
      expect(link.getAttribute('href')).toBe(expectedShareUrl);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }

    const profileLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>(
        'article a[href="https://www.linkedin.com/in/grodriguez1992"]',
      ),
    );
    expect(profileLinks.length).toBeGreaterThanOrEqual(1);
    for (const link of profileLinks) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
  });

  it('copies the canonical post URL and resets feedback state after 2 seconds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    const copyButton = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button[aria-label="Copy link to this article"]',
    );
    expect(copyButton).not.toBeNull();
    expect(copyButton?.textContent?.trim()).toBe('Copy link');

    copyButton?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeText).toHaveBeenCalledWith(
      'https://gaspar1992.github.io/angular-helpers/blog/worker-http-performance-boost',
    );
    expect(fixture.componentInstance.copiedLink()).toBe(true);
    expect(copyButton?.textContent?.trim()).toBe('Link copied!');

    vi.advanceTimersByTime(2000);
    fixture.detectChanges();

    expect(fixture.componentInstance.copiedLink()).toBe(false);
    expect(copyButton?.textContent?.trim()).toBe('Copy link');
  });

  it('handles missing navigator.clipboard safely (SSR guard)', () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    expect(() => fixture.componentInstance.copyPostLink()).not.toThrow();
    expect(fixture.componentInstance.copiedLink()).toBe(false);
  });

  it('renders contextual Try & Install card with switcher, docs link, and demo link for package posts', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['worker-http', 'performance', 'angular'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const ctaSection = el.querySelector('section[aria-labelledby="try-install-heading"]');
    expect(ctaSection).not.toBeNull();
    expect(ctaSection?.textContent).toContain('Try & Install');
    expect(ctaSection?.textContent).toContain('Worker HTTP');
    expect(ctaSection?.querySelector('app-package-manager-switcher')).not.toBeNull();

    const docsLink = ctaSection?.querySelector<HTMLAnchorElement>('a[href="/docs/worker-http"]');
    const demoLink = ctaSection?.querySelector<HTMLAnchorElement>('a[href="/demo/worker-http"]');
    expect(docsLink?.textContent?.trim()).toBe('Read Docs');
    expect(demoLink?.textContent?.trim()).toBe('Open Live Demo');

    const copyBtn = ctaSection?.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy install command"]',
    );
    expect(copyBtn).not.toBeNull();
    copyBtn?.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(writeTextMock).toHaveBeenCalledWith(
      expect.stringContaining('@angular-helpers/worker-http'),
    );
    expect(announceMock).toHaveBeenCalledWith(expect.stringContaining('install command copied'));
  });

  it('omits Open Live Demo button for packages without a demoLink', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['core', 'signals'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const ctaSection = el.querySelector('section[aria-labelledby="try-install-heading"]');
    expect(ctaSection?.textContent).toContain('Core Foundation');
    expect(ctaSection?.querySelector('a[href="/docs/core"]')).not.toBeNull();
    expect(ctaSection?.textContent).not.toContain('Open Live Demo');
  });

  it('renders fallback Explore Angular Helpers CTA linking to /docs and /demo for general articles', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const ctaSection = el.querySelector('section[aria-labelledby="try-install-heading"]');
    expect(ctaSection?.textContent).toContain('Ready to build with Angular Helpers?');
    expect(ctaSection?.querySelector('app-package-manager-switcher')).toBeNull();
    expect(ctaSection?.querySelector('a[href="/docs"]')).not.toBeNull();
    expect(ctaSection?.querySelector('a[href="/demo"]')).not.toBeNull();
  });

  it('renders TOC links with Angular Router fragment navigation instead of bare # hrefs', async () => {
    const router = TestBed.inject(Router);
    const navigateByUrlSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      toc: [
        { id: 'overview', text: 'Overview', level: 2 },
        {
          id: 'breaking-changes-migration-guide',
          text: 'Breaking Changes & Migration Guide',
          level: 2,
        },
      ],
    });
    fixture.detectChanges();

    const tocLinks = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>(
        'nav[aria-label="Table of contents"] a',
      ),
    );
    expect(tocLinks.length).toBe(2);
    expect(tocLinks[1].textContent?.trim()).toBe('Breaking Changes & Migration Guide');
    expect(tocLinks[1].getAttribute('href')).toContain('#breaking-changes-migration-guide');

    tocLinks[1].click();
    await Promise.resolve();

    expect(navigateByUrlSpy).toHaveBeenCalled();
  });

  it('intercepts .heading-anchor and internal # anchor clicks in article body to navigate with Angular Router', async () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const router = TestBed.inject(Router);
    const route = TestBed.inject(ActivatedRoute);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      html: sanitizer.bypassSecurityTrustHtml(`
        <h2 id="breaking-changes-migration-guide">Breaking Changes &amp; Migration Guide<a class="heading-anchor" href="blog/worker-http-performance-boost#breaking-changes-migration-guide" aria-label="Link to Breaking Changes &amp; Migration Guide">#</a></h2>
        <p><a class="internal-jump" href="#breaking-changes-migration-guide">Jump to breaking changes</a></p>
        <p><a class="external-link" href="https://angular.dev#docs">External</a></p>
      `),
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const headingAnchor = el.querySelector<HTMLAnchorElement>('.heading-anchor')!;
    const anchorClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    headingAnchor.dispatchEvent(anchorClick);
    await Promise.resolve();

    expect(anchorClick.defaultPrevented).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith([], {
      relativeTo: route,
      fragment: 'breaking-changes-migration-guide',
      queryParamsHandling: 'preserve',
    });

    navigateSpy.mockClear();

    const internalJump = el.querySelector<HTMLAnchorElement>('.internal-jump')!;
    const jumpClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    internalJump.dispatchEvent(jumpClick);
    await Promise.resolve();

    expect(jumpClick.defaultPrevented).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith([], {
      relativeTo: route,
      fragment: 'breaking-changes-migration-guide',
      queryParamsHandling: 'preserve',
    });

    navigateSpy.mockClear();

    // Modified clicks (Ctrl/Meta) should not be intercepted
    const ctrlClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
      ctrlKey: true,
    });
    headingAnchor.dispatchEvent(ctrlClick);
    expect(ctrlClick.defaultPrevented).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();

    // External links with fragments should not be intercepted
    const externalLink = el.querySelector<HTMLAnchorElement>('.external-link')!;
    const externalClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    externalLink.dispatchEvent(externalClick);
    expect(externalClick.defaultPrevented).toBe(false);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('handles non-fragment anchors, malformed fragments, same-fragment scroll fallback, and reduced motion', async () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(false);

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      html: sanitizer.bypassSecurityTrustHtml(`
        <h2 id="target-heading">Target Heading<a class="heading-anchor" href="blog/worker-http-performance-boost#target-heading">#</a></h2>
        <p><a class="no-href">No href</a></p>
        <p><a class="no-hash" href="/docs">No hash</a></p>
        <p><a class="empty-hash" href="#">Empty hash</a></p>
        <p><a class="bad-uri" href="#%E0%A4%A">Malformed</a></p>
      `),
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const headingEl = el.querySelector<HTMLElement>('#target-heading')!;
    const scrollIntoViewSpy = vi.fn();
    headingEl.scrollIntoView = scrollIntoViewSpy;

    // Non-fragment / empty-fragment links are ignored
    for (const selector of ['.no-href', '.no-hash', '.empty-hash']) {
      const link = el.querySelector<HTMLAnchorElement>(selector)!;
      const evt = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      link.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(false);
    }
    expect(navigateSpy).not.toHaveBeenCalled();

    // When router.navigate resolves false (same fragment), scrolls target into view (smooth)
    const anchor = el.querySelector<HTMLAnchorElement>('.heading-anchor')!;
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await Promise.resolve();
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    // Reduced motion -> auto
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: true }),
      configurable: true,
    });
    scrollIntoViewSpy.mockClear();
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await Promise.resolve();
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
    Object.defineProperty(window, 'matchMedia', {
      value: originalMatchMedia,
      configurable: true,
    });

    // Malformed URI fragment falls back to raw fragment and safely skips missing target
    const badUri = el.querySelector<HTMLAnchorElement>('.bad-uri')!;
    badUri.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await Promise.resolve();
    expect(navigateSpy).toHaveBeenCalledWith([], {
      relativeTo: TestBed.inject(ActivatedRoute),
      fragment: '%E0%A4%A',
      queryParamsHandling: 'preserve',
    });
  });

  it('returns empty URLs and skips copy when no post is loaded', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', null);
    fixture.detectChanges();

    expect(fixture.componentInstance.canonicalUrl()).toBe('');
    expect(fixture.componentInstance.linkedInShareUrl()).toBe('');
    fixture.componentInstance.copyPostLink();
    expect(writeTextMock).not.toHaveBeenCalled();
  });

  it('replaces an active copy reset timer and clears it on destroy', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    fixture.componentInstance.copyPostLink();
    await Promise.resolve();
    fixture.componentInstance.copyPostLink();
    await Promise.resolve();

    expect(fixture.componentInstance.copiedLink()).toBe(true);
    fixture.destroy();
  });
});
