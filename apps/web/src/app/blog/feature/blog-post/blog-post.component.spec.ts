import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { APP_BASE_HREF } from '@angular/common';
import { RESPONSE_INIT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import {
  PACKAGE_MANAGERS,
  PackageManagerService,
  type PackageManager,
} from '../../../core/services/package-manager.service';
import { SearchService, type SearchResult } from '../../../core/services/search.service';
import { BlogPostComponent } from './blog-post.component';
import type { BlogPostData } from '../../services/blog-post.resolver';
import * as relatedPostsUtils from '../../utils/related-posts';
import * as resolveRelatedPackageUtils from '../../utils/resolve-related-package';

const MOCK_SUGGESTIONS: SearchResult[] = [
  {
    type: 'blog',
    kind: 'blog',
    title: 'Boosting Angular Web Worker HTTP Performance',
    description: 'Zero-copy transferables and smart routing.',
    url: '/blog/worker-http-performance-boost',
    icon: '📝',
  },
];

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
  let searchOpenMock: ReturnType<typeof vi.fn>;
  let searchSuggestionsMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    announceMock = vi.fn();
    writeTextMock = vi.fn().mockResolvedValue(undefined);
    searchOpenMock = vi.fn();
    searchSuggestionsMock = vi.fn().mockResolvedValue(MOCK_SUGGESTIONS);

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
        {
          provide: SearchService,
          useValue: {
            open: searchOpenMock,
            searchSuggestions: searchSuggestionsMock,
          },
        },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    localStorage.clear();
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
    await Promise.resolve();

    expect(writeTextMock).toHaveBeenCalledWith('const x = 42;');
    expect(copyBtn.textContent).toBe('Copied!');
    expect(announceMock).toHaveBeenCalledWith('Code copied to clipboard');

    vi.advanceTimersByTime(2000);
    expect(copyBtn.textContent).toBe('Copy');
  });

  it('guards rapid clicks on .copy-btn so the label restores to Copy instead of locking on Copied!', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', createPostData());
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    expect(copyBtn.textContent).toBe('Copy');

    // First click
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(copyBtn.textContent).toBe('Copied!');
    expect(writeTextMock).toHaveBeenCalledTimes(1);

    // Second click 500ms later (while label is already "Copied!")
    vi.advanceTimersByTime(500);
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(copyBtn.textContent).toBe('Copied!');
    expect(writeTextMock).toHaveBeenCalledTimes(2);
    expect(announceMock).toHaveBeenCalledTimes(2);

    // 1500ms later (2000ms since first click, 1500ms since second): still Copied!
    vi.advanceTimersByTime(1500);
    expect(copyBtn.textContent).toBe('Copied!');

    // 500ms later (2000ms since second click): restores original "Copy" label
    vi.advanceTimersByTime(500);
    expect(copyBtn.textContent).toBe('Copy');

    // Clicking again and destroying before timeout clears active timers cleanly
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(copyBtn.textContent).toBe('Copied!');
    fixture.destroy();
    vi.advanceTimersByTime(2000);
    expect(copyBtn.textContent).toBe('Copied!');
  });

  it('shows Copy failed and announces failure when .copy-btn clipboard write rejects, then resets to Copy', async () => {
    writeTextMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Clipboard denied'));

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', createPostData());
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;

    // First click succeeds
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(copyBtn.textContent).toBe('Copied!');

    // Second click fails while label is "Copied!"
    vi.advanceTimersByTime(500);
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(copyBtn.textContent).toBe('Copy failed');
    expect(copyBtn.classList.contains('copy-failed')).toBe(true);
    expect(announceMock).toHaveBeenCalledWith('Failed to copy code to clipboard');

    vi.advanceTimersByTime(2000);
    expect(copyBtn.textContent).toBe('Copy');
    expect(copyBtn.classList.contains('copy-failed')).toBe(false);
  });

  it('falls back to legacy execCommand on .copy-btn when navigator.clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    const execCommandMock = vi.fn().mockReturnValue(true);
    const originalExecCommand = document.execCommand;
    Object.defineProperty(document, 'execCommand', {
      value: execCommandMock,
      configurable: true,
      writable: true,
    });

    try {
      const fixture = TestBed.createComponent(BlogPostComponent);
      fixture.componentRef.setInput('post', createPostData());
      fixture.detectChanges();

      const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
      copyBtn.click();
      await Promise.resolve();
      await Promise.resolve();

      expect(execCommandMock).toHaveBeenCalledWith('copy');
      expect(copyBtn.textContent).toBe('Copied!');
      expect(announceMock).toHaveBeenCalledWith('Code copied to clipboard');

      vi.advanceTimersByTime(2000);
      expect(copyBtn.textContent).toBe('Copy');
    } finally {
      Object.defineProperty(document, 'execCommand', {
        value: originalExecCommand,
        configurable: true,
        writable: true,
      });
    }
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

  it('renders LinkedIn share link with encoded canonical post URL and maintainer attribution', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    const expectedCanonical =
      'https://gaspar1992.github.io/angular-helpers/blog/worker-http-performance-boost?utm_source=linkedin&utm_medium=social&utm_campaign=blog-share';
    const expectedShareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(expectedCanonical)}`;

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

  it('renders Open Live Demo button for core package linking to /demo/core', () => {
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
    expect(ctaSection?.querySelector('a[href="/demo/core"]')).not.toBeNull();
    expect(ctaSection?.textContent).toContain('Open Live Demo');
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
        'nav[aria-label="On this page"] a',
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

  it('preserves inline code markup, accessible labels, and .heading-anchor navigation in wrapped h2 and h3 headings', async () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const router = TestBed.inject(Router);
    const route = TestBed.inject(ActivatedRoute);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      html: sanitizer.bypassSecurityTrustHtml(`
        <h2 id="breaking-changes-migration-guide">Breaking Changes &amp; <code>@angular-helpers/core</code> Migration Guide<a class="heading-anchor" href="blog/worker-http-performance-boost#breaking-changes-migration-guide" aria-label="Link to Breaking Changes &amp; @angular-helpers/core Migration Guide">#</a></h2>
        <h3 id="1-angular-helperssecurity22120-pure-feature-based-providesecurity">1. <code>@angular-helpers/security@22.12.0</code>: Pure Feature-Based <code>provideSecurity</code><a class="heading-anchor" href="blog/worker-http-performance-boost#1-angular-helperssecurity22120-pure-feature-based-providesecurity" aria-label="Link to 1. @angular-helpers/security@22.12.0: Pure Feature-Based provideSecurity">#</a></h3>
      `),
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const h2 = el.querySelector<HTMLHeadingElement>('.prose-angular h2')!;
    const h3 = el.querySelector<HTMLHeadingElement>('.prose-angular h3')!;

    expect(Array.from(h2.children).map((node) => node.tagName)).toEqual(['CODE', 'A']);
    expect(Array.from(h3.children).map((node) => node.tagName)).toEqual(['CODE', 'CODE', 'A']);

    const h2Anchor = h2.querySelector<HTMLAnchorElement>('.heading-anchor')!;
    const h3Anchor = h3.querySelector<HTMLAnchorElement>('.heading-anchor')!;

    expect(h2Anchor.getAttribute('aria-label')).toBe(
      'Link to Breaking Changes & @angular-helpers/core Migration Guide',
    );
    expect(h3Anchor.getAttribute('aria-label')).toBe(
      'Link to 1. @angular-helpers/security@22.12.0: Pure Feature-Based provideSecurity',
    );

    const h3Click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    h3Anchor.dispatchEvent(h3Click);
    await Promise.resolve();

    expect(h3Click.defaultPrevented).toBe(true);
    expect(navigateSpy).toHaveBeenCalledWith([], {
      relativeTo: route,
      fragment: '1-angular-helperssecurity22120-pure-feature-based-providesecurity',
      queryParamsHandling: 'preserve',
    });
  });

  it('handles non-fragment anchors, malformed fragments, same-fragment scroll fallback, and reduced motion', async () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(false);
    const navigateByUrlSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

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

    // Missing href and empty-fragment links are ignored
    for (const selector of ['.no-href', '.empty-hash']) {
      const link = el.querySelector<HTMLAnchorElement>(selector)!;
      const evt = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      link.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(false);
    }
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(navigateByUrlSpy).not.toHaveBeenCalled();

    // Internal non-fragment links route via Angular Router navigateByUrl
    const docsLink = el.querySelector<HTMLAnchorElement>('.no-hash')!;
    const docsEvt = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    docsLink.dispatchEvent(docsEvt);
    expect(docsEvt.defaultPrevented).toBe(true);
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/docs');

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

  it('intercepts subpath-prefixed internal links via Router.navigateByUrl and preserves modifier clicks and external links', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [BlogPostComponent],
      providers: [
        provideRouter([]),
        { provide: APP_BASE_HREF, useValue: '/angular-helpers/' },
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
        {
          provide: SearchService,
          useValue: {
            open: searchOpenMock,
            searchSuggestions: searchSuggestionsMock,
          },
        },
      ],
    });

    const sanitizer = TestBed.inject(DomSanitizer);
    const router = TestBed.inject(Router);
    const navigateByUrlSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      html: sanitizer.bypassSecurityTrustHtml(`
        <p><a class="subpath-docs" href="/angular-helpers/docs/browser-web-apis">Docs</a></p>
        <p><a class="subpath-blog" href="/angular-helpers/blog/openlayers-phase2">Blog</a></p>
        <p><a class="subpath-root" href="/angular-helpers/">Home</a></p>
        <p><a class="external-https" href="https://angular.dev">Angular</a></p>
        <p><a class="external-mailto" href="mailto:test@example.com">Email</a></p>
        <p><a class="protocol-relative" href="//example.com/path">Protocol Relative</a></p>
        <p><a class="blank-target" href="/angular-helpers/docs" target="_blank">Blank</a></p>
      `),
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // Unmodified left-click strips /angular-helpers base href and routes via SPA router
    const docsLink = el.querySelector<HTMLAnchorElement>('.subpath-docs')!;
    const docsClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    docsLink.dispatchEvent(docsClick);
    expect(docsClick.defaultPrevented).toBe(true);
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/docs/browser-web-apis');

    navigateByUrlSpy.mockClear();

    const blogLink = el.querySelector<HTMLAnchorElement>('.subpath-blog')!;
    const blogClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    blogLink.dispatchEvent(blogClick);
    expect(blogClick.defaultPrevented).toBe(true);
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/blog/openlayers-phase2');

    navigateByUrlSpy.mockClear();

    const rootLink = el.querySelector<HTMLAnchorElement>('.subpath-root')!;
    const rootClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    rootLink.dispatchEvent(rootClick);
    expect(rootClick.defaultPrevented).toBe(true);
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/');

    navigateByUrlSpy.mockClear();

    // Modifier clicks and middle-clicks preserve browser defaults
    const modifierEvents = [
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 }),
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true }),
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true }),
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, shiftKey: true }),
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, altKey: true }),
    ];
    for (const evt of modifierEvents) {
      docsLink.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(false);
    }
    expect(navigateByUrlSpy).not.toHaveBeenCalled();

    // External, mailto, protocol-relative, and target="_blank" links are not intercepted
    for (const selector of [
      '.external-https',
      '.external-mailto',
      '.protocol-relative',
      '.blank-target',
    ]) {
      const link = el.querySelector<HTMLAnchorElement>(selector)!;
      const evt = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      link.dispatchEvent(evt);
      expect(evt.defaultPrevented).toBe(false);
    }
    expect(navigateByUrlSpy).not.toHaveBeenCalled();
  });

  it('renders a dedicated network error state with a Retry button that reloads the current route', async () => {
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
    expect(el.querySelector('[data-testid="not-found-view"]')).toBeNull();

    const retryBtn = el.querySelector<HTMLButtonElement>('[data-testid="blog-post-retry-btn"]');
    expect(retryBtn?.textContent?.trim()).toBe('Retry');
    retryBtn?.click();

    expect(navigateByUrlSpy).toHaveBeenCalledWith('/blog/worker-http-performance-boost', {
      onSameUrlNavigation: 'reload',
    });
  });

  it('renders scoped NotFoundComponent with requested path, Search Docs, and suggestions when resolution is not-found', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      status: 'not-found',
      slug: 'unknown-slug',
    });
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const notFoundView = el.querySelector('[data-testid="not-found-view"]');
    expect(notFoundView).not.toBeNull();
    // Scoped mode avoids duplicate <main> inside BlogPostComponent's <main>
    expect(el.querySelectorAll('main').length).toBe(1);
    expect(el.querySelector('[data-testid="requested-url-pill"]')?.textContent?.trim()).toBe(
      '/blog/unknown-slug',
    );
    expect(el.querySelector('[data-testid="not-found-search-btn"]')?.textContent?.trim()).toBe(
      'Search Docs',
    );
    expect(el.querySelector('[data-testid="suggested-matches-card"]')).not.toBeNull();
    expect(el.querySelectorAll('[data-testid="suggested-match-row"]').length).toBe(1);
    expect(el.querySelector('[data-testid="blog-post-error"]')).toBeNull();

    // Clicking Search Docs triggers SearchService.open()
    el.querySelector<HTMLButtonElement>('[data-testid="not-found-search-btn"]')?.click();
    expect(searchOpenMock).toHaveBeenCalledTimes(1);

    // Updating to a second missing slug updates the requested URL pill and reloads suggestions
    fixture.componentRef.setInput('post', {
      status: 'not-found',
      slug: 'another-missing-slug',
    });
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="requested-url-pill"]')?.textContent?.trim()).toBe(
      '/blog/another-missing-slug',
    );
    expect(searchSuggestionsMock).toHaveBeenCalledWith('another slug', 4);
  });

  it('defaults to not-found when post input and route data are null and skips copyPostLink with empty URL', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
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
        {
          provide: SearchService,
          useValue: {
            open: searchOpenMock,
            searchSuggestions: searchSuggestionsMock,
          },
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

  it('renders interactive tag links routing to ?topic= for topic chips and ?q= for other tags', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['worker-http', 'zero-copy'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tagLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-purpose="article-tags"] a'),
    );
    expect(tagLinks).toHaveLength(2);
    expect(tagLinks[0].getAttribute('href')).toBe('/blog?topic=worker-http');
    expect(tagLinks[1].getAttribute('href')).toBe('/blog?q=zero-copy');
  });

  it('renders synchronized compact package switchers in sidebar, mobile bar, and bottom CTA with persistence and LiveAnnouncer feedback', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['worker-http', 'performance'],
      },
      toc: [
        { id: 'section-1', text: '1. Routing', level: 2 },
        { id: 'section-2', text: '2. Zero-Copy', level: 2 },
      ],
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const sidebarCard = el.querySelector('aside [data-purpose="install-card"]');
    const mobileBar = el.querySelector('[data-purpose="mobile-install-bar"]');
    const bottomCta = el.querySelector('section[aria-labelledby="try-install-heading"]');

    expect(sidebarCard).not.toBeNull();
    expect(mobileBar).not.toBeNull();
    expect(bottomCta).not.toBeNull();

    expect(sidebarCard?.querySelector('app-package-manager-switcher')).not.toBeNull();
    expect(mobileBar?.querySelector('app-package-manager-switcher')).not.toBeNull();
    expect(bottomCta?.querySelector('app-package-manager-switcher')).not.toBeNull();

    // All three surfaces default to pnpm and contain no hardcoded "npm i" or "Copy npm i"
    expect(el.textContent).not.toContain('Copy npm i');
    expect(
      sidebarCard?.querySelector('[data-testid="sidebar-install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/worker-http');
    expect(
      mobileBar?.querySelector('[data-testid="mobile-install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/worker-http');
    expect(bottomCta?.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/worker-http',
    );
    expect(sidebarCard?.querySelector('a[href="/docs/worker-http"]')).not.toBeNull();
    expect(sidebarCard?.querySelector('a[href="/demo/worker-http"]')).not.toBeNull();

    // Switching manager in the desktop sidebar updates all three surfaces and persists ah-preferred-pm
    const sidebarTabs = Array.from(
      sidebarCard?.querySelectorAll<HTMLButtonElement>('button[role="tab"]') ?? [],
    );
    expect(sidebarTabs.map((t) => t.textContent?.trim())).toEqual([
      'ng add',
      'pnpm',
      'npm',
      'yarn',
      'bun',
    ]);
    sidebarTabs[3].click(); // yarn
    fixture.detectChanges();

    expect(localStorage.getItem('ah-preferred-pm')).toBe('yarn');
    expect(
      sidebarCard?.querySelector('[data-testid="sidebar-install-command"]')?.textContent?.trim(),
    ).toBe('yarn add @angular-helpers/worker-http');
    expect(
      mobileBar?.querySelector('[data-testid="mobile-install-command"]')?.textContent?.trim(),
    ).toBe('yarn add @angular-helpers/worker-http');
    expect(bottomCta?.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'yarn add @angular-helpers/worker-http',
    );

    // Clicking copy in the desktop sidebar copies the active command and announces via LiveAnnouncerService
    const copyBtn = sidebarCard?.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy install command"]',
    );
    expect(copyBtn).not.toBeNull();
    copyBtn?.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(writeTextMock).toHaveBeenCalledWith('yarn add @angular-helpers/worker-http');
    expect(announceMock).toHaveBeenCalledWith('yarn install command copied to clipboard');

    // Mobile TOC disclosure is collapsed by default
    const mobileToc = el.querySelector<HTMLDetailsElement>('details[data-purpose="mobile-toc"]');
    expect(mobileToc).not.toBeNull();
    expect(mobileToc?.open).toBe(false);

    // Desktop TOC nav is present in sticky aside
    const desktopToc = el.querySelector('aside nav[aria-label="On this page"]');
    expect(desktopToc).not.toBeNull();
    expect(desktopToc?.querySelectorAll('a').length).toBe(2);
  });

  it('syncs mobile bar, desktop sidebar, clipboard payload, and announcements across all package managers and resets copied state on switch', async () => {
    const pmService = TestBed.inject(PackageManagerService);
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['worker-http', 'performance'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const expectedCommands: Record<PackageManager, string> = {
      'ng add': 'ng add @angular-helpers/worker-http',
      pnpm: 'pnpm add @angular-helpers/worker-http',
      npm: 'npm install @angular-helpers/worker-http',
      yarn: 'yarn add @angular-helpers/worker-http',
      bun: 'bun add @angular-helpers/worker-http',
    };

    for (const pm of PACKAGE_MANAGERS) {
      pmService.setPackageManager(pm);
      fixture.detectChanges();

      const expectedCommand = expectedCommands[pm];
      const mobileBar = el.querySelector('[data-purpose="mobile-install-bar"]');
      const mobileCode = mobileBar?.querySelector('[data-testid="mobile-install-command"]');
      const mobileCopyBtn = mobileBar?.querySelector<HTMLButtonElement>(
        'button[aria-label="Copy install command"]',
      );
      const sidebarCard = el.querySelector('aside [data-purpose="install-card"]');
      const sidebarCode = sidebarCard?.querySelector('[data-testid="sidebar-install-command"]');
      const sidebarActiveTab = sidebarCard?.querySelector<HTMLButtonElement>(
        'button[role="tab"][aria-selected="true"]',
      );

      expect(mobileCode?.textContent?.trim()).toBe(expectedCommand);
      expect(mobileCopyBtn?.textContent?.trim()).toBe('Copy');
      expect(sidebarActiveTab?.textContent?.trim()).toBe(pm);
      expect(sidebarCode?.textContent?.trim()).toBe(expectedCommand);

      writeTextMock.mockClear();
      announceMock.mockClear();

      mobileCopyBtn?.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();

      expect(writeTextMock).toHaveBeenCalledWith(expectedCommand);
      expect(announceMock).toHaveBeenCalledWith(`${pm} install command copied to clipboard`);
      expect(mobileCopyBtn?.textContent?.trim()).toBe('Copied');
    }

    // Switching package manager resets copied state immediately
    pmService.setPackageManager('yarn');
    fixture.detectChanges();
    expect(
      el
        .querySelector(
          '[data-purpose="mobile-install-bar"] button[aria-label="Copy install command"]',
        )
        ?.textContent?.trim(),
    ).toBe('Copy');

    // Copying and then switching to a post with a different related package also resets copied state
    const sidebarCopyBtn = el.querySelector<HTMLButtonElement>(
      'aside [data-purpose="install-card"] button[aria-label="Copy install command"]',
    );
    sidebarCopyBtn?.click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(sidebarCopyBtn?.textContent?.trim()).toBe('Copied');

    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        slug: 'core-post',
        tags: ['core', 'signals'],
      },
    });
    fixture.detectChanges();
    expect(
      el
        .querySelector(
          'aside [data-purpose="install-card"] button[aria-label="Copy install command"]',
        )
        ?.textContent?.trim(),
    ).toBe('Copy');
    expect(
      el
        .querySelector(
          'aside [data-purpose="install-card"] [data-testid="sidebar-install-command"]',
        )
        ?.textContent?.trim(),
    ).toBe('yarn add @angular-helpers/core');
  });

  it('renders Continue reading section below Share footer with links to adjacent and related posts', () => {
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
    const continueSection = el.querySelector('section[aria-labelledby="continue-reading-heading"]');
    expect(continueSection).not.toBeNull();
    expect(continueSection?.textContent).toContain('Continue reading');

    const postLinks = Array.from(
      continueSection?.querySelectorAll<HTMLAnchorElement>('a[href^="/blog/"]') ?? [],
    );
    expect(postLinks).toHaveLength(2);
    expect(postLinks[0].textContent).toContain('Next article');
    expect(postLinks[1].textContent).toContain('Related article');
  });

  it('closes mobile TOC on heading selection, uses lg:hidden breakpoint, and re-scrolls on repeated active heading clicks', async () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      html: sanitizer.bypassSecurityTrustHtml(`
        <h2 id="overview">Overview</h2>
        <p>Intro content.</p>
        <h2 id="deep-dive">Deep Dive</h2>
        <p>Details content.</p>
      `),
      toc: [
        { id: 'overview', text: 'Overview', level: 2 },
        { id: 'deep-dive', text: 'Deep Dive', level: 2 },
      ],
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const overviewHeading = el.querySelector<HTMLElement>('#overview')!;
    const deepDiveHeading = el.querySelector<HTMLElement>('#deep-dive')!;
    const overviewScrollSpy = vi.fn();
    const deepDiveScrollSpy = vi.fn();
    overviewHeading.scrollIntoView = overviewScrollSpy;
    deepDiveHeading.scrollIntoView = deepDiveScrollSpy;

    const mobileToc = el.querySelector<HTMLDetailsElement>('details[data-purpose="mobile-toc"]')!;
    expect(mobileToc.classList.contains('lg:hidden')).toBe(true);
    expect(mobileToc.classList.contains('xl:hidden')).toBe(false);

    const desktopTocList = el.querySelector<HTMLUListElement>(
      'aside nav[data-purpose="table-of-contents"] ul',
    )!;
    expect(desktopTocList.style.maxHeight).toBe('calc(100dvh - 22rem)');

    // Open mobile TOC and tap Deep Dive
    mobileToc.open = true;
    const mobileDeepDiveLink = mobileToc.querySelector<HTMLAnchorElement>('a[href*="#deep-dive"]')!;
    mobileDeepDiveLink.click();
    fixture.detectChanges();

    expect(mobileToc.open).toBe(false);
    expect(deepDiveScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(
      el
        .querySelector<HTMLAnchorElement>(
          'aside nav[data-purpose="table-of-contents"] a[href*="#deep-dive"]',
        )
        ?.getAttribute('aria-current'),
    ).toBe('location');

    // Re-open mobile TOC and click the already-active Deep Dive heading again
    deepDiveScrollSpy.mockClear();
    mobileToc.open = true;
    mobileDeepDiveLink.click();
    fixture.detectChanges();

    expect(mobileToc.open).toBe(false);
    expect(deepDiveScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    // Clicking the already-active desktop TOC heading also scrolls back into view
    deepDiveScrollSpy.mockClear();
    const desktopDeepDiveLink = el.querySelector<HTMLAnchorElement>(
      'aside nav[data-purpose="table-of-contents"] a[href*="#deep-dive"]',
    )!;
    desktopDeepDiveLink.click();
    fixture.detectChanges();

    expect(deepDiveScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    // Clicking Overview scrolls Overview into view and updates aria-current
    const desktopOverviewLink = el.querySelector<HTMLAnchorElement>(
      'aside nav[data-purpose="table-of-contents"] a[href*="#overview"]',
    )!;
    desktopOverviewLink.click();
    fixture.detectChanges();

    expect(overviewScrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(desktopOverviewLink.getAttribute('aria-current')).toBe('location');
    expect(desktopDeepDiveLink.getAttribute('aria-current')).toBeNull();
  });

  it('tracks active desktop TOC heading via IntersectionObserver and omits TOC when fewer than 2 headings exist', () => {
    let observerCallback: IntersectionObserverCallback | null = null;
    const originalIntersectionObserver = globalThis.IntersectionObserver;

    class MockIntersectionObserver {
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      takeRecords = vi.fn().mockReturnValue([]);
      root = null;
      rootMargin = '';
      thresholds = [];
    }

    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;

    try {
      const sanitizer = TestBed.inject(DomSanitizer);
      const fixture = TestBed.createComponent(BlogPostComponent);
      fixture.componentRef.setInput('post', {
        ...MOCK_POST,
        html: sanitizer.bypassSecurityTrustHtml(`
          <h2 id="intro">Intro</h2>
          <h2 id="architecture">Architecture</h2>
        `),
        toc: [
          { id: 'intro', text: 'Intro', level: 2 },
          { id: 'architecture', text: 'Architecture', level: 2 },
        ],
      });
      fixture.detectChanges();
      vi.advanceTimersByTime(16);

      const el = fixture.nativeElement as HTMLElement;
      const introHeading = el.querySelector<HTMLElement>('#intro')!;
      const archHeading = el.querySelector<HTMLElement>('#architecture')!;

      const desktopNav = el.querySelector('aside nav[data-purpose="table-of-contents"]')!;
      expect(desktopNav.querySelector('a[href*="#intro"]')?.getAttribute('aria-current')).toBe(
        'location',
      );
      expect(observerCallback).not.toBeNull();

      observerCallback!(
        [
          { target: introHeading, isIntersecting: false } as unknown as IntersectionObserverEntry,
          { target: archHeading, isIntersecting: true } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
      fixture.detectChanges();

      expect(
        desktopNav.querySelector('a[href*="#intro"]')?.getAttribute('aria-current'),
      ).toBeNull();
      expect(
        desktopNav.querySelector('a[href*="#architecture"]')?.getAttribute('aria-current'),
      ).toBe('location');

      // Single-heading post omits both mobile and desktop TOCs
      fixture.componentRef.setInput('post', {
        ...MOCK_POST,
        toc: [{ id: 'only-one', text: 'Only One', level: 2 }],
      });
      fixture.detectChanges();

      expect(el.querySelector('details[data-purpose="mobile-toc"]')).toBeNull();
      expect(el.querySelector('aside nav[data-purpose="table-of-contents"]')).toBeNull();
    } finally {
      globalThis.IntersectionObserver = originalIntersectionObserver;
    }
  });

  it('renders historical release banner on pre-December posts linking to related package docs or /docs fallback', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        publishedAt: '2026-05-17',
        tags: ['storage', 'signals'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const banner = el.querySelector('[data-testid="historical-post-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute('role')).toBe('note');
    expect(banner?.textContent).toContain('2026-05-17');
    expect(banner?.querySelector<HTMLAnchorElement>('a[href="/docs/storage"]')).not.toBeNull();
    expect(fixture.componentInstance.isHistoricalPost()).toBe(true);

    // Falls back to /docs when no related package matches
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        publishedAt: '2026-06-05',
        package: 'none',
        tags: ['angular', 'roadmap'],
      },
    });
    fixture.detectChanges();

    const fallbackBanner = el.querySelector('[data-testid="historical-post-banner"]');
    expect(fallbackBanner).not.toBeNull();
    expect(fallbackBanner?.querySelector<HTMLAnchorElement>('a[href="/docs"]')).not.toBeNull();
  });

  it('hides historical release banner on December 2026 and newer posts', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        publishedAt: '2026-12-01',
        tags: ['core', 'signals'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.isHistoricalPost()).toBe(false);
    expect(el.querySelector('[data-testid="historical-post-banner"]')).toBeNull();

    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        publishedAt: '2026-12-25',
        tags: ['core', 'forms'],
      },
    });
    fixture.detectChanges();

    expect(fixture.componentInstance.isHistoricalPost()).toBe(false);
    expect(el.querySelector('[data-testid="historical-post-banner"]')).toBeNull();
  });

  it('renders Spanish share controls when post meta.lang is es', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        slug: 'core-forms-reactive-signal-bridges-es',
        title: 'Reactive Forms con Angular Signals',
        publishedAt: '2026-12-25',
        lang: 'es',
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const linkedInButtons = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-testid="share-linkedin"]'),
    );
    const copyButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-testid="share-copy-link"]'),
    );
    expect(linkedInButtons.length).toBeGreaterThanOrEqual(2);
    expect(copyButtons.length).toBeGreaterThanOrEqual(2);
    for (const btn of linkedInButtons) {
      expect(btn.textContent).toContain('Compartir en LinkedIn');
    }
    for (const btn of copyButtons) {
      expect(btn.textContent?.trim()).toBe('Copiar enlace');
    }
  });

  it('inherits Spanish lang on localized containers and sets lang="en" only on untranslated English passages on Spanish articles', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        slug: 'core-forms-reactive-signal-bridges-es',
        title: 'Reactive Forms con Angular Signals',
        publishedAt: '2026-06-01',
        tags: ['core', 'angular', 'forms', 'signals'],
        excerpt: 'Conecta FormControl a Angular Signals.',
        lang: 'es',
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('nav')?.getAttribute('lang')).toBeNull();
    expect(el.querySelector('article header h1')?.getAttribute('lang')).toBeNull();
    expect(el.querySelector('.prose-angular')?.getAttribute('lang')).toBeNull();

    const publishMeta = el.querySelector('article header time')?.parentElement;
    expect(publishMeta?.getAttribute('lang')).toBeNull();

    const headerShare = el.querySelector('article header app-share-actions');
    expect(headerShare).not.toBeNull();
    expect(headerShare?.getAttribute('lang')).toBeNull();
    expect(headerShare?.closest('article [lang="en"]')).toBeNull();

    expect(
      el.querySelector('[data-testid="historical-post-banner"]')?.getAttribute('lang'),
    ).toBeNull();
    expect(
      el.querySelector('[data-purpose="mobile-install-bar"]')?.getAttribute('lang'),
    ).toBeNull();
    const tryInstallSection = el.querySelector('section[aria-labelledby="try-install-heading"]');
    expect(tryInstallSection?.getAttribute('lang')).toBeNull();
    const tryInstallHeading = tryInstallSection?.querySelector('#try-install-heading');
    expect(tryInstallHeading?.textContent?.trim()).toBe('Núcleo y primitivas');
    const taglineParagraph = tryInstallSection?.querySelector('#try-install-heading + p');
    expect(taglineParagraph?.textContent?.trim()).toBe(
      'Utilidades de contexto de inyección, pools de workers y detección de plataforma SSR.',
    );
    expect(taglineParagraph?.getAttribute('lang')).toBeNull();

    const shareSection = el.querySelector('section app-share-actions')?.closest('section');
    expect(shareSection?.getAttribute('lang')).toBeNull();
    expect(shareSection?.querySelector('app-share-actions')?.getAttribute('lang')).toBe('es');

    const continueSection = el.querySelector('section[aria-labelledby="continue-reading-heading"]');
    expect(continueSection?.getAttribute('lang')).toBeNull();

    const continueItems = fixture.componentInstance.continueReadingPosts();
    const continueHeadings = Array.from(continueSection?.querySelectorAll('h3') ?? []);
    expect(continueHeadings.length).toBe(continueItems.length);
    continueItems.forEach((item, index) => {
      expect(continueHeadings[index].getAttribute('lang')).toBe(
        item.post.lang === 'es' ? null : 'en',
      );
    });

    const installCards = Array.from(el.querySelectorAll('[data-purpose="install-card"]'));
    expect(installCards.length).toBeGreaterThan(0);
    for (const card of installCards) {
      expect(card.getAttribute('lang')).toBeNull();
    }
    // Also verify the fallback @else sidebar explore card (when no relatedPackage matches) omits lang="en"
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        slug: 'general-spanish-article-es',
        title: 'Guía general de arquitectura Angular',
        publishedAt: '2026-06-01',
        tags: ['angular', 'architecture'],
        excerpt: 'Notas de arquitectura en español.',
        lang: 'es',
      },
    });
    fixture.detectChanges();

    const fallbackInstallCards = Array.from(el.querySelectorAll('[data-purpose="install-card"]'));
    expect(fallbackInstallCards.length).toBeGreaterThan(0);
    for (const card of fallbackInstallCards) {
      expect(card.getAttribute('lang')).toBeNull();
    }
  });

  it('sets lang="en" on English fallback continue-reading headings in Spanish articles and omits lang on same-language headings', () => {
    const spy = vi.spyOn(relatedPostsUtils, 'getContinueReadingPosts').mockReturnValue([
      {
        label: 'Siguiente artículo',
        post: {
          slug: 'spanish-sibling-es',
          title: 'Artículo en español',
          publishedAt: '2026-12-20',
          tags: ['core'],
          excerpt: 'Resumen.',
          lang: 'es',
        },
      },
      {
        label: 'Artículo relacionado',
        post: {
          slug: 'english-fallback-post',
          title: 'English Fallback Article Title',
          publishedAt: '2026-12-18',
          tags: ['core'],
          excerpt: 'English summary.',
        },
      },
    ]);

    try {
      const fixture = TestBed.createComponent(BlogPostComponent);
      fixture.componentRef.setInput('post', {
        ...MOCK_POST,
        meta: {
          slug: 'core-forms-reactive-signal-bridges-es',
          title: 'Reactive Forms con Angular Signals',
          publishedAt: '2026-12-25',
          tags: ['core', 'forms'],
          excerpt: 'Resumen.',
          lang: 'es',
        },
      });
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const headings = Array.from(
        el.querySelectorAll<HTMLHeadingElement>(
          'section[aria-labelledby="continue-reading-heading"] h3',
        ),
      );
      expect(headings).toHaveLength(2);
      expect(headings[0].getAttribute('lang')).toBeNull();
      expect(headings[1].getAttribute('lang')).toBe('en');
    } finally {
      spy.mockRestore();
    }
  });

  it('omits redundant lang="en" overrides on English articles while tagging Spanish continue-reading card titles', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        slug: 'ai-browser-native-prompt-api-and-webmcp',
        title: 'Browser-Native AI, Streaming Chat, Structured Forms, and WebMCP in Angular',
        publishedAt: '2026-06-01',
        tags: ['ai', 'angular', 'signals', 'prompt-api', 'webmcp'],
        excerpt: 'Adopt on-device Chrome Prompt API.',
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('nav[aria-label="Breadcrumb"]')?.getAttribute('lang')).toBeNull();
    expect(el.querySelector('article header time')?.parentElement?.getAttribute('lang')).toBeNull();
    expect(
      el.querySelector('[data-testid="historical-post-banner"]')?.getAttribute('lang'),
    ).toBeNull();
    expect(
      el.querySelector('[data-purpose="mobile-install-bar"]')?.getAttribute('lang'),
    ).toBeNull();
    const tryInstallSection = el.querySelector('section[aria-labelledby="try-install-heading"]');
    expect(tryInstallSection?.getAttribute('lang')).toBeNull();
    expect(tryInstallSection?.querySelector('#try-install-heading')?.textContent?.trim()).toBe(
      'AI Utilities',
    );
    expect(tryInstallSection?.querySelector('#try-install-heading + p')?.textContent?.trim()).toBe(
      'Browser-native Prompt API, streaming providers, W3C tasks, RAG, MCP, WebGPU, Google ADK SSR, AI forms, testing harness, and Angular 22 WebMCP.',
    );
    expect(
      tryInstallSection?.querySelector('#try-install-heading + p')?.getAttribute('lang'),
    ).toBeNull();
    expect(
      el.querySelector('section[aria-label="Share this article"]')?.getAttribute('lang'),
    ).toBeNull();
    expect(
      el
        .querySelector('section[aria-label="Share this article"] app-share-actions')
        ?.getAttribute('lang'),
    ).toBeNull();

    const continueSection = el.querySelector('section[aria-labelledby="continue-reading-heading"]');
    expect(continueSection?.getAttribute('lang')).toBeNull();

    const continueItems = fixture.componentInstance.continueReadingPosts();
    const continueHeadings = Array.from(continueSection?.querySelectorAll('h3') ?? []);
    expect(continueItems.length).toBeGreaterThan(0);
    expect(continueItems.every((item) => (item.post.lang ?? 'en') === 'en')).toBe(true);
    continueItems.forEach((item, index) => {
      expect(continueHeadings[index].getAttribute('lang')).toBe(
        item.post.lang === 'es' ? 'es' : null,
      );
    });
  });

  it('renders localized Spanish AI package title and tagline without lang="en" on Spanish AI posts', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        slug: 'ai-rag-reasoning-ssr-and-indexeddb-threads-es',
        title: 'RAG, razonamiento, SSR e hilos en IndexedDB con IA en Angular',
        publishedAt: '2026-12-25',
        package: 'ai',
        tags: ['ai', 'angular', 'signals'],
        excerpt: 'Construye flujos de IA con Angular Signals.',
        lang: 'es',
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const tryInstallSection = el.querySelector('section[aria-labelledby="try-install-heading"]');
    expect(tryInstallSection?.querySelector('#try-install-heading')?.textContent?.trim()).toBe(
      'Utilidades de IA',
    );
    const taglineParagraph = tryInstallSection?.querySelector('#try-install-heading + p');
    expect(taglineParagraph?.textContent?.trim()).toBe(
      'Prompt API nativa del navegador, proveedores en streaming, tareas W3C, Google ADK SSR, formularios con IA, harness de testing y WebMCP para Angular 22.',
    );
    expect(taglineParagraph?.getAttribute('lang')).toBeNull();
  });

  it('falls back to English package title and tagline with lang="en" on Spanish posts when no Spanish localization exists', () => {
    const spy = vi.spyOn(resolveRelatedPackageUtils, 'resolveRelatedPackage').mockReturnValue({
      icon: '🧩',
      name: 'future-pkg',
      title: 'Future Package',
      npmPackage: '@angular-helpers/future-pkg',
      tagline: 'English-only fallback tagline for an unlocalized package.',
      description: 'Future package description.',
      highlights: [],
      highlightsLabel: 'Features',
      installCmd: 'ng add @angular-helpers/future-pkg',
      docsLink: '/docs/future-pkg',
      demoLink: null,
      badge: null,
      promise: 'lightweight',
    });

    try {
      const fixture = TestBed.createComponent(BlogPostComponent);
      fixture.componentRef.setInput('post', {
        ...MOCK_POST,
        meta: {
          slug: 'future-pkg-intro-es',
          title: 'Introducción a Future Package',
          publishedAt: '2026-12-25',
          package: 'future-pkg',
          tags: ['angular'],
          excerpt: 'Resumen en español.',
          lang: 'es',
        },
      });
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const tryInstallSection = el.querySelector('section[aria-labelledby="try-install-heading"]');
      expect(tryInstallSection?.querySelector('#try-install-heading')?.textContent?.trim()).toBe(
        'Future Package',
      );
      const taglineParagraph = tryInstallSection?.querySelector('#try-install-heading + p');
      expect(taglineParagraph?.textContent?.trim()).toBe(
        'English-only fallback tagline for an unlocalized package.',
      );
      expect(taglineParagraph?.getAttribute('lang')).toBe('en');
    } finally {
      spy.mockRestore();
    }
  });

  it('memoizes tagLinks across repeated checks and filters empty or whitespace-only tags', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['angular', '   ', '', 'web-workers', 'custom-unindexed-tag'],
      },
    });
    fixture.detectChanges();

    const initialTagLinks = fixture.componentInstance.tagLinks();
    expect(initialTagLinks.map((item) => item.tag)).toEqual([
      'angular',
      'web-workers',
      'custom-unindexed-tag',
    ]);
    expect(initialTagLinks[2].queryParams).toEqual({ q: 'custom-unindexed-tag' });

    const initialQueryParamRefs = initialTagLinks.map((item) => item.queryParams);

    for (let i = 0; i < 60; i++) {
      window.dispatchEvent(new Event('resize'));
      fixture.detectChanges();
    }

    const afterTagLinks = fixture.componentInstance.tagLinks();
    expect(Object.is(afterTagLinks, initialTagLinks)).toBe(true);
    afterTagLinks.forEach((item, idx) => {
      expect(Object.is(item.queryParams, initialQueryParamRefs[idx])).toBe(true);
    });
  });

  it('localizes Spanish article chrome, links back to /es/blog, renders EN switcher, and announces code copy in Spanish', async () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      meta: {
        slug: 'core-forms-reactive-signal-bridges-es',
        title: 'Reactive Forms con Angular Signals',
        publishedAt: '2026-12-25',
        lang: 'es',
        alternateSlug: 'core-forms-reactive-signal-bridges',
        tags: ['core', 'forms'],
        excerpt: 'Resumen en español.',
      },
      html: sanitizer.bypassSecurityTrustHtml(`
        <div class="code-block-wrapper">
          <div class="code-header">
            <span class="lang-badge">ts</span>
            <button type="button" class="copy-btn">Copiar</button>
          </div>
          <pre><code>const x = 1;</code></pre>
        </div>
      `),
      readingTimeMinutes: 3,
      toc: [
        { id: 'sec-1', text: 'Sección 1', level: 2 },
        { id: 'sec-2', text: 'Sección 2', level: 2 },
      ],
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';

    expect(text).toContain('Volver al blog');
    expect(text).toContain('Publicado el 2026-12-25');
    expect(text).toContain('3 min de lectura');
    expect(text).toContain('Probar e instalar');
    expect(text).toContain('Ver documentación');
    expect(text).toContain('Escrito por');
    expect(text).toContain('Seguir leyendo');
    expect(text).toContain('Todos los artículos');
    expect(text).toContain('En esta página');
    expect(text).not.toContain('Back to Blog');
    expect(text).not.toContain('Continue reading');

    const breadcrumbLink = el.querySelector<HTMLAnchorElement>(
      'nav[aria-label="Ruta de navegación"] a',
    );
    expect(breadcrumbLink?.getAttribute('href')).toBe('/es/blog');

    const tagLinks = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-purpose="article-tags"] a'),
    );
    expect(tagLinks).toHaveLength(2);
    expect(tagLinks[0].getAttribute('href')).toBe('/es/blog?topic=core');
    expect(tagLinks[1].getAttribute('href')).toBe('/es/blog?q=forms');

    const switcher = el.querySelector<HTMLElement>('[data-testid="translation-switcher"]');
    const switcherLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="translation-switcher-link"]',
    );
    expect(switcher).not.toBeNull();
    expect(switcherLink?.getAttribute('href')).toBe('/blog/core-forms-reactive-signal-bridges');
    expect(switcherLink?.getAttribute('hreflang')).toBe('en');

    const copyBtn = el.querySelector<HTMLButtonElement>('.copy-btn');
    copyBtn?.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(copyBtn?.textContent).toBe('¡Copiado!');
    expect(announceMock).toHaveBeenCalledWith('Código copiado al portapapeles');
  });

  it('routes tagLinks to /es/blog for Spanish posts and /blog for English posts without redundant lang query param', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      meta: {
        slug: 'worker-http-off-main-thread-httpclient-and-worker-resource-es',
        title: 'HttpClient fuera del hilo principal',
        publishedAt: '2026-12-30',
        lang: 'es',
        alternateSlug: 'worker-http-off-main-thread-httpclient-and-worker-resource',
        tags: ['worker-http', 'zero-copy'],
        excerpt: 'Resumen en español.',
      },
      html: '<p>Contenido.</p>',
      readingTimeMinutes: 3,
      toc: [],
    });
    fixture.detectChanges();

    expect(fixture.componentInstance.tagLinks()).toEqual([
      { tag: 'worker-http', queryParams: { topic: 'worker-http' } },
      { tag: 'zero-copy', queryParams: { q: 'zero-copy' } },
    ]);

    const el = fixture.nativeElement as HTMLElement;
    const spanishTagAnchors = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-purpose="article-tags"] a'),
    );
    expect(spanishTagAnchors.map((a) => a.getAttribute('href'))).toEqual([
      '/es/blog?topic=worker-http',
      '/es/blog?q=zero-copy',
    ]);

    // Switching to an English post routes tagLinks to /blog
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['worker-http', 'zero-copy'],
      },
    });
    fixture.detectChanges();

    const englishTagAnchors = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('[data-purpose="article-tags"] a'),
    );
    expect(englishTagAnchors.map((a) => a.getAttribute('href'))).toEqual([
      '/blog?topic=worker-http',
      '/blog?q=zero-copy',
    ]);
  });

  it('renders Spanish translation switcher on paired English posts and omits it on unpaired English posts', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        slug: 'core-forms-reactive-signal-bridges',
        alternateSlug: 'core-forms-reactive-signal-bridges-es',
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const switcherLink = el.querySelector<HTMLAnchorElement>(
      '[data-testid="translation-switcher-link"]',
    );
    expect(switcherLink).not.toBeNull();
    expect(switcherLink?.getAttribute('href')).toBe('/blog/core-forms-reactive-signal-bridges-es');
    expect(switcherLink?.getAttribute('hreflang')).toBe('es');
    expect(switcherLink?.textContent).toContain('Leer en español');

    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="translation-switcher"]')).toBeNull();
  });

  it('syncs @next heading, prerelease badge, and command without duplicate dist-tags for channel: next and experimental AI posts', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);

    // Case 1: channel: 'next' post targeting a latest-channel package (@angular-helpers/core)
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        slug: 'core-state-signal-state-and-storage-sync',
        channel: 'next',
        tags: ['core', 'signals', 'state'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const sidebarCard = el.querySelector('aside [data-purpose="install-card"]');
    const mobileBar = el.querySelector('[data-purpose="mobile-install-bar"]');
    const bottomCta = el.querySelector('section[aria-labelledby="try-install-heading"]');

    expect(fixture.componentInstance.installReleaseChannel()).toBe('next');
    expect(fixture.componentInstance.installPackageName()).toBe('@angular-helpers/core@next');
    expect(sidebarCard?.querySelector('p')?.textContent?.trim()).toBe('@angular-helpers/core@next');
    expect(
      sidebarCard?.querySelector('[data-testid="install-channel-badge"]')?.textContent?.trim(),
    ).toBe('Prerelease (@next)');
    expect(
      sidebarCard?.querySelector('[data-testid="sidebar-install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/core@next');
    expect(
      mobileBar?.querySelector('[data-testid="install-channel-badge"]')?.textContent?.trim(),
    ).toBe('Prerelease (@next)');
    expect(
      mobileBar?.querySelector('[data-testid="mobile-install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/core@next');
    expect(
      bottomCta?.querySelector('[data-testid="install-channel-badge"]')?.textContent?.trim(),
    ).toBe('Prerelease (@next)');
    expect(bottomCta?.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/core@next',
    );

    // Case 2: channel: 'experimental' post targeting @angular-helpers/ai (package default is next)
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        slug: 'ai-browser-native-prompt-api-and-webmcp',
        channel: 'experimental',
        tags: ['ai', 'angular', 'prompt-api'],
      },
    });
    fixture.detectChanges();

    expect(fixture.componentInstance.installReleaseChannel()).toBe('next');
    expect(fixture.componentInstance.installPackageName()).toBe('@angular-helpers/ai@next');
    expect(sidebarCard?.querySelector('p')?.textContent?.trim()).toBe('@angular-helpers/ai@next');
    expect(
      sidebarCard?.querySelector('[data-testid="install-channel-badge"]')?.textContent?.trim(),
    ).toBe('Prerelease (@next)');
    expect(
      sidebarCard?.querySelector('[data-testid="sidebar-install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/ai@next');
    expect(
      mobileBar?.querySelector('[data-testid="mobile-install-command"]')?.textContent?.trim(),
    ).toBe('pnpm add @angular-helpers/ai@next');
    expect(bottomCta?.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/ai@next',
    );
  });

  it('renders Spanish Prelanzamiento (@next) badge in blog install switchers on Spanish AI post routes', async () => {
    TestBed.resetTestingModule();
    window.sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [BlogPostComponent],
      providers: [
        provideRouter([{ path: 'blog/:slug', component: BlogPostComponent }]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
        {
          provide: SearchService,
          useValue: {
            open: searchOpenMock,
            searchSuggestions: searchSuggestionsMock,
          },
        },
      ],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/blog/ai-browser-native-prompt-api-and-webmcp-es');

    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        slug: 'ai-browser-native-prompt-api-and-webmcp-es',
        lang: 'es',
        channel: 'experimental',
        tags: ['ai', 'angular', 'prompt-api'],
      },
    });
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badges = Array.from(
      el.querySelectorAll<HTMLElement>('[data-testid="install-channel-badge"]'),
    );
    expect(badges.length).toBe(3);
    for (const badge of badges) {
      expect(badge.textContent?.trim()).toBe('Prelanzamiento (@next)');
    }
    expect(el.textContent).not.toContain('Prerelease (@next)');
    expect(el.querySelector('[data-testid="sidebar-install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/ai@next',
    );
    window.sessionStorage.clear();
  });

  it('copies only .code-line-content joined by newlines when line-number gutters and semantic mark highlights are rendered', async () => {
    const sanitizer = TestBed.inject(DomSanitizer);
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      html: sanitizer.bypassSecurityTrustHtml(`
        <div class="code-block-wrapper">
          <div class="code-header">
            <span class="lang-badge">ts</span>
            <button type="button" class="copy-btn">Copy</button>
          </div>
          <pre><code class="hljs language-ts has-line-formatting"><span class="code-line"><span class="code-line-number" role="presentation" aria-hidden="true">1</span><span class="code-line-content">const first = 1;</span></span><mark class="code-line code-line-highlighted"><span class="code-line-number" role="presentation" aria-hidden="true">2</span><span class="sr-only">Highlighted line: </span><span class="code-line-content">const second = 2;</span></mark></code></pre>
        </div>
      `),
    });
    fixture.detectChanges();

    const copyBtn = fixture.nativeElement.querySelector('.copy-btn') as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(writeTextMock).toHaveBeenCalledWith('const first = 1;\nconst second = 2;');
    expect(copyBtn.textContent).toBe('Copied!');
  });

  it('uses --color-link-hover for .prose-angular a:hover and maintains >= 4.5:1 WCAG 2.2 AA contrast in both themes', () => {
    const blogCss = readFileSync(resolve(import.meta.dirname, 'blog-post.component.css'), 'utf8');
    const themeCss = readFileSync(
      resolve(import.meta.dirname, '../../../../styles/theme.css'),
      'utf8',
    );
    const globalStylesCss = readFileSync(
      resolve(import.meta.dirname, '../../../../styles.css'),
      'utf8',
    );

    const linkBlock = blogCss.match(/&\s+a\s*\{[\s\S]*?&:hover\s*\{[^}]*\}/);
    expect(linkBlock).not.toBeNull();
    const hoverBlock = linkBlock![0].match(/&:hover\s*\{[^}]*\}/);
    expect(hoverBlock).not.toBeNull();
    expect(hoverBlock?.[0]).toContain('color: var(--color-link-hover);');
    expect(hoverBlock?.[0]).not.toContain('color: var(--color-primary-active);');
    expect(hoverBlock?.[0]).toContain('background-color: var(--color-primary-dim);');

    expect(globalStylesCss).toContain('--color-link-hover: var(--ah-link-hover);');

    interface Rgba {
      r: number;
      g: number;
      b: number;
      a: number;
    }

    const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
    const srgbToLinear = (c: number): number =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    const linearToSrgb = (c: number): number =>
      c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

    const oklabToRgba = (L: number, a: number, b: number, alpha = 1): Rgba => {
      const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
      const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
      const s_ = L - 0.0894841775 * a - 1.291485548 * b;
      const l = l_ * l_ * l_;
      const m = m_ * m_ * m_;
      const s = s_ * s_ * s_;
      const rLin = clamp01(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
      const gLin = clamp01(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
      const bLin = clamp01(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
      return {
        r: linearToSrgb(rLin),
        g: linearToSrgb(gLin),
        b: linearToSrgb(bLin),
        a: alpha,
      };
    };

    const rgbaToOklab = (color: Rgba): { L: number; a: number; b: number } => {
      const r = srgbToLinear(color.r);
      const g = srgbToLinear(color.g);
      const b = srgbToLinear(color.b);
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      return {
        L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
      };
    };

    const resolveColor = (value: string, tokens: Record<string, string>): Rgba => {
      const trimmed = value.trim();
      if (trimmed === 'black') return { r: 0, g: 0, b: 0, a: 1 };
      if (trimmed === 'white') return { r: 1, g: 1, b: 1, a: 1 };
      if (trimmed === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };

      const varMatch = /^var\((--[a-z0-9-]+)\)$/.exec(trimmed);
      if (varMatch) {
        const referenced = tokens[varMatch[1]];
        if (!referenced) {
          throw new Error(`Unresolved CSS custom property: ${varMatch[1]}`);
        }
        return resolveColor(referenced, tokens);
      }

      const hexMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
      if (hexMatch) {
        const hex = hexMatch[1];
        return {
          r: parseInt(hex.slice(0, 2), 16) / 255,
          g: parseInt(hex.slice(2, 4), 16) / 255,
          b: parseInt(hex.slice(4, 6), 16) / 255,
          a: 1,
        };
      }

      const oklchMatch = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(trimmed);
      if (oklchMatch) {
        const lRaw = parseFloat(oklchMatch[1]);
        const L = oklchMatch[2] === '%' ? lRaw / 100 : lRaw;
        const C = parseFloat(oklchMatch[3]);
        const hRad = (parseFloat(oklchMatch[4]) * Math.PI) / 180;
        return oklabToRgba(L, C * Math.cos(hRad), C * Math.sin(hRad), 1);
      }

      const mixMatch = /^color-mix\(\s*in\s+oklab\s*,\s*(.+?)\s+([\d.]+)%\s*,\s*(.+)\s*\)$/.exec(
        trimmed,
      );
      if (mixMatch) {
        const c1 = resolveColor(mixMatch[1], tokens);
        const w1 = parseFloat(mixMatch[2]) / 100;
        const c2 = resolveColor(mixMatch[3], tokens);
        const w2 = 1 - w1;
        const alpha = c1.a * w1 + c2.a * w2;
        if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
        if (c2.a === 0) return { r: c1.r, g: c1.g, b: c1.b, a: alpha };
        const lab1 = rgbaToOklab(c1);
        const lab2 = rgbaToOklab(c2);
        return oklabToRgba(
          (lab1.L * c1.a * w1 + lab2.L * c2.a * w2) / alpha,
          (lab1.a * c1.a * w1 + lab2.a * c2.a * w2) / alpha,
          (lab1.b * c1.a * w1 + lab2.b * c2.a * w2) / alpha,
          alpha,
        );
      }

      throw new Error(`Unsupported CSS color expression: "${value}"`);
    };

    const compositeOver = (fg: Rgba, bg: Rgba): Rgba => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1,
    });

    const relativeLuminance = (color: Rgba): number =>
      0.2126 * srgbToLinear(color.r) +
      0.7152 * srgbToLinear(color.g) +
      0.0722 * srgbToLinear(color.b);

    const contrastRatio = (fg: Rgba, bg: Rgba): number => {
      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const parseThemeBlock = (selectorPattern: RegExp): Record<string, string> => {
      const match = selectorPattern.exec(themeCss);
      expect(match, `Missing theme block matching ${selectorPattern}`).not.toBeNull();
      const tokens: Record<string, string> = {};
      for (const decl of match![1].matchAll(/(--ah-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
        tokens[decl[1]] = decl[2].trim();
      }
      return tokens;
    };

    const themes = [
      {
        name: 'angular-helpers (dark)',
        tokens: parseThemeBlock(/:root,\s*\[data-theme='angular-helpers'\]\s*\{([\s\S]*?)\n\}/),
      },
      {
        name: 'angular-helpers-light (light)',
        tokens: parseThemeBlock(/\[data-theme='angular-helpers-light'\]\s*\{([\s\S]*?)\n\}/),
      },
    ] as const;

    const surfaces = ['--ah-bg-main', '--ah-bg-surface', '--ah-bg-elevated'] as const;

    for (const { name, tokens } of themes) {
      expect(tokens['--ah-link-hover'], `${name} must define --ah-link-hover`).toBeDefined();
      const fg = resolveColor(tokens['--ah-link-hover'], tokens);
      const primaryDim = resolveColor(tokens['--ah-primary-dim'], tokens);

      for (const surfaceToken of surfaces) {
        const bg = compositeOver(primaryDim, resolveColor(tokens[surfaceToken], tokens));
        const ratio = contrastRatio(fg, bg);
        expect(
          ratio,
          `${name}: .prose-angular a:hover on ${surfaceToken} contrast ${ratio.toFixed(2)}:1 must be >= 4.5:1`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
