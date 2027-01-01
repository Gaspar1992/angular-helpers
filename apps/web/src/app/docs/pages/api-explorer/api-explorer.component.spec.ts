import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { AngularVersion, DocsVersionService } from '../../services/docs-version.service';
import { DOCS_NAV_LIBRARIES } from '../../config/docs-nav.data';
import * as apiExplorerModels from './api-explorer.models';
import { DEFAULT_API_STATUSES, sortApiEntries, type ApiCatalogEntry } from './api-explorer.models';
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

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('lists all documented APIs for Angular v22 by default with 10 package filter chips', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.totalCount()).toBe(totalV22Apis);
    expect(fixture.componentInstance.filteredEntries().length).toBe(totalV22Apis);
    expect(el.querySelector('[data-testid="api-explorer-count"]')?.textContent).toContain(
      `Showing ${totalV22Apis} of ${totalV22Apis} APIs · Angular v22`,
    );

    const pkgGroup = el.querySelector('[aria-label="Filter APIs by package"]');
    // All Packages + 10 packages = 11 buttons
    expect(pkgGroup?.querySelectorAll('button').length).toBe(11);
  });

  it('returns @angular-helpers/ai entries for LanguageModel and WebMCP queries and filters by ai chip', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const searchInput = el.querySelector('[data-testid="api-explorer-search"]') as HTMLInputElement;

    searchInput.value = 'LanguageModel';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const lmEntries = fixture.componentInstance.filteredEntries();
    expect(
      lmEntries.some((e) => e.packageId === 'ai' && e.route === '/docs/ai/inject-language-model'),
    ).toBe(true);

    searchInput.value = 'WebMCP';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const webMcpEntries = fixture.componentInstance.filteredEntries();
    expect(
      webMcpEntries.some(
        (e) => e.packageId === 'ai' && e.route === '/docs/ai/expose-signal-as-tool',
      ),
    ).toBe(true);

    const aiChip = el.querySelector('[data-testid="api-pkg-ai"]') as HTMLButtonElement;
    expect(aiChip).not.toBeNull();
    aiChip.click();
    fixture.detectChanges();

    expect(aiChip.getAttribute('aria-pressed')).toBe('true');
    const filtered = fixture.componentInstance.filteredEntries();
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.every((e) => e.packageId === 'ai')).toBe(true);
  });

  it('hydrates filter state from URL query params (q, pkg, fn, exp, sort) and preserves v param on cards', () => {
    setup({ pkg: 'core', fn: '1', q: 'platform', sort: 'az', v: '22' }, AngularVersion.v22);

    const cmp = fixture.componentInstance;
    expect(cmp.selectedPackages()).toEqual(['core']);
    expect(cmp.fnOnly()).toBe(true);
    expect(cmp.selectedStatuses()).toEqual(DEFAULT_API_STATUSES);
    expect(cmp.query()).toBe('platform');
    expect(cmp.sortBy()).toBe('az');
    expect(cmp.cardQueryParams()).toEqual({ v: '22' });

    const entries = cmp.filteredEntries();
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.packageId === 'core' && e.hasFn)).toBe(true);
    expect(entries.some((e) => e.label === 'injectPlatform')).toBe(true);
  });

  it('filters by multi-select packages, FN/EXP toggles, keyword search, and updates URL with queryParamsHandling merge', () => {
    vi.useFakeTimers();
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

    navigateSpy.mockClear();
    announceMock.mockClear();

    // Search for injectResizeObserver (matches fnVersion.name on Resize Observer)
    const searchInput = el.querySelector('[data-testid="api-explorer-search"]') as HTMLInputElement;
    searchInput.value = 'injectResizeObserver';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    // Local filtering updates synchronously before the debounce window settles
    const entries = fixture.componentInstance.filteredEntries();
    expect(entries.length).toBe(1);
    expect(entries[0].route).toBe('/docs/browser-web-apis/resize-observer');
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(announceMock).not.toHaveBeenCalled();

    // After the debounce window settles, URL sync and live announcement fire once
    vi.advanceTimersByTime(250);

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: {
          q: 'injectResizeObserver',
          pkg: 'core,browser-web-apis',
          type: null,
          status: null,
          fn: '1',
          exp: null,
          ssr: null,
          sort: null,
        },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    expect(announceMock).toHaveBeenCalledTimes(1);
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

  it('hides EXP toggle on v21 when expOnly is false and shows v22 recovery CTA on /docs/api?exp=1&v=21', () => {
    setup({ v: '21' }, AngularVersion.v21);
    const el = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.totalCount()).toBeLessThan(totalV22Apis);
    expect(
      fixture.componentInstance.allEntries().filter((entry) => entry.experimental).length,
    ).toBe(0);
    expect(el.querySelector('[data-testid="api-explorer-count"]')?.textContent).toContain(
      'Angular v21',
    );
    expect(
      fixture.componentInstance
        .allEntries()
        .every((e) => !e.experimental && e.since !== AngularVersion.v22),
    ).toBe(true);
    expect(el.querySelector('[data-testid="api-toggle-exp"]')).toBeNull();

    // On v21 with default filters, zero-match Experimental and Deprecated chips stay hidden
    // and the redundant single-chip status row does not render
    expect(el.querySelector('[aria-label="Filter APIs by stability status"]')).toBeNull();
    expect(el.querySelector('[data-testid="api-status-stable"]')).toBeNull();
    expect(el.querySelector('[data-testid="api-status-experimental"]')).toBeNull();
    expect(el.querySelector('[data-testid="api-status-deprecated"]')).toBeNull();

    // Deep-link /docs/api?exp=1&v=21 keeps experimental-only active, renders Experimental (0) chip,
    // and shows empty state with Switch to Angular v22 + Reset filters
    TestBed.resetTestingModule();
    setup({ exp: '1', v: '21' }, AngularVersion.v21);
    const deepLinkEl = fixture.nativeElement as HTMLElement;
    const versionService = TestBed.inject(DocsVersionService);

    expect(fixture.componentInstance.selectedStatuses()).toEqual(['experimental']);
    expect(fixture.componentInstance.filteredEntries().length).toBe(0);
    const deepLinkExpChip = deepLinkEl.querySelector(
      '[data-testid="api-status-experimental"]',
    ) as HTMLButtonElement | null;
    expect(deepLinkExpChip).toBeTruthy();
    expect(deepLinkExpChip?.getAttribute('aria-pressed')).toBe('true');
    expect(deepLinkExpChip?.textContent).toContain('Experimental');
    expect(deepLinkExpChip?.textContent).toContain('0');
    expect(deepLinkEl.querySelector('[data-testid="api-status-deprecated"]')).toBeNull();
    const emptyState = deepLinkEl.querySelector('[data-testid="api-explorer-empty"]');
    expect(emptyState).toBeTruthy();
    expect(emptyState?.textContent).toContain(
      'Experimental Web Platform APIs are only documented in Angular v22',
    );

    const switchBtn = emptyState?.querySelector(
      '[data-testid="api-switch-v22"]',
    ) as HTMLButtonElement | null;
    expect(switchBtn).toBeTruthy();
    expect(switchBtn?.textContent?.trim()).toBe('Switch to Angular v22');
    expect(emptyState?.textContent).toContain('Reset filters');

    // Clicking Switch to Angular v22 switches version to v22, keeps experimental-only active, and shows experimental APIs
    switchBtn?.click();
    fixture.detectChanges();

    expect(versionService.setVersion).toHaveBeenCalledWith(AngularVersion.v22);
    expect(fixture.componentInstance.selectedStatuses()).toEqual(['experimental']);
    const expectedExperimentalCount = fixture.componentInstance
      .allEntries()
      .filter((entry) => entry.experimental).length;
    expect(expectedExperimentalCount).toBeGreaterThan(0);
    expect(fixture.componentInstance.filteredEntries().length).toBe(expectedExperimentalCount);
    expect(fixture.componentInstance.filteredEntries().every((e) => e.experimental)).toBe(true);
    expect(deepLinkEl.querySelector('[data-testid="api-explorer-empty"]')).toBeNull();
  });

  it('restores default statuses on v21 after resetting filters from /docs/api?exp=1&v=21', () => {
    setup({ exp: '1', v: '21' }, AngularVersion.v21);
    const el = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.selectedStatuses()).toEqual(['experimental']);
    const resetBtn = el.querySelector('[data-testid="api-reset-filters"]') as HTMLButtonElement;
    resetBtn.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedStatuses()).toEqual(DEFAULT_API_STATUSES);
    expect(el.querySelector('[data-testid="api-toggle-exp"]')).toBeNull();
  });

  it('updates filteredEntries synchronously on each of 10 rapid keystrokes while debouncing Router.navigate and LiveAnnouncerService.announce to 1 settled call', () => {
    vi.useFakeTimers();
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const searchInput = el.querySelector('[data-testid="api-explorer-search"]') as HTMLInputElement;

    const target = 'visibility';
    const countsPerKeystroke: number[] = [];

    for (let i = 1; i <= target.length; i++) {
      searchInput.value = target.slice(0, i);
      searchInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      countsPerKeystroke.push(fixture.componentInstance.filteredEntries().length);
      vi.advanceTimersByTime(30);
    }

    // Immediate filtering on each keystroke, narrowing down to the final matches
    expect(countsPerKeystroke.length).toBe(10);
    expect(countsPerKeystroke[0]).toBeLessThanOrEqual(totalV22Apis);
    expect(countsPerKeystroke[countsPerKeystroke.length - 1]).toBeGreaterThan(0);
    expect(countsPerKeystroke[countsPerKeystroke.length - 1]).toBeLessThan(countsPerKeystroke[0]);

    // Neither Router.navigate nor LiveAnnouncerService.announce has fired during rapid typing
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(announceMock).not.toHaveBeenCalled();

    // Advance past the debounce window
    vi.advanceTimersByTime(250);

    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: {
          q: 'visibility',
          pkg: null,
          type: null,
          status: null,
          fn: null,
          exp: null,
          ssr: null,
          sort: null,
        },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );
    expect(announceMock).toHaveBeenCalledTimes(1);
    expect(announceMock).toHaveBeenCalledWith(
      expect.stringContaining(
        `Showing ${countsPerKeystroke[countsPerKeystroke.length - 1]} of ${totalV22Apis}`,
      ),
    );
  });

  it('cancels pending search debounce timers on discrete filter actions and component destroy', () => {
    vi.useFakeTimers();
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const searchInput = el.querySelector('[data-testid="api-explorer-search"]') as HTMLInputElement;

    // Start typing, then immediately toggle FN before debounce settles
    searchInput.value = 'vis';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(navigateSpy).not.toHaveBeenCalled();

    const fnBtn = el.querySelector('[data-testid="api-toggle-fn"]') as HTMLButtonElement;
    fnBtn.click();
    fixture.detectChanges();

    // Immediate sync with both q=vis and fn=1; no stale second navigation after timer elapses
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ q: 'vis', fn: '1' }),
      }),
    );

    vi.advanceTimersByTime(300);
    expect(navigateSpy).toHaveBeenCalledTimes(1);

    // Start typing again, then destroy component before debounce settles
    navigateSpy.mockClear();
    announceMock.mockClear();
    searchInput.value = 'visibility';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    fixture.destroy();

    vi.advanceTimersByTime(300);
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(announceMock).not.toHaveBeenCalled();
  });

  it('runs 0 localeCompare calls when query changes without sortBy changes while preserving exact sort order across sort modes', () => {
    setup();
    const cmp = fixture.componentInstance;

    // Warm up initial sortedEntries() and filteredEntries()
    expect(cmp.filteredEntries().length).toBe(totalV22Apis);

    const localeCompareSpy = vi.spyOn(String.prototype, 'localeCompare');
    const target = 'visibility';
    for (let i = 1; i <= target.length; i++) {
      cmp.query.set(target.slice(0, i));
      cmp.filteredEntries();
    }
    expect(localeCompareSpy).not.toHaveBeenCalled();
    localeCompareSpy.mockRestore();

    // Verify exact sort order matches sortApiEntries for package, az, and section modes
    cmp.query.set('observer');
    for (const sortMode of ['package', 'az', 'section'] as const) {
      cmp.sortBy.set(sortMode);
      const actualIds = cmp.filteredEntries().map((e) => e.id);
      const expectedIds = sortApiEntries(
        cmp.allEntries().filter((e) => e.searchHaystack.includes('observer')),
        sortMode,
      ).map((e) => e.id);
      expect(actualIds).toEqual(expectedIds);
    }
  });

  it('renders package filter chips as a mobile horizontal scroll strip with per-package API counts', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;

    const pkgGroup = el.querySelector('[aria-label="Filter APIs by package"]') as HTMLElement;
    expect(pkgGroup).toBeTruthy();
    expect(pkgGroup.classList.contains('flex-nowrap')).toBe(true);
    expect(pkgGroup.classList.contains('overflow-x-auto')).toBe(true);
    expect(pkgGroup.classList.contains('no-scrollbar')).toBe(true);
    expect(pkgGroup.classList.contains('sm:flex-wrap')).toBe(true);

    const chipButtons = Array.from(pkgGroup.querySelectorAll('button'));
    expect(chipButtons.length).toBe(11);
    expect(chipButtons.every((btn) => btn.classList.contains('shrink-0'))).toBe(true);

    const allBtn = el.querySelector('[data-testid="api-pkg-all"]') as HTMLButtonElement;
    expect(allBtn.textContent).toContain(String(totalV22Apis));

    for (const pkg of fixture.componentInstance.packageOptions()) {
      const btn = el.querySelector(`[data-testid="api-pkg-${pkg.id}"]`) as HTMLButtonElement;
      expect(btn).toBeTruthy();
      expect(btn.textContent).toContain(pkg.label);
      expect(btn.textContent).toContain(String(pkg.count));
    }
  });

  it('hydrates ?ssr=1 from URL, toggles SSR filter, updates URL, and renders SSR card badges', () => {
    setup({ ssr: '1' }, AngularVersion.v22);
    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    expect(cmp.ssrOnly()).toBe(true);
    expect(cmp.hasActiveFilters()).toBe(true);

    const ssrBtn = el.querySelector('[data-testid="api-toggle-ssr"]') as HTMLButtonElement;
    expect(ssrBtn).toBeTruthy();
    expect(ssrBtn.getAttribute('aria-pressed')).toBe('true');

    const entries = cmp.filteredEntries();
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.length).toBeLessThan(totalV22Apis);
    expect(entries.every((e) => e.ssrSupport === 'ssr-safe')).toBe(true);
    expect(el.querySelectorAll('[data-testid="api-card-ssr-badge"]').length).toBe(entries.length);

    // Toggle SSR off
    navigateSpy.mockClear();
    ssrBtn.click();
    fixture.detectChanges();

    expect(cmp.ssrOnly()).toBe(false);
    expect(ssrBtn.getAttribute('aria-pressed')).toBe('false');
    expect(cmp.filteredEntries().length).toBe(totalV22Apis);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ ssr: null }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    // Toggle SSR back on and verify ?ssr=1 sync and reset
    ssrBtn.click();
    fixture.detectChanges();
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ ssr: '1' }),
      }),
    );

    const resetBtn = el.querySelector('[data-testid="api-reset-filters"]') as HTMLButtonElement;
    resetBtn.click();
    fixture.detectChanges();
    expect(cmp.ssrOnly()).toBe(false);
    expect(cmp.hasActiveFilters()).toBe(false);
  });

  it('renders symbol-kind filter chips with mobile horizontal scroll classes and per-kind counts, and renders a symbol-kind badge on every card', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    const kindGroup = el.querySelector('[aria-label="Filter APIs by symbol kind"]') as HTMLElement;
    expect(kindGroup).toBeTruthy();
    expect(kindGroup.getAttribute('role')).toBe('group');
    expect(kindGroup.classList.contains('flex-nowrap')).toBe(true);
    expect(kindGroup.classList.contains('overflow-x-auto')).toBe(true);
    expect(kindGroup.classList.contains('no-scrollbar')).toBe(true);
    expect(kindGroup.classList.contains('sm:flex-wrap')).toBe(true);

    const chipButtons = Array.from(kindGroup.querySelectorAll('button'));
    // All Types + 7 symbol kinds = 8 buttons
    expect(chipButtons.length).toBe(8);
    expect(chipButtons.every((btn) => btn.classList.contains('shrink-0'))).toBe(true);

    const allTypesBtn = el.querySelector('[data-testid="api-type-all"]') as HTMLButtonElement;
    expect(allTypesBtn.getAttribute('aria-pressed')).toBe('true');
    expect(allTypesBtn.textContent).toContain('All Types');
    expect(allTypesBtn.textContent).toContain(String(totalV22Apis));

    for (const kind of cmp.symbolKindOptions()) {
      const btn = el.querySelector(`[data-testid="api-type-${kind.id}"]`) as HTMLButtonElement;
      expect(btn).toBeTruthy();
      expect(btn.getAttribute('aria-pressed')).toBe('false');
      expect(btn.textContent).toContain(kind.label);
      expect(btn.textContent).toContain(String(kind.count));
    }

    const kindBadges = el.querySelectorAll('[data-testid="api-card-symbol-kind"]');
    expect(kindBadges.length).toBe(totalV22Apis);
  });

  it('supports multi-select symbol-kind chips, live announcements, ?type= URL sync, All Types reset, and Reset filters', () => {
    vi.useFakeTimers();
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    const directiveChip = el.querySelector(
      '[data-testid="api-type-directive"]',
    ) as HTMLButtonElement;
    const componentChip = el.querySelector(
      '[data-testid="api-type-component"]',
    ) as HTMLButtonElement;
    const allTypesChip = el.querySelector('[data-testid="api-type-all"]') as HTMLButtonElement;

    navigateSpy.mockClear();
    announceMock.mockClear();

    directiveChip.click();
    componentChip.click();
    fixture.detectChanges();

    expect(directiveChip.getAttribute('aria-pressed')).toBe('true');
    expect(componentChip.getAttribute('aria-pressed')).toBe('true');
    expect(allTypesChip.getAttribute('aria-pressed')).toBe('false');
    expect(cmp.selectedSymbolKinds()).toEqual(['directive', 'component']);
    expect(cmp.hasActiveFilters()).toBe(true);

    const filtered = cmp.filteredEntries();
    expect(filtered.length).toBeGreaterThan(0);
    expect(
      filtered.every((e) => e.symbolKind === 'directive' || e.symbolKind === 'component'),
    ).toBe(true);

    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ type: 'directive,component' }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    vi.advanceTimersByTime(250);
    expect(announceMock).toHaveBeenCalledWith(
      expect.stringContaining(`Showing ${filtered.length} of ${totalV22Apis}`),
    );

    // Clicking All Types clears only symbol kinds
    allTypesChip.click();
    fixture.detectChanges();
    expect(cmp.selectedSymbolKinds()).toEqual([]);
    expect(allTypesChip.getAttribute('aria-pressed')).toBe('true');
    expect(cmp.filteredEntries().length).toBe(totalV22Apis);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ type: null }),
      }),
    );

    // Re-select directive and verify Reset filters clears it
    directiveChip.click();
    fixture.detectChanges();
    expect(cmp.hasActiveFilters()).toBe(true);

    const resetBtn = el.querySelector('[data-testid="api-reset-filters"]') as HTMLButtonElement;
    resetBtn.click();
    fixture.detectChanges();
    expect(cmp.selectedSymbolKinds()).toEqual([]);
    expect(cmp.hasActiveFilters()).toBe(false);
  });

  it('hydrates ?type=directive,component from URL, enables Reset filters, and safely ignores invalid ?type= values', () => {
    setup({ type: 'directive,component' }, AngularVersion.v22);
    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    expect(cmp.selectedSymbolKinds()).toEqual(['directive', 'component']);
    expect(cmp.hasActiveFilters()).toBe(true);
    expect(
      el.querySelector('[data-testid="api-type-directive"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      el.querySelector('[data-testid="api-type-component"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
    expect(el.querySelector('[data-testid="api-reset-filters"]')).toBeTruthy();

    const filtered = cmp.filteredEntries();
    expect(filtered.length).toBeGreaterThan(0);
    expect(
      filtered.every((e) => e.symbolKind === 'directive' || e.symbolKind === 'component'),
    ).toBe(true);

    // Invalid mixed values are filtered out safely
    queryParamMap$.next(convertToParamMap({ type: 'bogus,SERVICE,unknown' }));
    fixture.detectChanges();
    expect(cmp.selectedSymbolKinds()).toEqual(['service']);
    expect(cmp.filteredEntries().every((e) => e.symbolKind === 'service')).toBe(true);

    // Purely invalid values do not lock out results
    queryParamMap$.next(convertToParamMap({ type: 'not-a-kind,another-invalid' }));
    fixture.detectChanges();
    expect(cmp.selectedSymbolKinds()).toEqual([]);
    expect(cmp.hasActiveFilters()).toBe(false);
    expect(cmp.filteredEntries().length).toBe(totalV22Apis);
  });

  it('matches entries by symbol kind name when typed into the search input', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const searchInput = el.querySelector('[data-testid="api-explorer-search"]') as HTMLInputElement;

    searchInput.value = 'schematic';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const schematicMatches = fixture.componentInstance.filteredEntries();
    const allSchematics = fixture.componentInstance
      .allEntries()
      .filter((e) => e.symbolKind === 'schematic');
    expect(allSchematics.length).toBeGreaterThan(0);
    for (const entry of allSchematics) {
      expect(schematicMatches.some((match) => match.id === entry.id)).toBe(true);
    }
  });

  it('hides deprecated APIs by default, reveals them with DEP badge when Deprecated chip is toggled, syncs ?status=, and restores defaults on reset', () => {
    const baseCatalog = apiExplorerModels.buildApiCatalogForVersion(AngularVersion.v22);
    const deprecatedEntry: ApiCatalogEntry = {
      id: 'security:/docs/security/provide-security-config',
      label: 'provideSecurityConfig',
      route: '/docs/security/provide-security-config',
      packageId: 'security',
      npmPackage: '@angular-helpers/security',
      importPath: '@angular-helpers/security',
      packageOrder: 2,
      section: 'Providers',
      description: 'Legacy security config provider.',
      fnName: null,
      hasFn: false,
      experimental: false,
      deprecated: true,
      status: 'deprecated',
      ssrSupport: 'ssr-safe',
      symbolKind: 'function',
      searchHaystack:
        'providesecurityconfig security @angular-helpers/security dep deprecated ssr-safe function',
    };
    vi.spyOn(apiExplorerModels, 'buildApiCatalogForVersion').mockReturnValue([
      ...baseCatalog,
      deprecatedEntry,
    ]);

    setup();
    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    const stableChip = el.querySelector('[data-testid="api-status-stable"]') as HTMLButtonElement;
    const expChip = el.querySelector(
      '[data-testid="api-status-experimental"]',
    ) as HTMLButtonElement;
    const depChip = el.querySelector('[data-testid="api-status-deprecated"]') as HTMLButtonElement;

    expect(stableChip.getAttribute('aria-pressed')).toBe('true');
    expect(expChip.getAttribute('aria-pressed')).toBe('true');
    expect(depChip.getAttribute('aria-pressed')).toBe('false');
    expect(cmp.hasActiveFilters()).toBe(false);

    // Deprecated entry is excluded by default
    expect(cmp.filteredEntries().some((e) => e.deprecated)).toBe(false);
    expect(el.querySelector('[data-testid="api-card-deprecated-badge"]')).toBeNull();

    // Toggle Deprecated chip ON -> deprecated entry appears with DEP badge and ?status= updates
    depChip.click();
    fixture.detectChanges();

    expect(depChip.getAttribute('aria-pressed')).toBe('true');
    expect(cmp.selectedStatuses()).toEqual(['stable', 'experimental', 'deprecated']);
    expect(cmp.hasActiveFilters()).toBe(true);
    expect(cmp.filteredEntries().some((e) => e.id === deprecatedEntry.id)).toBe(true);
    const depBadge = el.querySelector('[data-testid="api-card-deprecated-badge"]');
    expect(depBadge?.textContent?.trim()).toBe('DEP');
    expect(depBadge?.getAttribute('aria-label')).toBe('Deprecated');
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({
          status: 'stable,experimental,deprecated',
          exp: null,
        }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    // Reset filters restores default statuses (deprecated hidden) and clears ?status=
    const resetBtn = el.querySelector('[data-testid="api-reset-filters"]') as HTMLButtonElement;
    resetBtn.click();
    fixture.detectChanges();

    expect(cmp.selectedStatuses()).toEqual(DEFAULT_API_STATUSES);
    expect(cmp.filteredEntries().some((e) => e.deprecated)).toBe(false);
    expect(cmp.hasActiveFilters()).toBe(false);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({
          status: null,
          exp: null,
        }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );
  });

  it('hydrates ?status=deprecated on reload and maps legacy ?exp=1 URLs to Experimental status chip', () => {
    // 1. Legacy ?exp=1 maps to Experimental stability chip
    setup({ exp: '1' }, AngularVersion.v22);
    let el = fixture.nativeElement as HTMLElement;
    let cmp = fixture.componentInstance;

    expect(cmp.selectedStatuses()).toEqual(['experimental']);
    expect(cmp.hasActiveFilters()).toBe(true);
    expect(
      (
        el.querySelector('[data-testid="api-status-experimental"]') as HTMLButtonElement
      ).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      (el.querySelector('[data-testid="api-status-stable"]') as HTMLButtonElement).getAttribute(
        'aria-pressed',
      ),
    ).toBe('false');
    expect(cmp.filteredEntries().length).toBeGreaterThan(0);
    expect(cmp.filteredEntries().every((e) => e.status === 'experimental')).toBe(true);

    // 2. Reloading with ?status=stable,deprecated restores exact status selection
    TestBed.resetTestingModule();
    setup({ status: 'stable,deprecated' }, AngularVersion.v22);
    el = fixture.nativeElement as HTMLElement;
    cmp = fixture.componentInstance;

    expect(cmp.selectedStatuses()).toEqual(['stable', 'deprecated']);
    expect(
      (el.querySelector('[data-testid="api-status-stable"]') as HTMLButtonElement).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true');
    expect(
      (
        el.querySelector('[data-testid="api-status-experimental"]') as HTMLButtonElement
      ).getAttribute('aria-pressed'),
    ).toBe('false');
    expect(
      (el.querySelector('[data-testid="api-status-deprecated"]') as HTMLButtonElement).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true');
    expect(cmp.filteredEntries().every((e) => e.status !== 'experimental')).toBe(true);
  });

  it('hands focus to #api-explorer-search when clear, reset, or version-switch buttons unmount on activation', () => {
    setup({}, AngularVersion.v22);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      const searchInput = el.querySelector<HTMLInputElement>('#api-explorer-search')!;
      expect(searchInput).toBeTruthy();

      // 1. Clear search query button -> #api-explorer-search
      searchInput.value = 'visibility';
      searchInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const clearBtn = el.querySelector<HTMLButtonElement>(
        'button[aria-label="Clear search query"]',
      )!;
      expect(clearBtn).toBeTruthy();
      clearBtn.focus();
      expect(document.activeElement).toBe(clearBtn);

      clearBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('button[aria-label="Clear search query"]')).toBeNull();
      expect(document.activeElement).toBe(searchInput);

      // 2. Top Reset filters button -> #api-explorer-search
      const fnBtn = el.querySelector<HTMLButtonElement>('[data-testid="api-toggle-fn"]')!;
      fnBtn.click();
      fixture.detectChanges();

      const topResetBtn = el.querySelector<HTMLButtonElement>('[data-testid="api-reset-filters"]')!;
      expect(topResetBtn).toBeTruthy();
      topResetBtn.focus();
      expect(document.activeElement).toBe(topResetBtn);

      topResetBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('[data-testid="api-reset-filters"]')).toBeNull();
      expect(document.activeElement).toBe(searchInput);

      // 3. Empty-state Reset filters button -> #api-explorer-search
      searchInput.value = 'zzz-nonexistent-api-xyz';
      searchInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const emptyResetBtn = el.querySelector<HTMLButtonElement>(
        '[data-testid="api-explorer-empty"] button',
      )!;
      expect(emptyResetBtn).toBeTruthy();
      emptyResetBtn.focus();
      expect(document.activeElement).toBe(emptyResetBtn);

      emptyResetBtn.click();
      fixture.detectChanges();

      expect(el.querySelector('[data-testid="api-explorer-empty"]')).toBeNull();
      expect(document.activeElement).toBe(searchInput);

      // 4. Empty-state Switch to Angular v22 button -> #api-explorer-search
      TestBed.resetTestingModule();
      el.remove();
      setup({ status: 'experimental' }, AngularVersion.v21);
      const v21El = fixture.nativeElement as HTMLElement;
      document.body.appendChild(v21El);
      try {
        const v21SearchInput = v21El.querySelector<HTMLInputElement>('#api-explorer-search')!;
        const switchV22Btn = v21El.querySelector<HTMLButtonElement>(
          '[data-testid="api-switch-v22"]',
        )!;
        expect(switchV22Btn).toBeTruthy();
        switchV22Btn.focus();
        expect(document.activeElement).toBe(switchV22Btn);

        switchV22Btn.click();
        fixture.detectChanges();

        expect(v21El.querySelector('[data-testid="api-switch-v22"]')).toBeNull();
        expect(document.activeElement).toBe(v21SearchInput);
      } finally {
        v21El.remove();
      }
    } finally {
      el.remove();
    }
  });

  it('renders Stable and Experimental chips with counts on Angular v22 and hides zero-match Deprecated chip', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    const stableCount = cmp.allEntries().filter((e) => e.status === 'stable').length;
    const experimentalCount = cmp.allEntries().filter((e) => e.status === 'experimental').length;

    const stableChip = el.querySelector('[data-testid="api-status-stable"]') as HTMLButtonElement;
    const expChip = el.querySelector(
      '[data-testid="api-status-experimental"]',
    ) as HTMLButtonElement;

    expect(stableChip).toBeTruthy();
    expect(stableChip.textContent).toContain('Stable');
    expect(stableChip.textContent).toContain(String(stableCount));
    expect(expChip).toBeTruthy();
    expect(expChip.textContent).toContain('Experimental');
    expect(expChip.textContent).toContain(String(experimentalCount));
    expect(el.querySelector('[data-testid="api-status-deprecated"]')).toBeNull();
  });

  it('prevents deselecting the last active status chip instead of snapping back to defaults', () => {
    setup();
    const el = fixture.nativeElement as HTMLElement;
    const cmp = fixture.componentInstance;

    const stableChip = el.querySelector('[data-testid="api-status-stable"]') as HTMLButtonElement;
    const expChip = el.querySelector(
      '[data-testid="api-status-experimental"]',
    ) as HTMLButtonElement;

    // Deselect Experimental -> only Stable remains active
    expChip.click();
    fixture.detectChanges();

    expect(cmp.selectedStatuses()).toEqual(['stable']);
    expect(stableChip.getAttribute('aria-pressed')).toBe('true');
    expect(stableChip.getAttribute('aria-disabled')).toBe('true');
    expect(stableChip.getAttribute('title')).toContain('only active status filter');
    expect(expChip.getAttribute('aria-disabled')).toBeNull();

    // Clicking the last remaining active chip (Stable) is a no-op
    navigateSpy.mockClear();
    stableChip.click();
    fixture.detectChanges();

    expect(cmp.selectedStatuses()).toEqual(['stable']);
    expect(stableChip.getAttribute('aria-pressed')).toBe('true');
    expect(expChip.getAttribute('aria-pressed')).toBe('false');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('canonicalizes dropped version-incompatible pkg/type params and normalized URL params with replaceUrl without looping', () => {
    const realV21Packages = apiExplorerModels.buildPackageOptionsForVersion(AngularVersion.v21);
    const realV22Packages = apiExplorerModels.buildPackageOptionsForVersion(AngularVersion.v22);
    const v22OnlyPkg = 'ai';
    expect(realV22Packages.some((pkg) => pkg.id === v22OnlyPkg)).toBe(true);
    vi.spyOn(apiExplorerModels, 'buildPackageOptionsForVersion').mockImplementation((version) =>
      version === AngularVersion.v21
        ? realV21Packages.filter((pkg) => pkg.id !== v22OnlyPkg)
        : realV22Packages,
    );

    setup({ pkg: v22OnlyPkg, v: '22' }, AngularVersion.v22);
    const cmp = fixture.componentInstance;

    expect(cmp.selectedPackages()).toEqual([v22OnlyPkg]);
    expect(navigateSpy).not.toHaveBeenCalled();

    // Switch from Angular v22 to v21 while a v22-only ?pkg= is in the URL
    versionSignal.set(AngularVersion.v21);
    versionQueryParamsSignal.set({ v: '21' });
    queryParamMap$.next(convertToParamMap({ pkg: v22OnlyPkg, v: '21' }));
    fixture.detectChanges();

    expect(cmp.selectedPackages()).toEqual([]);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({
          pkg: null,
          type: null,
          status: null,
          exp: null,
          sort: null,
        }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    // Re-emitting the canonicalized query params does not trigger another navigation (no loop)
    navigateSpy.mockClear();
    queryParamMap$.next(convertToParamMap({ v: '21' }));
    fixture.detectChanges();
    expect(navigateSpy).not.toHaveBeenCalled();

    // Deduplicating and normalizing pkg, type, status, exp, sort canonicalizes once
    queryParamMap$.next(
      convertToParamMap({
        pkg: 'core,core,invalid-pkg',
        type: 'SERVICE,service,bogus',
        status: 'deprecated,stable',
        exp: '1',
        sort: 'package',
        v: '21',
      }),
    );
    fixture.detectChanges();

    expect(cmp.selectedPackages()).toEqual(['core']);
    expect(cmp.selectedSymbolKinds()).toEqual(['service']);
    expect(cmp.selectedStatuses()).toEqual(['stable', 'deprecated']);
    expect(cmp.sortBy()).toBe('package');
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({
          pkg: 'core',
          type: 'service',
          status: 'stable,deprecated',
          exp: null,
          sort: null,
        }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    // Re-emitting the canonical form does not re-navigate
    navigateSpy.mockClear();
    queryParamMap$.next(
      convertToParamMap({
        pkg: 'core',
        type: 'service',
        status: 'stable,deprecated',
        v: '21',
      }),
    );
    fixture.detectChanges();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('defers URL canonicalization when a router navigation is in progress and cancels pending sync on destroy', () => {
    vi.useFakeTimers();
    setup({}, AngularVersion.v22);
    const router = TestBed.inject(Router) as Router & {
      currentNavigation?: () => unknown;
    };
    router.currentNavigation = () => ({ id: 1 });

    navigateSpy.mockClear();
    queryParamMap$.next(convertToParamMap({ exp: '1', v: '21' }));
    fixture.detectChanges();

    // Does not call router.navigate synchronously while currentNavigation() is active
    expect(navigateSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(0);
    expect(navigateSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenLastCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({
          status: 'experimental',
          exp: null,
        }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );

    // Destroying the component before the deferred sync fires cancels it cleanly
    navigateSpy.mockClear();
    queryParamMap$.next(convertToParamMap({ exp: '1', v: '22' }));
    fixture.destroy();
    vi.advanceTimersByTime(0);
    expect(navigateSpy).not.toHaveBeenCalled();
  });
});
