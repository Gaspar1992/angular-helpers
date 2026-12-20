import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SearchModalComponent } from './search-modal.component';
import { SearchService, type SearchResult } from '../../../core/services/search.service';
import { LiveAnnouncerService } from '../../../core/services/live-announcer.service';
import { DocsHistoryService } from '../../../docs/services/docs-history.service';

describe('SearchModalComponent', () => {
  const isOpen = signal(true);
  const query = signal('storage');
  const searching = signal(false);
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

  beforeEach(() => {
    isOpen.set(true);
    query.set('storage');
    searching.set(false);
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
            results,
            close: closeSpy,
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

  it('renders recent history when query is empty and history items exist', () => {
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
            results: signal([]),
            close: closeSpy,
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
            historyItems: signal([{ label: 'Storage', route: '/docs/storage' }]),
            clearHistory,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(SearchModalComponent);
    fixture.detectChanges();

    const clearBtn = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(clearBtn.textContent?.trim()).toBe('Clear history');
    clearBtn.click();
    expect(clearHistory).toHaveBeenCalledTimes(1);
  });
});
