import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SearchModalComponent } from './search-modal.component';
import {
  SearchService,
  type SearchResult,
  type SearchStatus,
} from '../../../core/services/search.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { DocsHistoryService } from '../../../docs/services/docs-history.service';

describe('SearchModalComponent', () => {
  const isOpen = signal(true);
  const query = signal('storage');
  const searching = signal(false);
  const status = signal<SearchStatus>('ready');
  const errorMessage = signal<string | null>(null);
  const results = signal<SearchResult[]>([
    {
      type: 'docs',
      title: 'Storage',
      description: 'Worker storage package',
      url: '/docs/storage',
      icon: '💾',
    },
    {
      type: 'demo',
      title: 'Storage Demo',
      description: 'Interactive storage demo',
      url: '/demo/storage',
      icon: '🧪',
    },
  ]);

  let announceSpy: ReturnType<typeof vi.fn>;
  let closeSpy: ReturnType<typeof vi.fn>;
  let retrySpy: ReturnType<typeof vi.fn>;
  let clearQuerySpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    isOpen.set(true);
    query.set('storage');
    searching.set(false);
    status.set('ready');
    errorMessage.set(null);
    results.set([
      {
        type: 'docs',
        title: 'Storage',
        description: 'Worker storage package',
        url: '/docs/storage',
        icon: '💾',
      },
      {
        type: 'demo',
        title: 'Storage Demo',
        description: 'Interactive storage demo',
        url: '/demo/storage',
        icon: '🧪',
      },
    ]);
    announceSpy = vi.fn();
    closeSpy = vi.fn(() => isOpen.set(false));
    retrySpy = vi.fn();
    clearQuerySpy = vi.fn(() => {
      query.set('');
      status.set('idle');
      errorMessage.set(null);
    });

    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen,
            query,
            searching,
            status,
            errorMessage,
            results,
            close: closeSpy,
            retry: retrySpy,
            clearQuery: clearQuerySpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([]),
            clearHistory: vi.fn(),
          },
        },
      ],
    });
  });

  it('renders only role="option" elements inside role="listbox" and announces result counts', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const listbox = fixture.nativeElement.querySelector('[role="listbox"]') as HTMLElement;
    expect(listbox).toBeTruthy();

    const directChildren = Array.from(listbox.children) as HTMLElement[];
    expect(directChildren.length).toBe(2);
    expect(directChildren.every((el) => el.getAttribute('role') === 'option')).toBe(true);

    expect(announceSpy).toHaveBeenCalledWith('Found 2 results for storage');
  });

  it('announces empty state when query yields no results', () => {
    results.set([]);
    query.set('zzzz-missing');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="listbox"]')).toBeNull();
    expect(announceSpy).toHaveBeenCalledWith('No results for "zzzz-missing"');
  });

  it('announces singular result count and skips announcing while searching or closed or empty', () => {
    results.set([
      {
        type: 'blog',
        title: 'Blog Post',
        description: 'Release notes',
        url: '/blog/release',
        icon: '📝',
      },
    ]);
    query.set('release');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    expect(announceSpy).toHaveBeenCalledWith('Found 1 result for release');

    announceSpy.mockClear();
    searching.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.search-progress-bar')).toBeTruthy();
    expect(announceSpy).not.toHaveBeenCalled();

    searching.set(false);
    query.set('   ');
    fixture.detectChanges();
    expect(announceSpy).not.toHaveBeenCalled();

    isOpen.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
  });

  it('handles input events, backdrop clicks, and window Escape keydown', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('input[role="combobox"]') as HTMLInputElement;
    input.value = 'worker';
    input.dispatchEvent(new Event('input'));
    expect(query()).toBe('worker');

    // Non-Escape key does not close
    const otherKey = new KeyboardEvent('keydown', { key: 'a', cancelable: true });
    fixture.componentInstance.onWindowKeydown(otherKey);
    expect(closeSpy).not.toHaveBeenCalled();

    // Clicking inside modal container does not close
    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    const inner = fixture.nativeElement.querySelector('#search-modal-title') as HTMLElement;
    inner.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(closeSpy).not.toHaveBeenCalled();

    // Clicking directly on backdrop closes
    dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Window Escape when closed is a no-op
    closeSpy.mockClear();
    fixture.componentInstance.onWindowKeydown(
      new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }),
    );
    expect(closeSpy).not.toHaveBeenCalled();

    // Window Escape when open closes and prevents default
    isOpen.set(true);
    fixture.detectChanges();
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    fixture.componentInstance.onWindowKeydown(escEvent);
    expect(escEvent.defaultPrevented).toBe(true);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('navigates results with wrap-around, selects active result, and maps badge classes', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    expect(comp.activeIndex()).toBe(0);
    comp.navigateResults(1);
    expect(comp.activeIndex()).toBe(1);
    comp.navigateResults(1);
    expect(comp.activeIndex()).toBe(0);
    comp.navigateResults(-1);
    expect(comp.activeIndex()).toBe(1);

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    comp.selectActiveResult();
    expect(navigateSpy).toHaveBeenCalledWith('/demo/storage');
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // No-op when results are empty
    closeSpy.mockClear();
    results.set([]);
    comp.navigateResults(1);
    comp.selectActiveResult();
    expect(closeSpy).not.toHaveBeenCalled();

    expect(comp.getTypeClass('docs')).toBe('badge-primary');
    expect(comp.getTypeClass('blog')).toBe('badge-secondary');
    expect(comp.getTypeClass('demo')).toBe('badge-accent');
    expect(comp.getTypeClass('unknown' as SearchResult['type'])).toBe('');
  });

  it('renders recent history when query is empty and supports keyboard navigation and clear history', () => {
    const clearHistory = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SearchModalComponent],
      providers: [
        provideRouter([]),
        {
          provide: SearchService,
          useValue: {
            isOpen: signal(true),
            query: signal(''),
            searching: signal(false),
            status: signal<SearchStatus>('idle'),
            errorMessage: signal<string | null>(null),
            results: signal([]),
            close: closeSpy,
            retry: retrySpy,
            clearQuery: clearQuerySpy,
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: {
            announce: announceSpy,
            clear: vi.fn(),
          },
        },
        {
          provide: DocsHistoryService,
          useValue: {
            historyItems: signal([
              { label: 'Storage', route: '/docs/storage' },
              { label: 'Security', route: '/docs/security' },
            ]),
            clearHistory,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    const historyOption1 = fixture.nativeElement.querySelector('#history-1') as HTMLElement;
    const scrollIntoViewSpy = vi.fn();
    historyOption1.scrollIntoView = scrollIntoViewSpy;

    comp.navigateResults(1);
    expect(comp.activeIndex()).toBe(1);
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'nearest' });

    const router = TestBed.inject(Router);
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    comp.selectActiveResult();
    expect(navigateSpy).toHaveBeenCalledWith('/docs/security');
    expect(closeSpy).toHaveBeenCalledTimes(1);

    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    ) as HTMLButtonElement[];
    const clearBtn = buttons.find((btn) => btn.textContent?.trim() === 'Clear history');
    expect(clearBtn).toBeTruthy();
    clearBtn!.click();
    expect(clearHistory).toHaveBeenCalledTimes(1);
  });

  it('clears query while retaining input focus and closes modal via clickable ESC button', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('input[role="combobox"]') as HTMLInputElement;
    const focusSpy = vi.spyOn(input, 'focus');

    const clearQueryBtn = fixture.nativeElement.querySelector(
      'button[aria-label="Clear search query"]',
    ) as HTMLButtonElement;
    expect(clearQueryBtn).toBeTruthy();
    clearQueryBtn.click();

    expect(clearQuerySpy).toHaveBeenCalledTimes(1);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    const escBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find((b: any) =>
      b.textContent?.includes('Close search modal'),
    ) as HTMLButtonElement;
    expect(escBtn).toBeTruthy();
    escBtn.click();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('filters results via category chips and scrolls active search result into view', () => {
    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();
    const comp = fixture.componentInstance;

    const filterButtons = Array.from(
      fixture.nativeElement.querySelectorAll('nav[aria-label="Search result filters"] button'),
    ) as HTMLButtonElement[];
    expect(filterButtons.map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'All 2',
      'Docs 1',
      'Blog 0',
      'Demos 1',
    ]);

    const result1 = fixture.nativeElement.querySelector('#result-1') as HTMLElement;
    const scrollSpy = vi.fn();
    result1.scrollIntoView = scrollSpy;
    comp.navigateResults(1);
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' });

    // Click Docs chip
    filterButtons[1].click();
    fixture.detectChanges();
    expect(comp.filteredResults()).toHaveLength(1);
    expect(comp.filteredResults()[0].type).toBe('docs');

    // Click Blog chip (0 matches) and click Show all results
    filterButtons[2].click();
    fixture.detectChanges();
    expect(comp.filteredResults()).toHaveLength(0);
    const showAllBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: any) => b.textContent?.trim() === 'Show all results',
    ) as HTMLButtonElement;
    expect(showAllBtn).toBeTruthy();
    showAllBtn.click();
    fixture.detectChanges();
    expect(comp.filteredResults()).toHaveLength(2);
  });

  it('displays error panel with Retry button instead of zero-results when status is error', () => {
    results.set([]);
    status.set('error');
    errorMessage.set('Worker timed out');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('[role="alert"]') as HTMLElement;
    expect(alert).toBeTruthy();
    expect(alert.textContent).toContain('Unable to complete search');
    expect(alert.textContent).toContain('Worker timed out');
    expect(announceSpy).toHaveBeenCalledWith('Search failed. Please try again.');

    const retryBtn = Array.from(alert.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();
    retryBtn.click();
    expect(retrySpy).toHaveBeenCalledTimes(1);
  });

  it('renders Clear query button and popular package links in zero-results state', () => {
    results.set([]);
    status.set('ready');
    query.set('no-such-api');

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const links = Array.from(fixture.nativeElement.querySelectorAll('a')) as HTMLAnchorElement[];
    const linkTexts = links.map((a) => a.textContent?.trim());
    expect(linkTexts).toContain('browser-web-apis');
    expect(linkTexts).toContain('storage');
    expect(linkTexts).toContain('worker-http');
    expect(linkTexts).toContain('security');

    const clearBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (btn: any) => btn.textContent?.trim() === 'Clear query',
    ) as HTMLButtonElement;
    expect(clearBtn).toBeTruthy();
    clearBtn.click();
    expect(clearQuerySpy).toHaveBeenCalledTimes(1);
  });
});
