import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlogPostData } from '../../services/blog-post.resolver';
import { BlogPostComponent } from './blog-post.component';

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

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      imports: [BlogPostComponent],
      providers: [provideRouter([])],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
    });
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
});
