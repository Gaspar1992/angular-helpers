import { RESPONSE_INIT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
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

  it('renders a dedicated network error state with a Retry button that reloads the current route', async () => {
    const { Router } = await import('@angular/router');
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/blog/worker-http-performance-boost');
    const navigateByUrlSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      status: 'error',
      slug: 'worker-http-performance-boost',
      error: new Error('Offline'),
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const errorView = el.querySelector('[data-testid="blog-post-error"]');
    expect(errorView).not.toBeNull();
    expect(errorView?.getAttribute('role')).toBe('alert');
    expect(errorView?.textContent).toContain("Couldn't load this article");
    expect(el.querySelector('[data-testid="blog-post-not-found"]')).toBeNull();

    const retryBtn = el.querySelector<HTMLButtonElement>('[data-testid="blog-post-retry-btn"]');
    expect(retryBtn?.textContent?.trim()).toBe('Retry');
    retryBtn?.click();

    expect(navigateByUrlSpy).toHaveBeenCalledWith('/blog/worker-http-performance-boost', {
      onSameUrlNavigation: 'reload',
    });
  });

  it('renders Article not found state when resolution is not-found', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      status: 'not-found',
      slug: 'unknown-slug',
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const notFoundView = el.querySelector('[data-testid="blog-post-not-found"]');
    expect(notFoundView).not.toBeNull();
    expect(notFoundView?.textContent).toContain('Article not found');
    expect(el.querySelector('[data-testid="blog-post-error"]')).toBeNull();
  });

  it('defaults to not-found when post input and route data are null and skips copyPostLink with empty URL', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', null);
    fixture.detectChanges();

    expect(fixture.componentInstance.resolution().status).toBe('not-found');
    expect(fixture.componentInstance.canonicalUrl()).toBe('');
    expect(fixture.componentInstance.linkedInShareUrl()).toBe('');

    fixture.componentInstance.copyPostLink();
    expect(writeTextMock).not.toHaveBeenCalled();
  });

  it('sets HTTP 404 on RESPONSE_INIT when blog post resolution is not-found', () => {
    const responseInit: ResponseInit = { status: 200 };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [BlogPostComponent],
      providers: [
        provideRouter([]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
        { provide: RESPONSE_INIT, useValue: responseInit },
      ],
    });

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', { status: 'not-found', slug: 'missing' });
    fixture.detectChanges();

    expect(responseInit.status).toBe(404);
  });

  it('clears pending copy reset timer on repeated copyPostLink clicks and component destroy', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    fixture.componentInstance.copyPostLink();
    await Promise.resolve();
    expect(fixture.componentInstance.copiedLink()).toBe(true);

    // Second click clears existing timer before starting a new one
    fixture.componentInstance.copyPostLink();
    await Promise.resolve();
    expect(fixture.componentInstance.copiedLink()).toBe(true);

    // Destroy while timer is active clears it without throwing
    fixture.destroy();
  });
});
