import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { BlogComponent } from './blog.component';
import { BLOG_POSTS } from './config/posts.data';

describe('BlogComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    announceMock = vi.fn();
    TestBed.configureTestingModule({
      imports: [BlogComponent],
      providers: [
        provideRouter([{ path: 'blog', component: BlogComponent }]),
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock, clear: vi.fn() },
        },
      ],
    });
  });

  it('renders all posts initially with shared theme tokens and capped tag pills', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cards = el.querySelectorAll('article');
    expect(cards.length).toBe(BLOG_POSTS.length);

    const status = el.querySelector('[role="status"]');
    expect(status?.textContent?.trim()).toBe(`Showing ${BLOG_POSTS.length} articles`);

    // Verify 0 hardcoded dark canvas/surface or raw white utility classes
    const html = el.innerHTML;
    const disallowedPatterns = [
      new RegExp(`\\b${'bg'}-black\\b`),
      new RegExp(`\\b${'bg'}-slate-950\\b`),
      new RegExp(`\\b${'text'}-white(/\\d+)?\\b`),
      new RegExp(`\\b${'border'}-white/`),
    ];
    for (const pattern of disallowedPatterns) {
      expect(html).not.toMatch(pattern);
    }

    // Verify tag pills are capped at 4 + optional +N overflow badge
    const firstCard = cards[0];
    const tagSpans = firstCard.querySelectorAll('div.flex.flex-wrap > span');
    const firstPost = BLOG_POSTS[0];
    if (firstPost.tags.length > 4) {
      expect(tagSpans.length).toBe(5);
      expect(tagSpans[4].textContent?.trim()).toBe(`+${firstPost.tags.length - 4}`);
    } else {
      expect(tagSpans.length).toBe(firstPost.tags.length);
    }
  });

  it('filters by topic chip, announces count, and syncs URL query parameters', async () => {
    const router = TestBed.inject(Router);
    await router.navigate(['/blog']);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const workerHttpBtn = el.querySelector<HTMLButtonElement>(
      '[role="group"] button[data-topic="worker-http"]',
    );
    expect(workerHttpBtn).toBeDefined();
    expect(workerHttpBtn).not.toBeNull();

    workerHttpBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const expectedCount = BLOG_POSTS.filter((p) =>
      p.tags.some((t) => t.toLowerCase() === 'worker-http'),
    ).length;
    expect(workerHttpBtn?.textContent).toContain(String(expectedCount));
    expect(el.querySelectorAll('article').length).toBe(expectedCount);
    expect(workerHttpBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(router.url).toContain('topic=worker-http');
    expect(announceMock).toHaveBeenCalledWith(
      expect.stringContaining(`Filtered by worker-http. Showing ${expectedCount}`),
    );
  });

  it('renders dynamic topic chips with counts, featured lead card when unfiltered, and reading times on every card', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const topicButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[role="group"] button[data-topic]'),
    );
    const topicValues = new Set(topicButtons.map((btn) => btn.getAttribute('data-topic')));
    for (const expected of ['all', 'signals', 'release', 'yjs', 'testing']) {
      expect(topicValues.has(expected)).toBe(true);
    }

    // Featured lead card in unfiltered state
    const featuredCards = el.querySelectorAll('article[data-featured="true"]');
    expect(featuredCards.length).toBe(1);
    expect(featuredCards[0].textContent).toContain(BLOG_POSTS[0].title);

    // Every card displays reading time
    const cards = Array.from(el.querySelectorAll('article'));
    for (const card of cards) {
      expect(card.textContent).toMatch(/\d+\s+min read/);
    }

    // Filtering removes featured lead card treatment
    const signalsBtn = el.querySelector<HTMLButtonElement>(
      '[role="group"] button[data-topic="signals"]',
    );
    signalsBtn?.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('article[data-featured="true"]').length).toBe(0);
  });

  it('filters by search query, shows empty state when none match, and clears filters', async () => {
    const router = TestBed.inject(Router);
    await router.navigate(['/blog']);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#blog-article-search');
    expect(input).not.toBeNull();

    if (input) {
      input.value = 'xyznonexistentquery123';
      input.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    await fixture.whenStable();

    expect(el.querySelectorAll('article').length).toBe(0);
    expect(el.textContent).toContain('No matching articles');
    expect(router.url).toContain('q=xyznonexistentquery123');

    const clearBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.textContent?.trim() === 'Clear filters',
    );
    expect(clearBtn).toBeDefined();

    clearBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(el.querySelectorAll('article').length).toBe(BLOG_POSTS.length);
    expect(router.url).toBe('/blog');
  });

  it('supports horizontal arrow keyboard navigation across topic filter chips', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const chips = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="group"] button'));
    expect(chips[0].getAttribute('tabindex')).toBe('0');
    expect(chips[1].getAttribute('tabindex')).toBe('-1');

    chips[0].focus();
    chips[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();

    expect(chips[1].getAttribute('aria-pressed')).toBe('true');
    expect(chips[1].getAttribute('tabindex')).toBe('0');
  });
});
