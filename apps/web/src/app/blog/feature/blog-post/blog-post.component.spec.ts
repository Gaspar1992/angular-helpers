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

  it('renders LinkedIn share link with encoded canonical post URL and maintainer attribution', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    const expectedCanonical =
      'https://gaspar1992.github.io/angular-helpers/blog/worker-http-performance-boost';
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

  it('renders compact package install bar for package-tagged blog posts', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        ...MOCK_POST.meta,
        tags: ['worker-http', 'angular', 'web-workers'],
      },
    });
    fixture.detectChanges();

    const switcher = (fixture.nativeElement as HTMLElement).querySelector(
      'app-package-manager-switcher',
    );
    expect(switcher).toBeTruthy();
    expect(switcher?.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/worker-http',
    );
  });

  it('omits package install bar for articles that do not reference a published package', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        slug: 'web-redesign-and-library-vision',
        title: 'Redesigning the web & our vision',
        publishedAt: '2026-04-12',
        tags: ['meta', 'design', 'architecture', 'angular'],
        excerpt: 'Why we rebuilt the website from scratch.',
      },
    });
    fixture.detectChanges();

    const switcher = (fixture.nativeElement as HTMLElement).querySelector(
      'app-package-manager-switcher',
    );
    expect(switcher).toBeNull();
  });

  it('detects referenced packages from title/excerpt when tags do not match and skips blank tags', () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.componentRef.setInput('post', {
      ...MOCK_POST,
      meta: {
        slug: 'storage-deep-dive',
        title: 'Reactive persistence with @angular-helpers/storage',
        publishedAt: '2026-07-01',
        tags: ['  ', 'angular'],
        excerpt: 'Using @angular-helpers/storage and @angular-helpers/security together.',
      },
    });
    fixture.detectChanges();

    const switcher = (fixture.nativeElement as HTMLElement).querySelector(
      'app-package-manager-switcher',
    );
    expect(switcher).toBeTruthy();
    expect(switcher?.querySelector('[data-testid="install-command"]')?.textContent?.trim()).toBe(
      'pnpm add @angular-helpers/security',
    );
    const select = switcher?.querySelector(
      'select[aria-label="Select package"]',
    ) as HTMLSelectElement | null;
    expect(Array.from(select?.options ?? []).map((o) => o.value)).toEqual([
      '@angular-helpers/security',
      '@angular-helpers/storage',
    ]);
  });

  it('handles null post input safely and clears pending copyPostLink timer on repeated click and destroy', async () => {
    const fixture = TestBed.createComponent(BlogPostComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.referencedPackages()).toEqual([]);
    expect(fixture.componentInstance.canonicalUrl()).toBe('');
    expect(fixture.componentInstance.linkedInShareUrl()).toBe('');
    fixture.componentInstance.copyPostLink();
    expect(writeTextMock).not.toHaveBeenCalled();

    fixture.componentRef.setInput('post', MOCK_POST);
    fixture.detectChanges();

    fixture.componentInstance.copyPostLink();
    await Promise.resolve();
    fixture.componentInstance.copyPostLink();
    await Promise.resolve();
    expect(fixture.componentInstance.copiedLink()).toBe(true);

    expect(() => fixture.destroy()).not.toThrow();
  });
});
