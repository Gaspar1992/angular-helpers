import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
});
