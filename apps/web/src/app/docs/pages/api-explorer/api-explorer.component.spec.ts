import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';
import { DOCS_NAV_LIBRARIES } from '../../config/docs-nav.data';
import { ApiExplorerComponent } from './api-explorer.component';

describe('ApiExplorerComponent', () => {
  let fixture: ComponentFixture<ApiExplorerComponent>;
  let queryParamMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let versionSignal: ReturnType<typeof signal<AngularVersion>>;
  let versionQueryParamsSignal: ReturnType<typeof signal<Record<string, string> | null>>;
  let announceMock: ReturnType<typeof vi.fn>;
  let navigateSpy: ReturnType<typeof vi.spyOn>;

  const totalV22Apis = DOCS_NAV_LIBRARIES.reduce(
    (sum, lib) => sum + lib.sections.reduce((s, sec) => s + sec.items.length, 0),
    0,
  );

  function setup(initialParams: Record<string, string> = {}, initialVersion = AngularVersion.v22) {
    queryParamMap$ = new BehaviorSubject(convertToParamMap(initialParams));
    versionSignal = signal<AngularVersion>(initialVersion);
    const v = initialParams['v'];
    versionQueryParamsSignal = signal<Record<string, string> | null>(
      v === '21' || v === '22' ? { v } : null,
    );
    announceMock = vi.fn();

    TestBed.configureTestingModule({
      imports: [ApiExplorerComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            get snapshot() {
              return { queryParamMap: queryParamMap$.value };
            },
            queryParamMap: queryParamMap$.asObservable(),
          },
        },
        {
          provide: DocsVersionService,
          useValue: {
            version: versionSignal,
            versionQueryParams: versionQueryParamsSignal,
            setVersion: vi.fn((next: AngularVersion) => {
              versionSignal.set(next);
              versionQueryParamsSignal.set({ v: next === AngularVersion.v21 ? '21' : '22' });
            }),
          },
        },
        {
          provide: LiveAnnouncerService,
          useValue: { announce: announceMock },
        },
      ],
    });

    const router = TestBed.inject(Router);
    navigateSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    fixture = TestBed.createComponent(ApiExplorerComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
  });

  it('lists all documented APIs for Angular v22 by default with 9 package filter chips', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.totalCount()).toBe(totalV22Apis);
    expect(fixture.componentInstance.filteredEntries().length).toBe(totalV22Apis);
    expect(el.querySelector('[data-testid="api-explorer-count"]')?.textContent).toContain(
      `Showing ${totalV22Apis} of ${totalV22Apis} APIs · Angular v22`,
    );

    const pkgGroup = el.querySelector('[aria-label="Filter APIs by package"]');
    // All Packages + 9 packages = 10 buttons
    expect(pkgGroup?.querySelectorAll('button').length).toBe(10);
  });

  it('hydrates filter state from URL query params (q, pkg, fn, exp, sort) and preserves v param on cards', () => {
    setup({ pkg: 'core', fn: '1', q: 'platform', sort: 'az', v: '22' }, AngularVersion.v22);

    const cmp = fixture.componentInstance;
    expect(cmp.selectedPackages()).toEqual(['core']);
    expect(cmp.fnOnly()).toBe(true);
    expect(cmp.expOnly()).toBe(false);
    expect(cmp.query()).toBe('platform');
    expect(cmp.sortBy()).toBe('az');
    expect(cmp.cardQueryParams()).toEqual({ v: '22' });

    const entries = cmp.filteredEntries();
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.packageId === 'core' && e.hasFn)).toBe(true);
    expect(entries.some((e) => e.label === 'injectPlatform')).toBe(true);
  });

  it('filters by multi-select packages, FN/EXP toggles, keyword search, and updates URL with queryParamsHandling merge', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;

    // Toggle FN
    const fnBtn = el.querySelector('[data-testid="api-toggle-fn"]') as HTMLButtonElement;
    expect(fnBtn.getAttribute('aria-pressed')).toBe('false');
    fnBtn.click();
    fixture.detectChanges();
    expect(fnBtn.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.componentInstance.filteredEntries().every((e) => e.hasFn)).toBe(true);

    // Select Core and Browser Web APIs
    const coreChip = el.querySelector('[data-testid="api-pkg-core"]') as HTMLButtonElement;
    const browserChip = el.querySelector(
      '[data-testid="api-pkg-browser-web-apis"]',
    ) as HTMLButtonElement;
    coreChip.click();
    browserChip.click();
    fixture.detectChanges();

    expect(coreChip.getAttribute('aria-pressed')).toBe('true');
    expect(browserChip.getAttribute('aria-pressed')).toBe('true');
    expect(
      fixture.componentInstance
        .filteredEntries()
        .every((e) => e.packageId === 'core' || e.packageId === 'browser-web-apis'),
    ).toBe(true);

    // Search for injectResizeObserver (matches fnVersion.name on Resize Observer)
    const searchInput = el.querySelector('[data-testid="api-explorer-search"]') as HTMLInputElement;
    searchInput.value = 'injectResizeObserver';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const entries = fixture.componentInstance.filteredEntries();
    expect(entries.length).toBe(1);
    expect(entries[0].route).toBe('/docs/browser-web-apis/resize-observer');

    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: {
          q: 'injectResizeObserver',
          pkg: 'core,browser-web-apis',
          fn: '1',
          exp: null,
          sort: null,
        },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    expect(announceMock).toHaveBeenCalledWith(expect.stringContaining('Showing 1 of'));
  });

  it('supports sorting by A-Z, Section, and Package, and resets all filters cleanly', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;

    const sortSelect = el.querySelector('[data-testid="api-explorer-sort"]') as HTMLSelectElement;
    sortSelect.value = 'az';
    sortSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const azLabels = fixture.componentInstance.filteredEntries().map((e) => e.label);
    expect(azLabels[0].localeCompare(azLabels[1])).toBeLessThanOrEqual(0);

    sortSelect.value = 'section';
    sortSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const sections = fixture.componentInstance.filteredEntries().map((e) => e.section);
    expect(sections[0].localeCompare(sections[sections.length - 1])).toBeLessThanOrEqual(0);

    const resetBtn = el.querySelector('[data-testid="api-reset-filters"]') as HTMLButtonElement;
    expect(resetBtn).toBeTruthy();
    resetBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.hasActiveFilters()).toBe(false);
    expect(fixture.componentInstance.sortBy()).toBe('package');
  });

  it('shows empty state when zero APIs match and scopes catalog to v21 when v21 is active', () => {
    setup({ v: '21' }, AngularVersion.v21);
    const el = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.totalCount()).toBeLessThan(totalV22Apis);
    expect(el.querySelector('[data-testid="api-explorer-count"]')?.textContent).toContain(
      'Angular v21',
    );
    expect(
      fixture.componentInstance
        .allEntries()
        .every((e) => !e.experimental && e.since !== AngularVersion.v22),
    ).toBe(true);

    // Toggle EXP on v21 -> empty state
    const expBtn = el.querySelector('[data-testid="api-toggle-exp"]') as HTMLButtonElement;
    expBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.filteredEntries().length).toBe(0);
    expect(el.querySelector('[data-testid="api-explorer-empty"]')).toBeTruthy();
  });
});
