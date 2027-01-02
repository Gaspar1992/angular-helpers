import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { BLOG_TOPICS, BlogComponent } from './blog.component';
import { BLOG_POSTS } from './config/posts.data';

describe('BlogComponent', () => {
  let announceMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    announceMock = vi.fn();
    TestBed.configureTestingModule({
      imports: [BlogComponent],
      providers: [
        provideRouter([
          { path: 'blog', component: BlogComponent },
          { path: 'es/blog', component: BlogComponent, data: { defaultLang: 'es' } },
        ]),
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
    for (const expected of ['all', 'signals', 'ssr', 'yjs', 'testing']) {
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

  it('renders a single Feeds popover trigger in the blog header that reveals all four feed links', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const header = el.querySelector('header');
    expect(header).not.toBeNull();

    const feedNav = header?.querySelector('nav[aria-label="Blog syndication feeds"]');
    expect(feedNav).not.toBeNull();

    const trigger = feedNav?.querySelector<HTMLButtonElement>('[data-testid="blog-feeds-trigger"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.textContent).toContain('Feeds');
    expect(trigger?.className).toContain('min-h-11');
    expect(trigger?.className).toContain('focus-visible:outline-2');
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(trigger?.getAttribute('aria-controls')).toBeNull();
    expect(feedNav?.querySelector('#blog-feeds-menu')).toBeNull();

    trigger?.click();
    fixture.detectChanges();

    expect(trigger?.getAttribute('aria-expanded')).toBe('true');
    expect(trigger?.getAttribute('aria-controls')).toBe('blog-feeds-menu');

    const menu = feedNav?.querySelector<HTMLElement>('#blog-feeds-menu[role="menu"]');
    expect(menu).not.toBeNull();

    const rssLink = menu?.querySelector<HTMLAnchorElement>('a[href="rss.xml"]');
    const jsonLink = menu?.querySelector<HTMLAnchorElement>('a[href="feed.json"]');
    const rssEsLink = menu?.querySelector<HTMLAnchorElement>('a[href="rss-es.xml"]');
    const jsonEsLink = menu?.querySelector<HTMLAnchorElement>('a[href="feed-es.json"]');

    expect(rssLink).not.toBeNull();
    expect(rssLink?.getAttribute('aria-label')).toBe('RSS Feed, subscribe');
    expect(rssLink?.getAttribute('target')).toBe('_blank');
    expect(rssLink?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(rssLink?.className).toContain('min-h-11');
    expect(rssLink?.className).toContain('focus-visible:outline-2');

    expect(jsonLink).not.toBeNull();
    expect(jsonLink?.getAttribute('aria-label')).toBe('JSON Feed, subscribe');
    expect(jsonLink?.getAttribute('target')).toBe('_blank');
    expect(jsonLink?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(jsonLink?.className).toContain('min-h-11');
    expect(jsonLink?.className).toContain('focus-visible:outline-2');

    expect(rssEsLink).not.toBeNull();
    expect(rssEsLink?.getAttribute('hreflang')).toBe('es');
    expect(rssEsLink?.getAttribute('aria-label')).toBe('RSS (ES), subscribe via Spanish RSS feed');
    expect(rssEsLink?.getAttribute('target')).toBe('_blank');
    expect(rssEsLink?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(rssEsLink?.className).toContain('min-h-11');
    expect(rssEsLink?.className).toContain('focus-visible:outline-2');

    expect(jsonEsLink).not.toBeNull();
    expect(jsonEsLink?.getAttribute('hreflang')).toBe('es');
    expect(jsonEsLink?.getAttribute('aria-label')).toBe(
      'JSON (ES), subscribe via Spanish JSON Feed',
    );
    expect(jsonEsLink?.getAttribute('target')).toBe('_blank');
    expect(jsonEsLink?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(jsonEsLink?.className).toContain('min-h-11');
    expect(jsonEsLink?.className).toContain('focus-visible:outline-2');

    // Every feed menu item's accessible name must contain its visible label text (WCAG 2.5.3)
    const menuItems = Array.from(
      menu?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]') ?? [],
    );
    expect(menuItems.length).toBe(4);
    for (const item of menuItems) {
      const visibleText = item.textContent?.trim() ?? '';
      const ariaLabel = item.getAttribute('aria-label') ?? '';
      expect(visibleText.length).toBeGreaterThan(0);
      expect(ariaLabel.toLowerCase()).toContain(visibleText.toLowerCase());
    }
  });

  it('moves keyboard focus into the Feeds menu after render and supports vertical roving navigation', async () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('[data-testid="blog-feeds-trigger"]')!;

    // Activating the trigger (Enter/Space/click) opens the menu and focuses the first item after render
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const menu = el.querySelector<HTMLElement>('#blog-feeds-menu[role="menu"]')!;
    expect(menu).not.toBeNull();
    const items = Array.from(menu.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]'));
    expect(items.length).toBe(4);
    expect(document.activeElement).toBe(items[0]);
    expect(items[0].getAttribute('tabindex')).toBe('0');
    expect(items[1].getAttribute('tabindex')).toBe('-1');
    expect(items[2].getAttribute('tabindex')).toBe('-1');
    expect(items[3].getAttribute('tabindex')).toBe('-1');

    // ArrowDown moves focus and roving tabindex to the next item
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    expect(items[0].getAttribute('tabindex')).toBe('-1');
    expect(items[1].getAttribute('tabindex')).toBe('0');

    // End jumps to the last item
    items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(document.activeElement).toBe(items[3]);
    expect(items[3].getAttribute('tabindex')).toBe('0');
    expect(items[1].getAttribute('tabindex')).toBe('-1');

    // Home jumps back to the first item
    items[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
    expect(items[0].getAttribute('tabindex')).toBe('0');
    expect(items[3].getAttribute('tabindex')).toBe('-1');

    // ArrowUp wraps to the last item
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(items[3]);
    expect(items[3].getAttribute('tabindex')).toBe('0');

    // Escape dismisses the menu and restores focus to the trigger
    items[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelector('#blog-feeds-menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Opening via ArrowUp from the trigger focuses the last item after render
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    const reopenedItems = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('#blog-feeds-menu [role="menuitem"]'),
    );
    expect(reopenedItems.length).toBe(4);
    expect(document.activeElement).toBe(reopenedItems[3]);
    expect(reopenedItems[3].getAttribute('tabindex')).toBe('0');
    expect(reopenedItems[0].getAttribute('tabindex')).toBe('-1');

    // Escape restores focus to trigger again
    reopenedItems[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger);

    // Opening via ArrowDown from the trigger focuses the first item after render
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();

    const arrowDownItems = Array.from(
      el.querySelectorAll<HTMLAnchorElement>('#blog-feeds-menu [role="menuitem"]'),
    );
    expect(document.activeElement).toBe(arrowDownItems[0]);
    expect(arrowDownItems[0].getAttribute('tabindex')).toBe('0');
  });

  it('does not move focus when the Feeds menu closes before the next render completes', async () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('[data-testid="blog-feeds-trigger"]')!;
    trigger.focus();

    // Open and immediately toggle closed before change detection renders the menu
    trigger.click();
    trigger.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('#blog-feeds-menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('dismisses the Feeds popover on Escape, outside click, and route navigation', async () => {
    const router = TestBed.inject(Router);
    await router.navigate(['/blog']);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('[data-testid="blog-feeds-trigger"]')!;

    // Open via ArrowDown and dismiss with Escape (restoring focus to trigger)
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    await Promise.resolve();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('#blog-feeds-menu')).not.toBeNull();

    const focusSpy = vi.spyOn(trigger, 'focus');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('#blog-feeds-menu')).toBeNull();
    expect(focusSpy).toHaveBeenCalled();

    // Open and dismiss with outside click
    trigger.click();
    fixture.detectChanges();
    expect(el.querySelector('#blog-feeds-menu')).not.toBeNull();

    document.body.click();
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('#blog-feeds-menu')).toBeNull();

    // Open and dismiss on route navigation
    trigger.click();
    fixture.detectChanges();
    expect(el.querySelector('#blog-feeds-menu')).not.toBeNull();

    await router.navigate(['/blog'], { queryParams: { lang: 'es' } });
    fixture.detectChanges();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('#blog-feeds-menu')).toBeNull();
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

  it('renders a single-row mobile scroll strip with shrink-0 chips and desktop wrap fallback', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const strip = el.querySelector<HTMLElement>(
      '[role="group"][aria-label="Filter articles by topic"]',
    );
    expect(strip).not.toBeNull();
    expect(strip?.className).toContain('flex-nowrap');
    expect(strip?.className).toContain('overflow-x-auto');
    expect(strip?.className).toContain('no-scrollbar');
    expect(strip?.className).toContain('sm:flex-wrap');
    expect(strip?.className).toContain('sm:overflow-visible');

    const chips = Array.from(
      strip?.querySelectorAll<HTMLButtonElement>('button[data-topic]') ?? [],
    );
    expect(chips.length).toBe(BLOG_TOPICS.length);
    for (const chip of chips) {
      expect(chip.className).toContain('shrink-0');
    }
  });

  it('toggles mobile-only edge fade overlays based on horizontal scroll position', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const strip = el.querySelector<HTMLElement>(
      '[role="group"][aria-label="Filter articles by topic"]',
    )!;

    Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 1200 });
    Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 358 });
    Object.defineProperty(strip, 'scrollLeft', { configurable: true, writable: true, value: 0 });

    strip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(el.querySelector('[data-scroll-fade="left"]')).toBeNull();
    const rightFade = el.querySelector<HTMLElement>('[data-scroll-fade="right"]');
    expect(rightFade).not.toBeNull();
    expect(rightFade?.className).toContain('pointer-events-none');
    expect(rightFade?.className).toContain('sm:hidden');
    expect(rightFade?.className).toContain('from-base-100');

    // Mid-scroll shows both left and right edge fades
    strip.scrollLeft = 240;
    strip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    const leftFade = el.querySelector<HTMLElement>('[data-scroll-fade="left"]');
    expect(leftFade).not.toBeNull();
    expect(leftFade?.className).toContain('pointer-events-none');
    expect(leftFade?.className).toContain('sm:hidden');
    expect(el.querySelector('[data-scroll-fade="right"]')).not.toBeNull();

    // At the far right end, only the left edge fade remains
    strip.scrollLeft = 842;
    strip.dispatchEvent(new Event('scroll'));
    await flushFrame();
    fixture.detectChanges();

    expect(el.querySelector('[data-scroll-fade="left"]')).not.toBeNull();
    expect(el.querySelector('[data-scroll-fade="right"]')).toBeNull();
  });

  it('scrolls the active chip into view on click and keyboard navigation', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const chips = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[role="group"] button[data-topic]'),
    );
    const scrollSpies = chips.map((chip) => {
      const spy = vi.fn();
      chip.scrollIntoView = spy;
      return spy;
    });

    // Click a chip
    const yjsIndex = chips.findIndex((c) => c.getAttribute('data-topic') === 'yjs');
    expect(yjsIndex).toBeGreaterThan(0);
    chips[yjsIndex].click();
    fixture.detectChanges();

    expect(scrollSpies[yjsIndex]).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'nearest', inline: 'nearest' }),
    );

    // Press End key to jump to the last chip
    const lastIndex = chips.length - 1;
    chips[yjsIndex].focus();
    chips[yjsIndex].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    fixture.detectChanges();

    expect(chips[lastIndex].getAttribute('aria-pressed')).toBe('true');
    expect(scrollSpies[lastIndex]).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'nearest', inline: 'nearest' }),
    );
  });

  it('highlights and scrolls the deep-linked ?topic=yjs chip into view on initial render', async () => {
    const queryParamMap = convertToParamMap({ topic: 'yjs' });
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap },
        queryParamMap: of(queryParamMap),
      },
    });

    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoViewSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      const fixture = TestBed.createComponent(BlogComponent);
      fixture.detectChanges();
      await fixture.whenStable();

      const el = fixture.nativeElement as HTMLElement;
      const yjsBtn = el.querySelector<HTMLButtonElement>('[role="group"] button[data-topic="yjs"]');
      expect(yjsBtn).not.toBeNull();
      expect(yjsBtn?.getAttribute('aria-pressed')).toBe('true');
      expect(scrollIntoViewSpy).toHaveBeenCalledWith(
        expect.objectContaining({ block: 'nearest', inline: 'nearest' }),
      );
      expect(scrollIntoViewSpy.mock.instances).toContain(yjsBtn);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it('filters by language chip (All, EN, ES), syncs ?lang query param, and announces changes', async () => {
    const router = TestBed.inject(Router);
    await router.navigate(['/blog']);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const langGroup = el.querySelector<HTMLElement>(
      '[role="group"][aria-label="Filter articles by language"]',
    );
    expect(langGroup).not.toBeNull();

    const esBtn = langGroup?.querySelector<HTMLButtonElement>('button[data-lang="es"]');
    const enBtn = langGroup?.querySelector<HTMLButtonElement>('button[data-lang="en"]');
    const allBtn = langGroup?.querySelector<HTMLButtonElement>('button[data-lang="all"]');
    expect(esBtn).not.toBeNull();
    expect(enBtn).not.toBeNull();
    expect(allBtn).not.toBeNull();

    const expectedEsCount = BLOG_POSTS.filter((p) => p.lang === 'es').length;
    const expectedEnCount = BLOG_POSTS.filter((p) => (p.lang ?? 'en') === 'en').length;
    expect(expectedEsCount).toBeGreaterThanOrEqual(3);

    esBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(esBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelectorAll('article').length).toBe(expectedEsCount);
    expect(el.querySelectorAll('article[data-featured="true"]').length).toBe(0);
    expect(router.url).toBe('/es/blog');
    expect(router.url).not.toContain('lang=es');
    expect(announceMock).toHaveBeenCalledWith(
      expect.stringContaining(`Filtrado por Español (ES). Mostrando ${expectedEsCount}`),
    );

    enBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(enBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelectorAll('article').length).toBe(expectedEnCount);
    expect(router.url).toBe('/blog?lang=en');
  });

  it('activates ES filter on ?lang=es deep link and combines language, topic, search, and clearFilters', async () => {
    const queryParamMap = convertToParamMap({ lang: 'es' });
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap },
        queryParamMap: of(queryParamMap),
      },
    });

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const esBtn = el.querySelector<HTMLButtonElement>('button[data-lang="es"]');
    expect(esBtn?.getAttribute('aria-pressed')).toBe('true');

    const expectedEsCount = BLOG_POSTS.filter((p) => p.lang === 'es').length;
    expect(el.querySelectorAll('article').length).toBe(expectedEsCount);

    // Combine with topic filter
    const coreBtn = el.querySelector<HTMLButtonElement>('[role="group"] button[data-topic="core"]');
    coreBtn?.click();
    fixture.detectChanges();

    const expectedEsCoreCount = BLOG_POSTS.filter(
      (p) => p.lang === 'es' && p.tags.some((t) => t.toLowerCase() === 'core'),
    ).length;
    expect(el.querySelectorAll('article').length).toBe(expectedEsCoreCount);

    // Combine with search query that matches nothing, then clear search/topic filters while keeping ES active
    const input = el.querySelector<HTMLInputElement>('#blog-article-search')!;
    input.value = 'xyznomatch';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.querySelectorAll('article').length).toBe(0);
    expect(el.textContent).toContain(`para explorar los ${expectedEsCount} artículos`);
    const clearBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.textContent?.trim() === 'Limpiar filtros',
    );
    clearBtn?.click();
    fixture.detectChanges();

    expect(el.querySelectorAll('article').length).toBe(expectedEsCount);
    expect(
      el.querySelector<HTMLButtonElement>('button[data-lang="es"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(announceMock).toHaveBeenCalledWith(
      `Filtros limpiados. Mostrando los ${expectedEsCount} artículos.`,
    );

    // Explicit language switching via segmented control still returns to all articles
    const allLangBtn = el.querySelector<HTMLButtonElement>('button[data-lang="all"]');
    allLangBtn?.click();
    fixture.detectChanges();

    expect(el.querySelectorAll('article').length).toBe(BLOG_POSTS.length);
    expect(allLangBtn?.getAttribute('aria-pressed')).toBe('true');
  });

  it('sets lang="es" on Spanish post card titles and excerpts while keeping English cards unannotated', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const cards = Array.from(el.querySelectorAll('article'));
    expect(cards.length).toBe(BLOG_POSTS.length);

    let spanishCardCount = 0;
    let englishCardCount = 0;

    cards.forEach((card, index) => {
      const post = BLOG_POSTS[index];
      const heading = card.querySelector('h2');
      const excerpt = card.querySelector('p');

      if (post.lang === 'es') {
        spanishCardCount++;
        expect(heading?.getAttribute('lang')).toBe('es');
        expect(excerpt?.getAttribute('lang')).toBe('es');
      } else {
        englishCardCount++;
        expect(heading?.getAttribute('lang')).toBeNull();
        expect(excerpt?.getAttribute('lang')).toBeNull();
      }
    });

    const expectedSpanishCount = BLOG_POSTS.filter((p) => p.lang === 'es').length;
    expect(spanishCardCount).toBe(expectedSpanishCount);
    expect(spanishCardCount).toBeGreaterThan(0);
    expect(englishCardCount).toBeGreaterThan(0);
  });

  it('renders distinct segmented language labels (All languages, EN, ES) and an All topics rail', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const langGroup = el.querySelector<HTMLElement>('[data-testid="language-segmented-control"]');
    expect(langGroup).not.toBeNull();
    expect(langGroup?.getAttribute('role')).toBe('group');
    expect(langGroup?.getAttribute('aria-label')).toBe('Filter articles by language');

    const langLabels = Array.from(
      langGroup?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    ).map((btn) => btn.textContent?.trim());
    expect(langLabels).toEqual(['All languages', 'EN', 'ES']);

    const firstTopic = el.querySelector<HTMLButtonElement>(
      '[role="group"][aria-label="Filter articles by topic"] button[data-topic="all"]',
    );
    const firstTopicSpans = Array.from(firstTopic?.querySelectorAll('span') ?? []).map((span) =>
      span.textContent?.trim(),
    );
    expect(firstTopicSpans).toEqual(['All topics', String(BLOG_POSTS.length)]);
  });

  it('updates topic counts dynamically for ES and hides zero-count topics', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const esBtn = el.querySelector<HTMLButtonElement>('button[data-lang="es"]');
    esBtn?.click();
    fixture.detectChanges();

    const topicButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        '[role="group"][aria-label="Filtrar artículos por tema"] button[data-topic]',
      ),
    );
    const topicMap = new Map(
      topicButtons.map((btn) => {
        const spans = Array.from(btn.querySelectorAll('span')).map((s) => s.textContent?.trim());
        return [btn.getAttribute('data-topic') ?? '', spans.join(' ')];
      }),
    );

    const esPosts = BLOG_POSTS.filter((p) => p.lang === 'es');
    const expectedEsCount = esPosts.length;
    const expectedEsTopics = BLOG_TOPICS.filter(
      (topic) =>
        topic.value !== 'all' &&
        esPosts.some((p) => p.tags.some((t) => t.toLowerCase() === topic.value)),
    );
    const expectedZeroCountTopics = BLOG_TOPICS.filter(
      (topic) =>
        topic.value !== 'all' &&
        !esPosts.some((p) => p.tags.some((t) => t.toLowerCase() === topic.value)),
    );
    expect(topicMap.get('all')).toBe(`Todos los temas ${expectedEsCount}`);
    expect(topicButtons.length).toBe(1 + expectedEsTopics.length);
    expect(expectedZeroCountTopics.length).toBeGreaterThan(0);
    for (const zeroTopic of expectedZeroCountTopics) {
      expect(topicMap.has(zeroTopic.value)).toBe(false);
    }

    // Every remaining Spanish topic returns matching articles when clicked
    for (const btn of topicButtons) {
      const value = btn.getAttribute('data-topic')!;
      if (value === 'all') continue;
      btn.click();
      fixture.detectChanges();
      const expected = BLOG_POSTS.filter(
        (p) => p.lang === 'es' && p.tags.some((t) => t.toLowerCase() === value),
      ).length;
      expect(expected).toBeGreaterThan(0);
      expect(btn.textContent).toContain(String(expected));
      expect(el.querySelectorAll('article').length).toBe(expected);
    }
  });

  it('resets unavailable selectedTopic to all and syncs URL when switching to ES', async () => {
    const router = TestBed.inject(Router);
    await router.navigate(['/blog']);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const esPosts = BLOG_POSTS.filter((p) => p.lang === 'es');
    const enOnlyTopic = BLOG_TOPICS.find(
      (topic) =>
        topic.value !== 'all' &&
        !esPosts.some((p) => p.tags.some((t) => t.toLowerCase() === topic.value)),
    );
    expect(enOnlyTopic).toBeDefined();
    const enOnlyTopicValue = enOnlyTopic!.value;
    const enOnlyTopicBtn = el.querySelector<HTMLButtonElement>(
      `[role="group"] button[data-topic="${enOnlyTopicValue}"]`,
    );
    expect(enOnlyTopicBtn).not.toBeNull();
    enOnlyTopicBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(router.url).toContain(`topic=${enOnlyTopicValue}`);

    announceMock.mockClear();
    const esBtn = el.querySelector<HTMLButtonElement>('button[data-lang="es"]');
    esBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.selectedTopic()).toBe('all');
    expect(router.url).toBe('/es/blog');
    expect(router.url).not.toContain('topic=');
    expect(router.url).not.toContain('lang=');
    expect(el.querySelectorAll('article').length).toBe(esPosts.length);
    expect(announceMock).toHaveBeenCalledWith(
      expect.stringContaining(
        `Filtrado por Español (ES). Tema restablecido a Todos los temas. Mostrando ${esPosts.length}`,
      ),
    );
  });

  it('renders mobile topic scroll arrow buttons, keeps them mounted with aria-disabled at edges, and retains focus', async () => {
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const fixture = TestBed.createComponent(BlogComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      fixture.detectChanges();

      const strip = el.querySelector<HTMLElement>(
        '[role="group"][aria-label="Filter articles by topic"]',
      )!;

      Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 1200 });
      Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 358 });
      Object.defineProperty(strip, 'scrollLeft', { configurable: true, writable: true, value: 0 });

      const scrollBySpy = vi.fn(({ left }: { left?: number }) => {
        strip.scrollLeft = Math.max(0, Math.min(842, strip.scrollLeft + (left ?? 0)));
      });
      strip.scrollBy = scrollBySpy as unknown as typeof strip.scrollBy;

      strip.dispatchEvent(new Event('scroll'));
      await flushFrame();
      fixture.detectChanges();

      // At start edge: both arrows are mounted, left is aria-disabled, left fade is hidden
      const leftArrow = el.querySelector<HTMLButtonElement>('[data-scroll-arrow="left"]')!;
      const rightArrow = el.querySelector<HTMLButtonElement>('[data-scroll-arrow="right"]')!;
      const trackWrapper = strip.parentElement!;
      const outerRow = trackWrapper.parentElement!;

      expect(leftArrow).not.toBeNull();
      expect(leftArrow.getAttribute('aria-label')).toBe('Scroll topics left');
      expect(leftArrow.getAttribute('aria-disabled')).toBe('true');
      expect(leftArrow.disabled).toBe(false);
      expect(leftArrow.className).toContain('min-w-11');
      expect(leftArrow.className).toContain('min-h-11');
      expect(leftArrow.className).toContain('shrink-0');
      expect(leftArrow.className).not.toContain('absolute');
      expect(el.querySelector('[data-scroll-fade="left"]')).toBeNull();

      expect(rightArrow).not.toBeNull();
      expect(rightArrow.getAttribute('aria-label')).toBe('Scroll topics right');
      expect(rightArrow.getAttribute('aria-disabled')).toBeNull();
      expect(rightArrow.disabled).toBe(false);
      expect(rightArrow.className).toContain('min-w-11');
      expect(rightArrow.className).toContain('min-h-11');
      expect(rightArrow.className).toContain('shrink-0');
      expect(rightArrow.className).toContain('sm:hidden');
      expect(rightArrow.className).not.toContain('absolute');
      expect(el.querySelector('[data-scroll-fade="right"]')).not.toBeNull();

      // Both scroll arrows sit outside the #topicChipStrip wrapper in left-track-right DOM order
      expect(trackWrapper.contains(leftArrow)).toBe(false);
      expect(trackWrapper.contains(rightArrow)).toBe(false);
      expect(Array.from(outerRow.children)).toEqual([leftArrow, trackWrapper, rightArrow]);
      expect(trackWrapper.contains(el.querySelector('[data-scroll-fade="right"]'))).toBe(true);

      // Clicking aria-disabled left arrow is guarded and keeps focus
      leftArrow.focus();
      expect(document.activeElement).toBe(leftArrow);
      const disabledLeftEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      leftArrow.dispatchEvent(disabledLeftEvent);
      fixture.detectChanges();
      expect(disabledLeftEvent.defaultPrevented).toBe(true);
      expect(scrollBySpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(leftArrow);

      // Clicking right arrow scrolls and enables left arrow
      rightArrow.focus();
      rightArrow.click();
      fixture.detectChanges();

      expect(scrollBySpy).toHaveBeenCalledWith(
        expect.objectContaining({ left: expect.any(Number), behavior: 'smooth' }),
      );
      expect(strip.scrollLeft).toBeGreaterThan(0);
      expect(leftArrow.getAttribute('aria-disabled')).toBeNull();

      // Scroll all the way to the right edge while focused on rightArrow -> stays mounted & focused
      while (rightArrow.getAttribute('aria-disabled') !== 'true') {
        rightArrow.click();
        fixture.detectChanges();
      }
      expect(el.querySelector('[data-scroll-arrow="right"]')).toBe(rightArrow);
      expect(rightArrow.getAttribute('aria-disabled')).toBe('true');
      expect(rightArrow.disabled).toBe(false);
      expect(el.querySelector('[data-scroll-fade="right"]')).toBeNull();
      expect(document.activeElement).toBe(rightArrow);

      // Clicking aria-disabled right arrow does not call scrollBy
      scrollBySpy.mockClear();
      const disabledRightEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
      rightArrow.dispatchEvent(disabledRightEvent);
      fixture.detectChanges();
      expect(disabledRightEvent.defaultPrevented).toBe(true);
      expect(scrollBySpy).not.toHaveBeenCalled();

      // Scroll back left
      const scrollBeforeLeft = strip.scrollLeft;
      leftArrow.click();
      fixture.detectChanges();
      expect(strip.scrollLeft).toBeLessThan(scrollBeforeLeft);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('resets an unavailable Spanish topic on initial load, preserves lang/q, and keeps tabindex=0 on All topics', () => {
    const esPosts = BLOG_POSTS.filter((p) => p.lang === 'es');
    const unavailableEsTopic = BLOG_TOPICS.find(
      (topic) =>
        topic.value !== 'all' &&
        !esPosts.some((p) => p.tags.some((t) => t.toLowerCase() === topic.value)),
    )?.value;
    expect(unavailableEsTopic).toBeDefined();
    if (!unavailableEsTopic) return;

    const queryParamMap = convertToParamMap({
      lang: 'es',
      topic: unavailableEsTopic,
      q: 'angular',
    });
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap },
        queryParamMap: of(queryParamMap),
      },
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const topicButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        '[role="group"][aria-label="Filtrar artículos por tema"] button[data-topic]',
      ),
    );
    const allChip = topicButtons.find((btn) => btn.getAttribute('data-topic') === 'all');
    const tabbableChips = topicButtons.filter((btn) => btn.getAttribute('tabindex') === '0');

    expect(fixture.componentInstance.selectedLanguage()).toBe('es');
    expect(fixture.componentInstance.selectedTopic()).toBe('all');
    expect(fixture.componentInstance.searchQuery()).toBe('angular');
    expect(allChip?.getAttribute('aria-pressed')).toBe('true');
    expect(allChip?.getAttribute('tabindex')).toBe('0');
    expect(tabbableChips.length).toBe(1);

    const expectedCount = BLOG_POSTS.filter(
      (p) =>
        p.lang === 'es' &&
        (p.title.toLowerCase().includes('angular') ||
          p.excerpt.toLowerCase().includes('angular') ||
          p.tags.some((t) => t.toLowerCase().includes('angular'))),
    ).length;
    expect(expectedCount).toBeGreaterThan(0);
    expect(el.querySelectorAll('article').length).toBe(expectedCount);

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: { q: 'angular', topic: null, lang: 'es' },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );
  });

  it('cross-validates queryParamMap navigation to an unavailable Spanish topic without causing a navigation loop', () => {
    const esPosts = BLOG_POSTS.filter((p) => p.lang === 'es');
    const unavailableEsTopic = BLOG_TOPICS.find(
      (topic) =>
        topic.value !== 'all' &&
        !esPosts.some((p) => p.tags.some((t) => t.toLowerCase() === topic.value)),
    )?.value;
    expect(unavailableEsTopic).toBeDefined();
    if (!unavailableEsTopic) return;

    const queryParamMap$ = new BehaviorSubject(convertToParamMap({ lang: 'es', topic: 'signals' }));
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap: queryParamMap$.value },
        queryParamMap: queryParamMap$.asObservable(),
      },
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedTopic()).toBe('signals');
    expect(navigateSpy).not.toHaveBeenCalled();

    // Navigate to an unavailable Spanish topic
    queryParamMap$.next(convertToParamMap({ lang: 'es', topic: unavailableEsTopic }));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const topicButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        '[role="group"][aria-label="Filtrar artículos por tema"] button[data-topic]',
      ),
    );
    const allChip = topicButtons.find((btn) => btn.getAttribute('data-topic') === 'all');
    const tabbableChips = topicButtons.filter((btn) => btn.getAttribute('tabindex') === '0');

    expect(fixture.componentInstance.selectedLanguage()).toBe('es');
    expect(fixture.componentInstance.selectedTopic()).toBe('all');
    expect(allChip?.getAttribute('aria-pressed')).toBe('true');
    expect(allChip?.getAttribute('tabindex')).toBe('0');
    expect(tabbableChips.length).toBe(1);
    expect(el.querySelectorAll('article').length).toBe(
      BLOG_POSTS.filter((p) => p.lang === 'es').length,
    );
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: { q: null, topic: null, lang: 'es' },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    // Emit the normalized URL params (topic dropped) and confirm no further navigation occurs
    navigateSpy.mockClear();
    queryParamMap$.next(convertToParamMap({ lang: 'es' }));
    fixture.detectChanges();

    expect(navigateSpy).not.toHaveBeenCalled();
    expect(fixture.componentInstance.selectedTopic()).toBe('all');
  });

  it('preserves compatible ?lang=es&topic=signals deep links without rewriting the URL', () => {
    const queryParamMap = convertToParamMap({ lang: 'es', topic: 'signals' });
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap },
        queryParamMap: of(queryParamMap),
      },
    });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const topicButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        '[role="group"][aria-label="Filtrar artículos por tema"] button[data-topic]',
      ),
    );
    const signalsChip = topicButtons.find((btn) => btn.getAttribute('data-topic') === 'signals');
    const allChip = topicButtons.find((btn) => btn.getAttribute('data-topic') === 'all');
    const tabbableChips = topicButtons.filter((btn) => btn.getAttribute('tabindex') === '0');

    const expectedCount = BLOG_POSTS.filter(
      (p) => p.lang === 'es' && p.tags.some((t) => t.toLowerCase() === 'signals'),
    ).length;

    expect(expectedCount).toBeGreaterThan(0);
    expect(fixture.componentInstance.selectedLanguage()).toBe('es');
    expect(fixture.componentInstance.selectedTopic()).toBe('signals');
    expect(el.querySelectorAll('article').length).toBe(expectedCount);
    expect(signalsChip?.getAttribute('aria-pressed')).toBe('true');
    expect(signalsChip?.getAttribute('tabindex')).toBe('0');
    expect(allChip?.getAttribute('tabindex')).toBe('-1');
    expect(tabbableChips.length).toBe(1);
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('keeps tabindex=0 on All topics as a roving-focus fallback if selectedTopic is absent from topics()', () => {
    const esPosts = BLOG_POSTS.filter((p) => p.lang === 'es');
    const unavailableEsTopic = BLOG_TOPICS.find(
      (topic) =>
        topic.value !== 'all' &&
        !esPosts.some((p) => p.tags.some((t) => t.toLowerCase() === topic.value)),
    )?.value;
    expect(unavailableEsTopic).toBeDefined();
    if (!unavailableEsTopic) return;

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    fixture.componentInstance.selectedLanguage.set('es');
    fixture.componentInstance.selectedTopic.set(unavailableEsTopic);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const topicButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>(
        '[role="group"][aria-label="Filtrar artículos por tema"] button[data-topic]',
      ),
    );
    const allChip = topicButtons.find((btn) => btn.getAttribute('data-topic') === 'all');
    const tabbableChips = topicButtons.filter((btn) => btn.getAttribute('tabindex') === '0');

    expect(fixture.componentInstance.focusableTopic()).toBe('all');
    expect(allChip?.getAttribute('tabindex')).toBe('0');
    expect(tabbableChips.length).toBe(1);
  });

  it('localizes UI copy, ARIA labels, feed menu, empty state, and live announcements when ?lang=es is active', () => {
    const queryParamMap = convertToParamMap({ lang: 'es' });
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap },
        queryParamMap: of(queryParamMap),
      },
    });

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const expectedEsCount = BLOG_POSTS.filter((p) => p.lang === 'es').length;

    expect(el.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Artículos e Ingeniería',
    );
    expect(el.querySelector('header p')?.textContent).toContain(
      'Análisis en profundidad sobre arquitectura Angular',
    );

    // Feed menu ARIA and Spanish labels
    const feedNav = el.querySelector('nav[aria-label="Feeds de sindicación del blog"]');
    expect(feedNav).not.toBeNull();
    const trigger = feedNav?.querySelector<HTMLButtonElement>('[data-testid="blog-feeds-trigger"]');
    trigger?.click();
    fixture.detectChanges();

    const menu = feedNav?.querySelector<HTMLElement>('#blog-feeds-menu[role="menu"]');
    expect(menu?.getAttribute('aria-label')).toBe('Feeds de sindicación del blog');
    expect(menu?.querySelector('a[href="rss-es.xml"]')?.getAttribute('aria-label')).toBe(
      'Feed RSS (ES), suscribirse al feed RSS en español',
    );
    expect(menu?.querySelector('a[href="feed-es.json"]')?.getAttribute('aria-label')).toBe(
      'Feed JSON (ES), suscribirse al feed JSON en español',
    );

    // Discovery toolbar ARIA labels, placeholders, and segmented controls
    expect(el.querySelector('section[aria-label="Filtrar artículos"]')).not.toBeNull();
    const searchInput = el.querySelector<HTMLInputElement>('#blog-article-search');
    expect(searchInput?.getAttribute('placeholder')).toBe(
      'Filtrar artículos por título, etiqueta o paquete...',
    );
    const langGroup = el.querySelector<HTMLElement>('[data-testid="language-segmented-control"]');
    expect(langGroup?.getAttribute('aria-label')).toBe('Filtrar artículos por idioma');
    expect(
      langGroup?.querySelector<HTMLButtonElement>('button[data-lang="all"]')?.textContent?.trim(),
    ).toBe('Todos los idiomas');
    expect(el.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      `Mostrando ${expectedEsCount} artículos`,
    );

    // Card footer copy
    const firstCard = el.querySelector('article');
    expect(firstCard?.textContent).toMatch(/\d+\s+min de lectura/);
    expect(firstCard?.textContent).toContain('Leer artículo');

    // Topic announcement in Spanish
    const coreBtn = el.querySelector<HTMLButtonElement>(
      '[role="group"][aria-label="Filtrar artículos por tema"] button[data-topic="core"]',
    );
    coreBtn?.click();
    fixture.detectChanges();
    const expectedEsCoreCount = BLOG_POSTS.filter(
      (p) => p.lang === 'es' && p.tags.some((t) => t.toLowerCase() === 'core'),
    ).length;
    expect(announceMock).toHaveBeenCalledWith(
      `Filtrado por core. Mostrando ${expectedEsCoreCount} ${expectedEsCoreCount === 1 ? 'artículo' : 'artículos'}.`,
    );

    // Empty state in Spanish
    if (searchInput) {
      searchInput.value = 'xyznomatch123';
      searchInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    expect(el.querySelector('section[aria-label="No hay artículos que coincidan"]')).not.toBeNull();
    expect(el.textContent).toContain('No hay artículos que coincidan');
    expect(el.textContent).toContain('Limpiar filtros');
  });

  it('reactively switches <html lang> and og:locale between es_ES and en_US when toggling language or clearing filters', async () => {
    const router = TestBed.inject(Router);
    await router.navigate(['/blog']);

    const doc = TestBed.inject(DOCUMENT);
    const meta = TestBed.inject(Meta);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    // Default English metadata
    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(meta.getTag('property="og:locale"')?.content).toBe('en_US');
    expect(doc.title).toContain('Technical Insights & Engineering');

    const el = fixture.nativeElement as HTMLElement;
    const esBtn = el.querySelector<HTMLButtonElement>('button[data-lang="es"]');
    const enBtn = el.querySelector<HTMLButtonElement>('button[data-lang="en"]');

    // Switch to ES -> immediately updates <html lang="es"> and og:locale="es_ES"
    esBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(doc.documentElement.getAttribute('lang')).toBe('es');
    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');
    expect(doc.title).toContain('Artículos Técnicos e Ingeniería');

    // Switch to EN -> immediately restores <html lang="en"> and og:locale="en_US"
    enBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(meta.getTag('property="og:locale"')?.content).toBe('en_US');

    // Switch back to ES, trigger empty state, and clear filters -> preserves Spanish locale and /es/blog URL
    esBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(doc.documentElement.getAttribute('lang')).toBe('es');
    expect(router.url).toBe('/es/blog');

    const input = el.querySelector<HTMLInputElement>('#blog-article-search')!;
    input.value = 'xyznomatch123';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(router.url).toBe('/es/blog?q=xyznomatch123');

    const clearBtn = Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.textContent?.trim() === 'Limpiar filtros',
    );
    clearBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const expectedEsCount = BLOG_POSTS.filter((p) => p.lang === 'es').length;
    expect(router.url).toBe('/es/blog');
    expect(el.querySelectorAll('article').length).toBe(expectedEsCount);
    expect(doc.documentElement.getAttribute('lang')).toBe('es');
    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');

    // Explicitly switching back to All languages restores English locale
    const allLangBtn = el.querySelector<HTMLButtonElement>('button[data-lang="all"]');
    allLangBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(router.url).toBe('/blog');
    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(meta.getTag('property="og:locale"')?.content).toBe('en_US');
  });

  it('defaults to Spanish on /es/blog via route data, emits og-card-es.png, canonical /es/blog, and symmetric hreflang alternates', async () => {
    const queryParamMap = convertToParamMap({});
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap, data: { defaultLang: 'es' } },
        queryParamMap: of(queryParamMap),
      },
    });

    const router = TestBed.inject(Router);
    await router.navigate(['/es/blog']);

    const doc = TestBed.inject(DOCUMENT);
    const meta = TestBed.inject(Meta);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const expectedEsCount = BLOG_POSTS.filter((p) => p.lang === 'es').length;
    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.selectedLanguage()).toBe('es');
    expect(fixture.componentInstance.isUnfiltered()).toBe(true);
    expect(el.querySelectorAll('article').length).toBe(expectedEsCount);
    const featuredArticles = el.querySelectorAll('article[data-featured="true"]');
    expect(featuredArticles.length).toBe(1);
    expect(featuredArticles[0]?.textContent).toContain('Último lanzamiento y destacado');
    expect(doc.documentElement.getAttribute('lang')).toBe('es');
    expect(meta.getTag('property="og:locale"')?.content).toBe('es_ES');
    expect(meta.getTag('property="og:url"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/es/blog',
    );
    expect(meta.getTag('property="og:image"')?.content).toBe(
      'https://gaspar1992.github.io/angular-helpers/og-card-es.png',
    );
    expect(meta.getTag('property="og:image:width"')?.content).toBe('1200');
    expect(meta.getTag('property="og:image:height"')?.content).toBe('627');
    expect(meta.getTag('property="og:image:alt"')?.content).toContain('Angular Helpers');
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://gaspar1992.github.io/angular-helpers/es/blog',
    );

    const alternates = Array.from(
      doc.head.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]'),
    ).map((el) => ({
      hreflang: el.getAttribute('hreflang'),
      href: el.getAttribute('href'),
    }));
    expect(alternates).toEqual([
      { hreflang: 'en', href: 'https://gaspar1992.github.io/angular-helpers/blog' },
      { hreflang: 'es', href: 'https://gaspar1992.github.io/angular-helpers/es/blog' },
      { hreflang: 'x-default', href: 'https://gaspar1992.github.io/angular-helpers/blog' },
    ]);

    // Topic filter hides the featured card, and clearFilters restores it
    const signalsBtn = el.querySelector<HTMLButtonElement>(
      '[role="group"] button[data-topic="signals"]',
    );
    signalsBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(router.url).toBe('/es/blog?topic=signals');
    expect(fixture.componentInstance.isUnfiltered()).toBe(false);
    expect(el.querySelectorAll('article[data-featured="true"]').length).toBe(0);

    // Search filter also hides the featured card, and clearFilters restores it
    const searchInput = el.querySelector<HTMLInputElement>('input[type="search"]');
    expect(searchInput).not.toBeNull();
    if (searchInput) {
      searchInput.value = 'Angular';
      searchInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.isUnfiltered()).toBe(false);
    expect(el.querySelectorAll('article[data-featured="true"]').length).toBe(0);

    // Trigger clearFilters and verify featured card + Spanish badge return
    (fixture.componentInstance as unknown as { clearFilters: () => void }).clearFilters();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.selectedLanguage()).toBe('es');
    expect(fixture.componentInstance.isUnfiltered()).toBe(true);
    const restoredFeatured = el.querySelectorAll('article[data-featured="true"]');
    expect(restoredFeatured.length).toBe(1);
    expect(restoredFeatured[0]?.textContent).toContain('Último lanzamiento y destacado');

    // Switching from /es/blog to All preserves search/topic and navigates to /blog
    signalsBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(router.url).toBe('/es/blog?topic=signals');

    const allBtn = el.querySelector<HTMLButtonElement>('button[data-lang="all"]');
    allBtn?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(router.url).toBe('/blog?topic=signals');
  });

  it('preserves global focus-visible outline on #blog-article-search without outline-none or low-contrast ring', () => {
    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('#blog-article-search');
    expect(input).not.toBeNull();

    const classes = input!.className.split(/\s+/);
    expect(classes).not.toContain('focus:outline-none');
    expect(classes).not.toContain('focus:ring-2');
    expect(classes).not.toContain('focus:ring-primary/20');
    expect(classes).toContain('focus:border-primary');
  });

  it('suppresses the featured card on direct /es/blog?topic=... visits until filters are cleared', async () => {
    const queryParamMap = convertToParamMap({ topic: 'signals' });
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap, data: { defaultLang: 'es' } },
        queryParamMap: of(queryParamMap),
      },
    });

    const router = TestBed.inject(Router);
    await router.navigate(['/es/blog'], { queryParams: { topic: 'signals' } });

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.selectedLanguage()).toBe('es');
    expect(fixture.componentInstance.selectedTopic()).toBe('signals');
    expect(fixture.componentInstance.isUnfiltered()).toBe(false);
    expect(el.querySelectorAll('article[data-featured="true"]').length).toBe(0);
  });

  it('locks intrinsic width on the language filter and wraps toolbar controls across mobile and tablet widths', async () => {
    const queryParamMap = convertToParamMap({});
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        snapshot: { queryParamMap, data: { defaultLang: 'es' } },
        queryParamMap: of(queryParamMap),
      },
    });

    const router = TestBed.inject(Router);
    await router.navigate(['/es/blog']);

    const fixture = TestBed.createComponent(BlogComponent);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const langGroup = el.querySelector<HTMLElement>('[data-testid="language-segmented-control"]');
    expect(langGroup).not.toBeNull();
    const langGroupClasses = langGroup!.className.split(/\s+/);
    expect(langGroupClasses).toContain('inline-flex');
    expect(langGroupClasses).toContain('shrink-0');

    const langButtons = Array.from(langGroup!.querySelectorAll<HTMLButtonElement>('button'));
    expect(langButtons.map((btn) => btn.textContent?.trim())).toEqual([
      'Todos los idiomas',
      'EN',
      'ES',
    ]);
    for (const btn of langButtons) {
      expect(btn.className.split(/\s+/)).toContain('shrink-0');
    }

    const controlsWrapper = langGroup!.parentElement;
    expect(controlsWrapper).not.toBeNull();
    const controlsClasses = controlsWrapper!.className.split(/\s+/);
    expect(controlsClasses).toContain('flex');
    expect(controlsClasses).toContain('flex-wrap');
    expect(controlsClasses).toContain('items-center');
    expect(controlsClasses).toContain('justify-between');
    expect(controlsClasses).toContain('lg:justify-end');
    expect(controlsClasses).toContain('gap-y-2');
    expect(controlsClasses).not.toContain('sm:justify-end');

    const status = controlsWrapper!.querySelector<HTMLElement>('[role="status"]');
    expect(status).not.toBeNull();
    expect(status!.className.split(/\s+/)).toContain('shrink-0');
    expect(status!.className.split(/\s+/)).toContain('whitespace-nowrap');

    const toolbarRow = controlsWrapper!.parentElement;
    expect(toolbarRow).not.toBeNull();
    const toolbarClasses = toolbarRow!.className.split(/\s+/);
    expect(toolbarClasses).toContain('flex-col');
    expect(toolbarClasses).toContain('lg:flex-row');
    expect(toolbarClasses).toContain('lg:items-center');
    expect(toolbarClasses).not.toContain('sm:flex-row');
    expect(toolbarClasses).not.toContain('sm:items-center');

    const searchWrapper = el.querySelector<HTMLInputElement>('#blog-article-search')?.parentElement;
    expect(searchWrapper).not.toBeNull();
    const searchWrapperClasses = searchWrapper!.className.split(/\s+/);
    expect(searchWrapperClasses).toContain('w-full');
    expect(searchWrapperClasses).toContain('lg:max-w-md');
    expect(searchWrapperClasses).not.toContain('sm:max-w-md');
  });
});
