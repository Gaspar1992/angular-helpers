import {
  Component,
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  isSignal,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  provideRouter,
  Router,
  RouterOutlet,
  RoutesRecognized,
  UrlSegment,
  UrlTree,
  withRouterConfig,
  type ActivatedRouteSnapshot,
  type Data,
  type Event as RouterEvent,
  type IsActiveMatchOptions,
  type Params,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  injectBreadcrumbs,
  injectFragment,
  injectIsActiveRoute,
  injectNavigationEnd,
  injectNavigationState,
  injectParams,
  injectQueryParams,
  injectRouteData,
  injectRouteTitle,
  LINKED_QUERY_PARAM_CONFIG,
  linkedQueryParam,
  paramToBoolean,
  paramToNumber,
  provideLinkedQueryParamConfig,
} from './index';

interface StubRouteController {
  route: Partial<ActivatedRoute>;
  params$: Subject<Params>;
  queryParams$: Subject<Params>;
  data$: Subject<Data>;
  fragment$: Subject<string | null>;
  emitParams: (next: Params) => void;
  emitQueryParams: (next: Params) => void;
  emitData: (next: Data) => void;
  emitFragment: (next: string | null) => void;
}

function createStubRoute(initial?: {
  params?: Params;
  queryParams?: Params;
  data?: Data;
  fragment?: string | null;
}): StubRouteController {
  const params$ = new Subject<Params>();
  const queryParams$ = new Subject<Params>();
  const data$ = new Subject<Data>();
  const fragment$ = new Subject<string | null>();

  const snapshot = {
    params: initial?.params ?? {},
    queryParams: initial?.queryParams ?? {},
    data: initial?.data ?? {},
    fragment: initial?.fragment ?? null,
  };

  const route = {
    snapshot,
    params: params$.asObservable(),
    queryParams: queryParams$.asObservable(),
    data: data$.asObservable(),
    fragment: fragment$.asObservable(),
  } as unknown as Partial<ActivatedRoute>;

  return {
    route,
    params$,
    queryParams$,
    data$,
    fragment$,
    emitParams: (next: Params) => {
      snapshot.params = next;
      params$.next(next);
    },
    emitQueryParams: (next: Params) => {
      snapshot.queryParams = next;
      queryParams$.next(next);
    },
    emitData: (next: Data) => {
      snapshot.data = next;
      data$.next(next);
    },
    emitFragment: (next: string | null) => {
      snapshot.fragment = next;
      fragment$.next(next);
    },
  };
}

describe('@angular-helpers/core/router', () => {
  describe('injectParams', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectParams()).toThrow();
    });

    it('reads initial snapshot params and updates reactively for whole-object and single-key forms', () => {
      const stub = createStubRoute({ params: { id: '42', slug: 'angular' } });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const allParams = injectParams();
        const transformedAll = injectParams({
          transform: (p) => `${p['slug'] ?? ''}:${p['id'] ?? ''}`,
        });
        const rawId = injectParams('id');
        const missingWithDefault = injectParams('missing', { defaultValue: 'fallback' });
        const numericId = injectParams('id', { transform: Number, defaultValue: 0 });
        const transformFn = vi.fn((v: string) => Number(v) * 2);
        const doubledOptional = injectParams('missingNum', { transform: transformFn });

        expect(allParams()).toEqual({ id: '42', slug: 'angular' });
        expect(transformedAll()).toBe('angular:42');
        expect(rawId()).toBe('42');
        expect(missingWithDefault()).toBe('fallback');
        expect(numericId()).toBe(42);
        expect(doubledOptional()).toBeUndefined();
        expect(transformFn).not.toHaveBeenCalled();

        stub.emitParams({ id: '99', slug: 'signals', missingNum: '5' });
        expect(allParams()).toEqual({ id: '99', slug: 'signals', missingNum: '5' });
        expect(transformedAll()).toBe('signals:99');
        expect(rawId()).toBe('99');
        expect(numericId()).toBe(99);
        expect(doubledOptional()).toBe(10);
        expect(transformFn).toHaveBeenCalledTimes(1);

        // Removing key falls back to defaultValue / undefined without calling transform
        stub.emitParams({});
        expect(rawId()).toBeUndefined();
        expect(numericId()).toBe(0);
        expect(doubledOptional()).toBeUndefined();
        expect(transformFn).toHaveBeenCalledTimes(1);
      });
    });

    it('supports explicit injector option and unsubscribes on DestroyRef teardown', () => {
      const stub = createStubRoute({ params: { id: '1' } });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const id = injectParams('id', { transform: Number, defaultValue: 0, injector: child });
      expect(id()).toBe(1);

      stub.emitParams({ id: '7' });
      expect(id()).toBe(7);

      child.destroy();
      stub.emitParams({ id: '99' });
      expect(id()).toBe(7);
    });

    it('returns stable readonly fallbacks when ActivatedRoute is absent (SSR / standalone)', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        const allParams = injectParams();
        const transformedAll = injectParams({ transform: (p) => Object.keys(p).length });
        const rawId = injectParams('id');
        const numericId = injectParams('id', { transform: Number, defaultValue: 0 });
        const defaultSlug = injectParams('slug', { defaultValue: 'default-slug' });

        expect(allParams()).toEqual({});
        expect(transformedAll()).toBe(0);
        expect(rawId()).toBeUndefined();
        expect(numericId()).toBe(0);
        expect(defaultSlug()).toBe('default-slug');
      });
    });

    it('handles partial ActivatedRoute without snapshot or stream safely', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: {} }],
      });

      TestBed.runInInjectionContext(() => {
        const id = injectParams('id', { defaultValue: 'none' });
        expect(id()).toBe('none');
      });
    });

    it('skips redundant transform and downstream computed evaluations on unrelated params emissions', () => {
      const stub = createStubRoute({ params: { id: '42', tab: 'overview' } });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const idTransform = vi.fn((v: string) => ({ id: Number(v) }));
        const missingTransform = vi.fn((v: string) => ({ value: v }));
        const allTransform = vi.fn((p: Params) => Object.keys(p).length);

        const id = injectParams('id', { transform: idTransform });
        const missing = injectParams('missing', {
          transform: missingTransform,
          defaultValue: { value: 'none' },
        });
        const allCount = injectParams({ transform: allTransform });

        let idComputedRuns = 0;
        let missingComputedRuns = 0;
        const idDerived = computed(() => {
          idComputedRuns++;
          return id()?.id;
        });
        const missingDerived = computed(() => {
          missingComputedRuns++;
          return missing().value;
        });

        const initialIdRef = id();
        expect(idDerived()).toBe(42);
        expect(missingDerived()).toBe('none');
        expect(allCount()).toBe(2);
        expect(idTransform).toHaveBeenCalledTimes(1);
        expect(missingTransform).not.toHaveBeenCalled();
        expect(allTransform).toHaveBeenCalledTimes(1);
        expect(idComputedRuns).toBe(1);
        expect(missingComputedRuns).toBe(1);

        // Unrelated param changes and nullish (undefined -> null) transition skip keyed transforms
        stub.emitParams({ id: '42', tab: 'details', extra: '1' });
        stub.emitParams({ id: '42', tab: 'settings', missing: null as unknown as string });

        expect(id()).toBe(initialIdRef);
        expect(idDerived()).toBe(42);
        expect(missingDerived()).toBe('none');
        expect(idTransform).toHaveBeenCalledTimes(1);
        expect(missingTransform).not.toHaveBeenCalled();
        expect(idComputedRuns).toBe(1);
        expect(missingComputedRuns).toBe(1);
        expect(allCount()).toBe(3);
        expect(allTransform).toHaveBeenCalledTimes(3);

        // Re-emitting the exact same record reference skips whole-record transform
        const sameRecord: Params = { id: '42', tab: 'same' };
        stub.emitParams(sameRecord);
        expect(allTransform).toHaveBeenCalledTimes(4);
        stub.emitParams(sameRecord);
        expect(allTransform).toHaveBeenCalledTimes(4);

        // Changing the watched key re-runs transform and notifies downstream computed
        stub.emitParams({ id: '99', tab: 'same' });
        expect(idDerived()).toBe(99);
        expect(idTransform).toHaveBeenCalledTimes(2);
        expect(idComputedRuns).toBe(2);
      });
    });
  });

  describe('injectQueryParams', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectQueryParams('page')).toThrow();
    });

    it('reads initial snapshot queryParams and updates reactively', () => {
      const stub = createStubRoute({ queryParams: { page: '2', sort: 'asc' } });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const all = injectQueryParams();
        const summary = injectQueryParams({
          transform: (q) => `${q['page'] ?? '1'}:${q['sort'] ?? 'desc'}`,
        });
        const page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
        const sort = injectQueryParams('sort', { defaultValue: 'desc' });
        const filter = injectQueryParams('filter');
        const limit = injectQueryParams('limit', { transform: Number });

        expect(all()).toEqual({ page: '2', sort: 'asc' });
        expect(summary()).toBe('2:asc');
        expect(page()).toBe(2);
        expect(sort()).toBe('asc');
        expect(filter()).toBeUndefined();
        expect(limit()).toBeUndefined();

        stub.emitQueryParams({ page: '5', filter: 'active', limit: '25' });
        expect(page()).toBe(5);
        expect(sort()).toBe('desc');
        expect(filter()).toBe('active');
        expect(limit()).toBe(25);
        expect(summary()).toBe('5:desc');
      });
    });

    it('supports explicit injector and missing ActivatedRoute fallback', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const injector = TestBed.inject(EnvironmentInjector);
      const page = injectQueryParams('page', { transform: Number, defaultValue: 1, injector });
      const all = injectQueryParams({ injector });

      expect(page()).toBe(1);
      expect(all()).toEqual({});
    });

    it('skips redundant transform and downstream computed evaluations on unrelated queryParams emissions', () => {
      const stub = createStubRoute({ queryParams: { filter: 'open', page: '1' } });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const filterTransform = vi.fn((v: string) => ({ filter: v }));
        const allTransform = vi.fn((q: Params) => ({ ...q }));

        const filter = injectQueryParams('filter', { transform: filterTransform });
        const absent = injectQueryParams('absent', { defaultValue: 'default' });
        const all = injectQueryParams({ transform: allTransform });

        let filterComputedRuns = 0;
        let absentComputedRuns = 0;
        const filterDerived = computed(() => {
          filterComputedRuns++;
          return filter()?.filter;
        });
        const absentDerived = computed(() => {
          absentComputedRuns++;
          return absent();
        });

        const initialFilterRef = filter();
        expect(filterDerived()).toBe('open');
        expect(absentDerived()).toBe('default');
        expect(all()).toEqual({ filter: 'open', page: '1' });
        expect(filterTransform).toHaveBeenCalledTimes(1);
        expect(allTransform).toHaveBeenCalledTimes(1);

        // Unrelated sibling updates and nullish transitions skip keyed work
        stub.emitQueryParams({ filter: 'open', page: '2' });
        stub.emitQueryParams({ filter: 'open', page: '3', absent: null as unknown as string });

        expect(filter()).toBe(initialFilterRef);
        expect(filterDerived()).toBe('open');
        expect(absentDerived()).toBe('default');
        expect(filterTransform).toHaveBeenCalledTimes(1);
        expect(filterComputedRuns).toBe(1);
        expect(absentComputedRuns).toBe(1);
        expect(allTransform).toHaveBeenCalledTimes(3);

        // Same record reference skips whole-record transform
        const sameRecord: Params = { filter: 'open', page: '4' };
        stub.emitQueryParams(sameRecord);
        expect(allTransform).toHaveBeenCalledTimes(4);
        stub.emitQueryParams(sameRecord);
        expect(allTransform).toHaveBeenCalledTimes(4);

        // Changing watched key updates transform and downstream computed
        stub.emitQueryParams({ filter: 'closed', page: '4' });
        expect(filterDerived()).toBe('closed');
        expect(filterTransform).toHaveBeenCalledTimes(2);
        expect(filterComputedRuns).toBe(2);
      });
    });
  });

  describe('injectRouteData', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectRouteData('title')).toThrow();
    });

    it('reads initial snapshot route data and updates reactively', () => {
      const stub = createStubRoute({ data: { title: 'Dashboard', requiresAuth: true } });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const all = injectRouteData();
        const keys = injectRouteData({ transform: (d) => Object.keys(d) });
        const title = injectRouteData<string>('title');
        const titleUpper = injectRouteData('title', {
          transform: (v: string) => v.toUpperCase(),
          defaultValue: 'UNTITLED',
        });
        const missingWithDefault = injectRouteData('section', { defaultValue: 'general' });
        const optionalTransformed = injectRouteData('count', {
          transform: (v: number) => v + 1,
        });

        expect(all()).toEqual({ title: 'Dashboard', requiresAuth: true });
        expect(keys()).toEqual(['title', 'requiresAuth']);
        expect(title()).toBe('Dashboard');
        expect(titleUpper()).toBe('DASHBOARD');
        expect(missingWithDefault()).toBe('general');
        expect(optionalTransformed()).toBeUndefined();

        stub.emitData({ title: 'Settings', count: 10 });
        expect(title()).toBe('Settings');
        expect(titleUpper()).toBe('SETTINGS');
        expect(optionalTransformed()).toBe(11);
      });
    });

    it('returns fallback values when ActivatedRoute is absent', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const injector = TestBed.inject(EnvironmentInjector);
      const title = injectRouteData('title', { defaultValue: 'Home', injector });
      const raw = injectRouteData<string>('title', { injector });
      const all = injectRouteData({ injector });

      expect(title()).toBe('Home');
      expect(raw()).toBeUndefined();
      expect(all()).toEqual({});
    });

    it('skips redundant transform and downstream computed evaluations on unrelated route data emissions', () => {
      const sharedMeta = { version: 1 };
      const stub = createStubRoute({ data: { meta: sharedMeta, title: 'Home' } });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const metaTransform = vi.fn((v: { version: number }) => ({ v: v.version }));
        const allTransform = vi.fn((d: Data) => Object.keys(d).length);

        const meta = injectRouteData('meta', { transform: metaTransform });
        const absent = injectRouteData('absent', { defaultValue: 'fallback' });
        const allCount = injectRouteData({ transform: allTransform });

        let metaComputedRuns = 0;
        let absentComputedRuns = 0;
        const metaDerived = computed(() => {
          metaComputedRuns++;
          return meta()?.v;
        });
        const absentDerived = computed(() => {
          absentComputedRuns++;
          return absent();
        });

        const initialMetaRef = meta();
        expect(metaDerived()).toBe(1);
        expect(absentDerived()).toBe('fallback');
        expect(allCount()).toBe(2);
        expect(metaTransform).toHaveBeenCalledTimes(1);
        expect(allTransform).toHaveBeenCalledTimes(1);

        // Unrelated data emissions with same meta reference and nullish absent key skip keyed work
        stub.emitData({ meta: sharedMeta, title: 'Dashboard', extra: true });
        stub.emitData({ meta: sharedMeta, title: 'Settings', absent: null });

        expect(meta()).toBe(initialMetaRef);
        expect(metaDerived()).toBe(1);
        expect(absentDerived()).toBe('fallback');
        expect(metaTransform).toHaveBeenCalledTimes(1);
        expect(metaComputedRuns).toBe(1);
        expect(absentComputedRuns).toBe(1);
        expect(allTransform).toHaveBeenCalledTimes(3);

        // Same record reference skips whole-record transform
        const sameData: Data = { meta: sharedMeta, title: 'Same' };
        stub.emitData(sameData);
        expect(allTransform).toHaveBeenCalledTimes(4);
        stub.emitData(sameData);
        expect(allTransform).toHaveBeenCalledTimes(4);

        // New meta reference updates transform and downstream computed
        stub.emitData({ meta: { version: 2 }, title: 'Same' });
        expect(metaDerived()).toBe(2);
        expect(metaTransform).toHaveBeenCalledTimes(2);
        expect(metaComputedRuns).toBe(2);
      });
    });
  });

  describe('injectFragment', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectFragment()).toThrow();
    });

    it('reads initial fragment and updates reactively with transform and defaultValue', () => {
      const stub = createStubRoute({ fragment: 'overview' });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const raw = injectFragment();
        const withDefault = injectFragment({ defaultValue: 'top' });
        const upper = injectFragment({ transform: (f) => f.toUpperCase() });
        const upperWithDefault = injectFragment({
          transform: (f) => f.toUpperCase(),
          defaultValue: 'TOP',
        });

        expect(raw()).toBe('overview');
        expect(withDefault()).toBe('overview');
        expect(upper()).toBe('OVERVIEW');
        expect(upperWithDefault()).toBe('OVERVIEW');

        stub.emitFragment(null);
        expect(raw()).toBeNull();
        expect(withDefault()).toBe('top');
        expect(upper()).toBeNull();
        expect(upperWithDefault()).toBe('TOP');

        stub.emitFragment('pricing');
        expect(raw()).toBe('pricing');
        expect(upper()).toBe('PRICING');
      });
    });

    it('supports explicit injector, DestroyRef cleanup, and missing ActivatedRoute fallback', () => {
      const stub = createStubRoute({ fragment: 'intro' });
      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const frag = injectFragment({ injector: child });
      expect(frag()).toBe('intro');

      child.destroy();
      stub.emitFragment('after-destroy');
      expect(frag()).toBe('intro');
    });

    it('returns fallback when ActivatedRoute is absent', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        expect(injectFragment()()).toBeNull();
        expect(injectFragment({ defaultValue: 'top' })()).toBe('top');
        expect(injectFragment({ transform: (v) => v.length })()).toBeNull();
      });
    });
  });

  describe('injectNavigationEnd', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectNavigationEnd()).toThrow();
    });

    it('initializes from Router.url and filters Router.events using instanceof NavigationEnd', () => {
      const events$ = new Subject<RouterEvent>();
      const mockRouter = {
        url: '/initial',
        events: events$.asObservable(),
      };

      TestBed.configureTestingModule({
        providers: [{ provide: Router, useValue: mockRouter }],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const navEnd = injectNavigationEnd({ injector: child });
      expect(navEnd()).toBeInstanceOf(NavigationEnd);
      expect(navEnd()?.url).toBe('/initial');
      expect(navEnd()?.urlAfterRedirects).toBe('/initial');

      // Non-NavigationEnd events are ignored
      events$.next(new NavigationStart(1, '/next'));
      expect(navEnd()?.url).toBe('/initial');

      // NavigationEnd updates the signal
      const completed = new NavigationEnd(1, '/next', '/next-redirected');
      events$.next(completed);
      expect(navEnd()).toBe(completed);
      expect(navEnd()?.urlAfterRedirects).toBe('/next-redirected');

      // DestroyRef unsubscribes
      child.destroy();
      events$.next(new NavigationEnd(2, '/after-destroy', '/after-destroy'));
      expect(navEnd()).toBe(completed);
    });

    it('returns null when Router is absent or has an empty url', () => {
      const serverInjector = Injector.create({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });
      expect(injectNavigationEnd({ injector: serverInjector })()).toBeNull();

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: Router, useValue: null },
        ],
      });

      TestBed.runInInjectionContext(() => {
        expect(injectNavigationEnd()()).toBeNull();
      });

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [{ provide: Router, useValue: { url: '' } }],
      });

      TestBed.runInInjectionContext(() => {
        expect(injectNavigationEnd()()).toBeNull();
      });
    });
  });

  describe('provideRouter integration', () => {
    @Component({
      selector: 'test-nested-child',
      template: `<p>{{ id() }}-{{ page() }}-{{ title() }}-{{ fragment() }}</p>`,
    })
    class NestedChildComponent {
      readonly id = injectParams('id', { transform: Number, defaultValue: 0 });
      readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
      readonly title = injectRouteData('title', { defaultValue: 'Default' });
      readonly fragment = injectFragment({ defaultValue: 'none' });
      readonly navEnd = injectNavigationEnd();
    }

    @Component({
      selector: 'test-detail-host',
      imports: [NestedChildComponent],
      template: `<test-nested-child />`,
    })
    class DetailHostComponent {}

    it('reads params, queryParams, route data, fragment, and NavigationEnd across real navigations', async () => {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            {
              path: 'items/:id',
              component: DetailHostComponent,
              data: { title: 'Item Detail' },
            },
          ]),
        ],
      });

      const harness = await RouterTestingHarness.create();
      const host = await harness.navigateByUrl('/items/42?page=3#specs', DetailHostComponent);
      expect(host).toBeTruthy();

      const childEl = harness.routeDebugElement?.children[0];
      const child = childEl?.componentInstance as NestedChildComponent;

      expect(child.id()).toBe(42);
      expect(child.page()).toBe(3);
      expect(child.title()).toBe('Item Detail');
      expect(child.fragment()).toBe('specs');
      expect(child.navEnd()).toBeInstanceOf(NavigationEnd);
      expect(child.navEnd()?.urlAfterRedirects).toBe('/items/42?page=3#specs');

      await harness.navigateByUrl('/items/100?page=7#reviews', DetailHostComponent);
      expect(child.id()).toBe(100);
      expect(child.page()).toBe(7);
      expect(child.fragment()).toBe('reviews');
      expect(child.navEnd()?.urlAfterRedirects).toBe('/items/100?page=7#reviews');
    });
  });

  describe('paramToNumber', () => {
    it('parses valid numbers and falls back to null when defaultValue is omitted', () => {
      const parse = paramToNumber();
      expect(parse('42')).toBe(42);
      expect(parse('0')).toBe(0);
      expect(parse('-3.5')).toBe(-3.5);
      expect(parse(null)).toBeNull();
      expect(parse('')).toBeNull();
      expect(parse('   ')).toBeNull();
      expect(parse('not-a-number')).toBeNull();
    });

    it('falls back to defaultValue when absent, empty, or NaN', () => {
      const parse = paramToNumber({ defaultValue: 1 });
      expect(parse('5')).toBe(5);
      expect(parse('0')).toBe(0);
      expect(parse(null)).toBe(1);
      expect(parse('')).toBe(1);
      expect(parse('abc')).toBe(1);
    });
  });

  describe('paramToBoolean', () => {
    it('parses "true" and "false" and falls back to null when defaultValue is omitted', () => {
      const parse = paramToBoolean();
      expect(parse('true')).toBe(true);
      expect(parse('false')).toBe(false);
      expect(parse(null)).toBeNull();
      expect(parse('')).toBeNull();
      expect(parse('1')).toBeNull();
      expect(parse('yes')).toBeNull();
    });

    it('falls back to defaultValue when absent or unrecognized', () => {
      const parse = paramToBoolean({ defaultValue: false });
      expect(parse('true')).toBe(true);
      expect(parse('false')).toBe(false);
      expect(parse(null)).toBe(false);
      expect(parse('invalid')).toBe(false);
    });
  });

  describe('linkedQueryParam', () => {
    const flushMicrotasks = (): Promise<void> => Promise.resolve();

    it('throws when called outside an injection context without an injector option', () => {
      expect(() => linkedQueryParam('q')).toThrow();
    });

    it('reads initial query params, supports set/update synchronously, and writes via Router.navigate', async () => {
      const stub = createStubRoute({ queryParams: { q: 'angular', page: '2', compact: 'true' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      await TestBed.runInInjectionContext(async () => {
        const q = linkedQueryParam('q');
        const page = linkedQueryParam('page', { parse: paramToNumber({ defaultValue: 1 }) });
        const compact = linkedQueryParam('compact', {
          parse: paramToBoolean({ defaultValue: false }),
        });

        expect(isSignal(q)).toBe(true);
        expect(q()).toBe('angular');
        expect(page()).toBe(2);
        expect(compact()).toBe(true);

        page.update((current) => current + 1);
        expect(page()).toBe(3);
        expect(navigate).not.toHaveBeenCalled();

        await flushMicrotasks();
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith([], {
          queryParams: { page: '3' },
          queryParamsHandling: 'merge',
        });

        compact.set(false);
        expect(compact()).toBe(false);
        await flushMicrotasks();
        expect(navigate).toHaveBeenCalledTimes(2);
        expect(navigate).toHaveBeenLastCalledWith([], {
          queryParams: { compact: 'false' },
          queryParamsHandling: 'merge',
        });
      });
    });

    it('batches synchronous writes to multiple linkedQueryParam signals into one Router.navigate call', async () => {
      const stub = createStubRoute({ queryParams: { q: 'signals', topic: 'core' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      await TestBed.runInInjectionContext(async () => {
        const search = linkedQueryParam('q', {
          defaultValue: '',
          stringify: (v) => v.trim() || null,
          replaceUrl: true,
        });
        const topic = linkedQueryParam<'all' | 'core' | 'router'>('topic', {
          defaultValue: () => 'all',
          stringify: (v) => (v === 'all' ? undefined : v),
          replaceUrl: true,
        });

        expect(search()).toBe('signals');
        expect(topic()).toBe('core');

        // Clear both filters synchronously in one handler
        search.set('   ');
        topic.set('all');

        expect(search()).toBe('   ');
        expect(topic()).toBe('all');
        expect(navigate).not.toHaveBeenCalled();

        await flushMicrotasks();
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith([], {
          queryParams: { q: null, topic: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });
    });

    it('clears query parameter with null when signal is set to null or undefined', async () => {
      const stub = createStubRoute({ queryParams: { filter: 'active', page: '4' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      await TestBed.runInInjectionContext(async () => {
        const filter = linkedQueryParam('filter');
        const page = linkedQueryParam('page', { parse: paramToNumber() });

        filter.set(null);
        page.set(null);

        await flushMicrotasks();
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith([], {
          queryParams: { filter: null, page: null },
          queryParamsHandling: 'merge',
        });
      });
    });

    it('recomputes when external ActivatedRoute.queryParams updates occur and handles arrays', () => {
      const stub = createStubRoute({ queryParams: { tag: ['first', 'second'], page: '3' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      TestBed.runInInjectionContext(() => {
        const tag = linkedQueryParam('tag');
        const page = linkedQueryParam('page', { parse: paramToNumber(), defaultValue: 1 });
        const customParsed = linkedQueryParam('emptyArr', {
          parse: (v) => (v ? v.toUpperCase() : null),
          defaultValue: 'NONE',
        });

        expect(tag()).toBe('first');
        expect(page()).toBe(3);
        expect(customParsed()).toBe('NONE');

        // Local override then external reset back to empty params
        page.set(9);
        expect(page()).toBe(9);

        stub.emitQueryParams({ tag: 'updated', emptyArr: [], page: 'invalid' });
        expect(tag()).toBe('updated');
        expect(page()).toBe(1);
        expect(customParsed()).toBe('NONE');

        stub.emitQueryParams({});
        expect(tag()).toBeNull();
        expect(page()).toBe(1);
      });
    });

    it('supports reactive source signal and custom equal function', () => {
      const stub = createStubRoute({ queryParams: { tab: 'api' } });
      const defaultTab = signal('overview');
      const defaultPage = signal(1);

      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const tab = linkedQueryParam('tab', { source: defaultTab });
        const page = linkedQueryParam('page', {
          source: defaultPage,
          parse: paramToNumber(),
        });

        // URL wins on initial load when present; source wins when absent
        expect(tab()).toBe('api');
        expect(page()).toBe(1);

        // Updating source updates linked signal
        defaultTab.set('examples');
        expect(tab()).toBe('examples');

        // External URL change overrides again
        stub.emitQueryParams({ tab: 'guide', page: 'not-a-num' });
        expect(tab()).toBe('guide');
        expect(page()).toBe(1);

        // Custom equality prevents downstream recomputation for case-insensitive equal strings
        let computeCount = 0;
        const insensitive = linkedQueryParam('mode', {
          defaultValue: 'light',
          equal: (a, b) => a.toLowerCase() === b.toLowerCase(),
        });
        const label = computed(() => {
          computeCount++;
          return insensitive().toUpperCase();
        });

        expect(label()).toBe('LIGHT');
        expect(computeCount).toBe(1);

        stub.emitQueryParams({ mode: 'LIGHT' });
        expect(label()).toBe('LIGHT');
        expect(computeCount).toBe(1);

        stub.emitQueryParams({ mode: 'dark' });
        expect(label()).toBe('DARK');
        expect(computeCount).toBe(2);
      });
    });

    it('applies provideLinkedQueryParamConfig defaults and allows per-call overrides', async () => {
      const stub = createStubRoute({ queryParams: {} });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
          provideLinkedQueryParamConfig({
            replaceUrl: true,
            preserveFragment: true,
            onSameUrlNavigation: 'reload',
          }),
        ],
      });

      expect(TestBed.inject(LINKED_QUERY_PARAM_CONFIG)).toEqual({
        replaceUrl: true,
        preserveFragment: true,
        onSameUrlNavigation: 'reload',
      });

      const { q, page } = TestBed.runInInjectionContext(() => ({
        q: linkedQueryParam('q', { defaultValue: '' }),
        page: linkedQueryParam('page', {
          parse: paramToNumber({ defaultValue: 1 }),
          replaceUrl: false,
          skipLocationChange: true,
          queryParamsHandling: '',
        }),
      }));

      q.set('test');

      await flushMicrotasks();
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith([], {
        queryParams: { q: 'test' },
        queryParamsHandling: 'merge',
        replaceUrl: true,
        preserveFragment: true,
        onSameUrlNavigation: 'reload',
      });

      // Per-call options override global config
      page.set(2);

      await flushMicrotasks();
      expect(navigate).toHaveBeenCalledTimes(2);
      expect(navigate).toHaveBeenLastCalledWith([], {
        queryParams: { page: '2' },
        queryParamsHandling: '',
        replaceUrl: false,
        skipLocationChange: true,
        preserveFragment: true,
        onSameUrlNavigation: 'reload',
      });
    });

    it('supports explicit injector, DestroyRef cleanup, and bare Injector.create fallback batching', async () => {
      const stub = createStubRoute({ queryParams: { page: '1' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const page = linkedQueryParam('page', {
        parse: paramToNumber({ defaultValue: 1 }),
        injector: child,
      });
      expect(page()).toBe(1);

      stub.emitQueryParams({ page: '4' });
      expect(page()).toBe(4);

      child.destroy();
      stub.emitQueryParams({ page: '99' });
      expect(page()).toBe(4);

      // Bare Injector.create without EnvironmentInjector still batches via WeakMap fallback
      const bareNavigate = vi.fn().mockResolvedValue(true);
      const bareInjector = Injector.create({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate: bareNavigate } },
        ],
      });

      const a = linkedQueryParam('a', { injector: bareInjector });
      const b = linkedQueryParam('b', { injector: bareInjector });
      a.set('1');
      b.set('2');

      await flushMicrotasks();
      expect(bareNavigate).toHaveBeenCalledTimes(1);
      expect(bareNavigate).toHaveBeenCalledWith([], {
        queryParams: { a: '1', b: '2' },
        queryParamsHandling: 'merge',
      });
    });

    it('falls back to a local writable signal under SSR or when ActivatedRoute/Router are absent', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      await TestBed.runInInjectionContext(async () => {
        const raw = linkedQueryParam('q');
        const withDefault = linkedQueryParam('topic', { defaultValue: 'all' });
        const parsed = linkedQueryParam('page', { parse: paramToNumber({ defaultValue: 1 }) });

        expect(raw()).toBeNull();
        expect(withDefault()).toBe('all');
        expect(parsed()).toBe(1);

        raw.set('ssr-query');
        withDefault.set('core');
        parsed.update((p) => p + 1);

        await flushMicrotasks();
        expect(raw()).toBe('ssr-query');
        expect(withDefault()).toBe('core');
        expect(parsed()).toBe(2);
      });
    });

    it('syncs two-way with real Angular Router across batched writes and external navigations', async () => {
      @Component({
        selector: 'test-linked-filters',
        template: `<p>{{ q() }}|{{ page() }}|{{ compact() }}</p>`,
      })
      class LinkedFiltersComponent {
        readonly q = linkedQueryParam('q', {
          defaultValue: '',
          stringify: (v) => v.trim() || null,
          replaceUrl: true,
        });
        readonly page = linkedQueryParam('page', {
          parse: paramToNumber({ defaultValue: 1 }),
          stringify: (v) => (v <= 1 ? null : String(v)),
        });
        readonly compact = linkedQueryParam('compact', {
          parse: paramToBoolean({ defaultValue: false }),
        });

        clearFilters(): void {
          this.q.set('');
          this.page.set(1);
          this.compact.set(false);
        }
      }

      TestBed.configureTestingModule({
        providers: [provideRouter([{ path: 'items/:id', component: LinkedFiltersComponent }])],
      });

      const router = TestBed.inject(Router);
      const navigateSpy = vi.spyOn(router, 'navigate');
      const harness = await RouterTestingHarness.create();
      const cmp = await harness.navigateByUrl(
        '/items/42?q=angular&page=3&compact=true',
        LinkedFiltersComponent,
      );

      expect(cmp.q()).toBe('angular');
      expect(cmp.page()).toBe(3);
      expect(cmp.compact()).toBe(true);

      navigateSpy.mockClear();
      cmp.clearFilters();
      expect(cmp.q()).toBe('');
      expect(cmp.page()).toBe(1);
      expect(cmp.compact()).toBe(false);

      await flushMicrotasks();
      expect(navigateSpy).toHaveBeenCalledTimes(1);
      await navigateSpy.mock.results[0]?.value;
      expect(router.url).toBe('/items/42?compact=false');

      // External navigation updates all writable signals
      await harness.navigateByUrl(
        '/items/42?q=signals&page=5&compact=true',
        LinkedFiltersComponent,
      );
      expect(cmp.q()).toBe('signals');
      expect(cmp.page()).toBe(5);
      expect(cmp.compact()).toBe(true);
    });

    it('skips redundant parse, defaultValue factory, and downstream computed evaluations on unrelated queryParams emissions', () => {
      const stub = createStubRoute({ queryParams: { tags: 'angular,signals', q: 'init' } });
      const sourceTab = signal('overview');

      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stub.route }],
      });

      TestBed.runInInjectionContext(() => {
        const parseTags = vi.fn((v: string | null) => (v ? v.split(',') : []));
        const defaultFactory = vi.fn(() => ({ label: 'default' }));
        const parseTab = vi.fn((v: string | null) => (v ? v.toUpperCase() : null));

        const tags = linkedQueryParam('tags', { parse: parseTags });
        const missing = linkedQueryParam('missing', {
          parse: (v) => (v ? { label: v } : null),
          defaultValue: defaultFactory,
        });
        const tab = linkedQueryParam('tab', { source: sourceTab, parse: parseTab });

        let tagsComputedRuns = 0;
        let missingComputedRuns = 0;
        const tagsCount = computed(() => {
          tagsComputedRuns++;
          return tags().length;
        });
        const missingLabel = computed(() => {
          missingComputedRuns++;
          return missing().label;
        });

        const initialTagsRef = tags();
        const initialMissingRef = missing();
        expect(tagsCount()).toBe(2);
        expect(missingLabel()).toBe('default');
        expect(tab()).toBe('overview');
        expect(parseTags).toHaveBeenCalledTimes(1);
        expect(defaultFactory).toHaveBeenCalledTimes(1);
        expect(tagsComputedRuns).toBe(1);
        expect(missingComputedRuns).toBe(1);

        // Unrelated query parameter emissions do not re-parse or re-run defaultValue() or computed()
        for (let i = 0; i < 10; i++) {
          stub.emitQueryParams({
            tags: 'angular,signals',
            q: `search-${i}`,
            missing: i % 2 === 0 ? undefined : (null as unknown as string),
          });
        }

        expect(tags()).toBe(initialTagsRef);
        expect(missing()).toBe(initialMissingRef);
        expect(tagsCount()).toBe(2);
        expect(missingLabel()).toBe('default');
        expect(parseTags).toHaveBeenCalledTimes(1);
        expect(defaultFactory).toHaveBeenCalledTimes(1);
        expect(tagsComputedRuns).toBe(1);
        expect(missingComputedRuns).toBe(1);

        // Reactive source updates still reset the signal even when raw query param did not change
        sourceTab.set('api');
        expect(tab()).toBe('api');

        // Local set() override is preserved across unrelated sibling emissions
        tags.set(['custom']);
        expect(tagsCount()).toBe(1);
        expect(tagsComputedRuns).toBe(2);
        stub.emitQueryParams({ tags: 'angular,signals', q: 'after-local-set' });
        expect(tags()).toEqual(['custom']);
        expect(parseTags).toHaveBeenCalledTimes(1);
        expect(tagsComputedRuns).toBe(2);

        // Changing the watched key re-parses and notifies downstream computed
        stub.emitQueryParams({ tags: 'router,core,signals', q: 'after-local-set' });
        expect(tags()).toEqual(['router', 'core', 'signals']);
        expect(tagsCount()).toBe(3);
        expect(parseTags).toHaveBeenCalledTimes(2);
        expect(tagsComputedRuns).toBe(3);
      });
    });

    it('syncs reactive source resets to real Router eagerly, preserves initial URL, and resists sibling emissions', async () => {
      @Component({
        selector: 'test-source-sync',
        template: `<p>{{ tab() }}|{{ sort() }}</p>`,
      })
      class SourceSyncComponent {
        readonly defaultTab = signal('overview');
        readonly defaultPage = signal(1);
        readonly tab = linkedQueryParam('tab', { source: this.defaultTab });
        // Intentionally not read in the template to verify eager URL sync without prior reads
        readonly unreadPage = linkedQueryParam('page', {
          source: this.defaultPage,
          parse: paramToNumber(),
        });
        readonly sort = linkedQueryParam('sort', { defaultValue: 'asc' });
      }

      TestBed.configureTestingModule({
        providers: [provideRouter([{ path: 'docs', component: SourceSyncComponent }])],
      });

      const router = TestBed.inject(Router);
      const navigateSpy = vi.spyOn(router, 'navigate');
      const harness = await RouterTestingHarness.create();
      const cmp = await harness.navigateByUrl('/docs?tab=api&page=3&sort=asc', SourceSyncComponent);

      // Initial load: URL wins and zero Router.navigate calls occur after initial navigation
      navigateSpy.mockClear();
      harness.detectChanges();
      await flushMicrotasks();
      expect(cmp.tab()).toBe('api');
      expect(navigateSpy).not.toHaveBeenCalled();

      // Updating reactive sources eagerly syncs both read and unread signals to the URL
      cmp.defaultTab.set('examples');
      cmp.defaultPage.set(2);
      harness.detectChanges();
      await flushMicrotasks();

      expect(navigateSpy).toHaveBeenCalledTimes(1);
      await navigateSpy.mock.results[0]?.value;
      expect(router.url).toBe('/docs?tab=examples&page=2&sort=asc');
      expect(cmp.tab()).toBe('examples');
      expect(cmp.unreadPage()).toBe(2);

      // Sibling query parameter update does not revert source-reset signals
      navigateSpy.mockClear();
      cmp.sort.set('desc');
      await flushMicrotasks();
      expect(navigateSpy).toHaveBeenCalledTimes(1);
      await navigateSpy.mock.results[0]?.value;
      expect(router.url).toBe('/docs?tab=examples&page=2&sort=desc');
      expect(cmp.tab()).toBe('examples');
      expect(cmp.unreadPage()).toBe(2);
    });

    it('preserves source-reset state across unrelated sibling queryParams emissions before navigation settles', async () => {
      const stub = createStubRoute({ queryParams: { tab: 'api', sort: 'asc' } });
      const navigate = vi.fn().mockResolvedValue(true);
      const defaultTab = signal('overview');

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      const tab = TestBed.runInInjectionContext(() =>
        linkedQueryParam('tab', { source: defaultTab }),
      );

      // Initial load keeps URL value with zero navigations
      TestBed.tick();
      await flushMicrotasks();
      expect(navigate).not.toHaveBeenCalled();

      // Source reset updates both unread signal and Router even before URL emits
      defaultTab.set('examples');
      TestBed.tick();
      await flushMicrotasks();
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith([], {
        queryParams: { tab: 'examples' },
        queryParamsHandling: 'merge',
      });
      expect(tab()).toBe('examples');

      // Sibling query parameter emission with stale tab value must not revert source-reset signal
      stub.emitQueryParams({ tab: 'api', sort: 'desc' });
      expect(tab()).toBe('examples');
    });

    it('suppresses Router.navigate on no-op set() and update() writes respecting custom equal', async () => {
      const stub = createStubRoute({ queryParams: { page: '3', mode: 'light' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      await TestBed.runInInjectionContext(async () => {
        const page = linkedQueryParam('page', { parse: paramToNumber({ defaultValue: 1 }) });
        const mode = linkedQueryParam('mode', {
          defaultValue: 'light',
          equal: (a, b) => a.toLowerCase() === b.toLowerCase(),
        });

        page.set(3);
        page.update((v) => v);
        mode.set('LIGHT');
        mode.update((v) => v.toUpperCase());

        await flushMicrotasks();
        expect(navigate).not.toHaveBeenCalled();

        // Actual changes still navigate
        page.set(4);
        mode.set('dark');
        await flushMicrotasks();
        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith([], {
          queryParams: { page: '4', mode: 'dark' },
          queryParamsHandling: 'merge',
        });
      });
    });

    it('cancels pending microtask writes on DestroyRef destruction without canceling sibling live signals', async () => {
      const stub = createStubRoute({ queryParams: { a: '1', b: '2' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      const parent = TestBed.inject(EnvironmentInjector);

      // 1. All pending entries canceled -> zero Router.navigate calls
      const soloInjector = createEnvironmentInjector([], parent);
      const solo = linkedQueryParam('a', { injector: soloInjector });
      solo.set('10');
      soloInjector.destroy();

      await flushMicrotasks();
      expect(navigate).not.toHaveBeenCalled();

      // Writes after destruction also schedule zero navigations
      solo.set('20');
      await flushMicrotasks();
      expect(navigate).not.toHaveBeenCalled();

      // 2. Destroying one injector cancels only its entry and config; sibling live signal still flushes
      const doomedInjector = createEnvironmentInjector([], parent);
      const liveInjector = createEnvironmentInjector([], parent);

      const doomed = linkedQueryParam('a', {
        injector: doomedInjector,
        replaceUrl: true,
      });
      const live = linkedQueryParam('b', {
        injector: liveInjector,
      });

      doomed.set('99');
      live.set('42');
      doomedInjector.destroy();

      await flushMicrotasks();
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith([], {
        queryParams: { b: '42' },
        queryParamsHandling: 'merge',
      });

      liveInjector.destroy();
    });

    it('does not throw in bare Injector.create when source and Router are both provided', async () => {
      const stub = createStubRoute({ queryParams: { tab: 'api' } });
      const navigate = vi.fn().mockResolvedValue(true);
      const defaultTab = signal('overview');

      const bareInjector = Injector.create({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      const tab = linkedQueryParam('tab', {
        source: defaultTab,
        injector: bareInjector,
      });

      expect(tab()).toBe('api');
      defaultTab.set('examples');
      expect(tab()).toBe('examples');
      await flushMicrotasks();
    });

    it('cancels a component signal pending write when the component is destroyed before microtask flush', async () => {
      @Component({
        selector: 'test-filter-page',
        template: `<p>{{ filter() }}</p>`,
      })
      class FilterPageComponent {
        readonly filter = linkedQueryParam('filter', { defaultValue: 'all' });
      }

      const stub = createStubRoute({ queryParams: { filter: 'active' } });
      const navigate = vi.fn().mockResolvedValue(true);

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: stub.route },
          { provide: Router, useValue: { navigate } },
        ],
      });

      const fixture = TestBed.createComponent(FilterPageComponent);
      fixture.detectChanges();
      expect(fixture.componentInstance.filter()).toBe('active');

      fixture.componentInstance.filter.set('archived');
      fixture.destroy();
      await flushMicrotasks();

      expect(navigate).not.toHaveBeenCalled();
    });
  });

  describe('injectNavigationState', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectNavigationState()).toThrow();
    });

    it('tracks idle, navigating, succeeded, cancelled, errored, and skipped lifecycle transitions', () => {
      const events$ = new Subject<RouterEvent>();
      const mockRouter = {
        url: '/initial',
        events: events$.asObservable(),
      };

      TestBed.configureTestingModule({
        providers: [{ provide: Router, useValue: mockRouter }],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const nav = injectNavigationState({ injector: child });
      expect(nav.status()).toBe('idle');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.url()).toBe('/initial');
      expect(nav.targetUrl()).toBeNull();
      expect(nav.error()).toBeNull();
      expect(nav.event()).toBeNull();

      // Unrelated router events are ignored
      events$.next(new RoutesRecognized(1, '/next', '/next', {} as never));
      expect(nav.status()).toBe('idle');
      expect(nav.event()).toBeNull();

      // NavigationStart -> navigating
      const start1 = new NavigationStart(1, '/dashboard');
      events$.next(start1);
      expect(nav.status()).toBe('navigating');
      expect(nav.isNavigating()).toBe(true);
      expect(nav.url()).toBe('/initial');
      expect(nav.targetUrl()).toBe('/dashboard');
      expect(nav.error()).toBeNull();
      expect(nav.event()).toBe(start1);

      // NavigationEnd -> succeeded
      const end1 = new NavigationEnd(1, '/dashboard', '/dashboard/overview');
      events$.next(end1);
      expect(nav.status()).toBe('succeeded');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.url()).toBe('/dashboard/overview');
      expect(nav.targetUrl()).toBeNull();
      expect(nav.error()).toBeNull();
      expect(nav.event()).toBe(end1);

      // NavigationCancel -> cancelled
      events$.next(new NavigationStart(2, '/admin'));
      const cancel2 = new NavigationCancel(2, '/admin', 'guard denied');
      events$.next(cancel2);
      expect(nav.status()).toBe('cancelled');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.url()).toBe('/dashboard/overview');
      expect(nav.targetUrl()).toBeNull();
      expect(nav.error()).toBeNull();
      expect(nav.event()).toBe(cancel2);

      // NavigationError -> errored with error payload
      const boom = new Error('Resolver failed');
      events$.next(new NavigationStart(3, '/broken'));
      const error3 = new NavigationError(3, '/broken', boom);
      events$.next(error3);
      expect(nav.status()).toBe('errored');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.url()).toBe('/dashboard/overview');
      expect(nav.targetUrl()).toBeNull();
      expect(nav.error()).toBe(boom);
      expect(nav.event()).toBe(error3);

      // Subsequent NavigationStart clears previous error
      const start4 = new NavigationStart(4, '/dashboard/overview');
      events$.next(start4);
      expect(nav.status()).toBe('navigating');
      expect(nav.error()).toBeNull();

      // NavigationSkipped -> skipped
      const skipped4 = new NavigationSkipped(4, '/dashboard/overview', 'same url');
      events$.next(skipped4);
      expect(nav.status()).toBe('skipped');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.targetUrl()).toBeNull();
      expect(nav.error()).toBeNull();
      expect(nav.event()).toBe(skipped4);

      // DestroyRef teardown unsubscribes cleanly
      expect(events$.observed).toBe(true);
      child.destroy();
      expect(events$.observed).toBe(false);

      events$.next(new NavigationStart(5, '/after-destroy'));
      expect(nav.status()).toBe('skipped');
      expect(nav.event()).toBe(skipped4);
    });

    it('returns stable idle fallbacks when Router or Router.events is absent (SSR / partial mock)', () => {
      const serverInjector = Injector.create({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });
      const navAbsent = injectNavigationState({ injector: serverInjector });
      expect(navAbsent.status()).toBe('idle');
      expect(navAbsent.isNavigating()).toBe(false);
      expect(navAbsent.url()).toBeNull();
      expect(navAbsent.targetUrl()).toBeNull();
      expect(navAbsent.error()).toBeNull();
      expect(navAbsent.event()).toBeNull();

      TestBed.configureTestingModule({
        providers: [{ provide: Router, useValue: { url: '/ssr-path' } }],
      });
      TestBed.runInInjectionContext(() => {
        const navNoEvents = injectNavigationState();
        expect(navNoEvents.status()).toBe('idle');
        expect(navNoEvents.isNavigating()).toBe(false);
        expect(navNoEvents.url()).toBe('/ssr-path');
      });
    });

    it('tracks real provideRouter navigations including guard cancellation and resolver errors', async () => {
      @Component({
        selector: 'test-nav-page',
        template: `<p>page</p>`,
      })
      class NavPageComponent {}

      const resolverError = new Error('load failed');

      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            { path: 'home', component: NavPageComponent },
            { path: 'blocked', component: NavPageComponent, canActivate: [() => false] },
            {
              path: 'failing',
              component: NavPageComponent,
              resolve: {
                item: () => {
                  throw resolverError;
                },
              },
            },
          ]),
        ],
      });

      const nav = TestBed.runInInjectionContext(() => injectNavigationState());
      const router = TestBed.inject(Router);

      await router.navigateByUrl('/home');
      expect(nav.status()).toBe('succeeded');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.url()).toBe('/home');
      expect(nav.event()).toBeInstanceOf(NavigationEnd);

      await router.navigateByUrl('/blocked');
      expect(nav.status()).toBe('cancelled');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.url()).toBe('/home');
      expect(nav.event()).toBeInstanceOf(NavigationCancel);

      await expect(router.navigateByUrl('/failing')).rejects.toThrow('load failed');
      expect(nav.status()).toBe('errored');
      expect(nav.isNavigating()).toBe(false);
      expect(nav.error()).toBe(resolverError);
      expect(nav.event()).toBeInstanceOf(NavigationError);
    });
  });

  describe('injectRouteTitle', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectRouteTitle()).toThrow();
    });

    it('initializes from ActivatedRoute.snapshot.title and updates reactively with transform and defaultValue', () => {
      const title$ = new Subject<string | undefined>();
      const snapshot: { title?: string } = { title: 'Dashboard' };
      const stubRoute = {
        snapshot,
        title: title$.asObservable(),
      } as unknown as Partial<ActivatedRoute>;

      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stubRoute }],
      });

      TestBed.runInInjectionContext(() => {
        const transformFn = vi.fn((t: string) => t.toUpperCase());
        const raw = injectRouteTitle();
        const withDefault = injectRouteTitle({ defaultValue: 'Home' });
        const upper = injectRouteTitle({ transform: transformFn });
        const upperDefault = injectRouteTitle({
          transform: (t) => `Page: ${t}`,
          defaultValue: 'Page: Home',
        });

        expect(raw()).toBe('Dashboard');
        expect(withDefault()).toBe('Dashboard');
        expect(upper()).toBe('DASHBOARD');
        expect(upperDefault()).toBe('Page: Dashboard');
        expect(transformFn).toHaveBeenCalledTimes(1);

        // Emitting identical value skips redundant transform
        title$.next('Dashboard');
        expect(transformFn).toHaveBeenCalledTimes(1);

        // Emitting undefined falls back to defaultValue / undefined without calling transform
        snapshot.title = undefined;
        title$.next(undefined);
        expect(raw()).toBeUndefined();
        expect(withDefault()).toBe('Home');
        expect(upper()).toBeUndefined();
        expect(upperDefault()).toBe('Page: Home');
        expect(transformFn).toHaveBeenCalledTimes(1);

        // Emitting a new title updates all signals
        snapshot.title = 'Settings';
        title$.next('Settings');
        expect(raw()).toBe('Settings');
        expect(withDefault()).toBe('Settings');
        expect(upper()).toBe('SETTINGS');
        expect(upperDefault()).toBe('Page: Settings');
        expect(transformFn).toHaveBeenCalledTimes(2);
      });
    });

    it('supports explicit injector and unsubscribes on DestroyRef teardown', () => {
      const title$ = new Subject<string | undefined>();
      const stubRoute = {
        snapshot: { title: 'Overview' },
        title: title$.asObservable(),
      } as unknown as Partial<ActivatedRoute>;

      TestBed.configureTestingModule({
        providers: [{ provide: ActivatedRoute, useValue: stubRoute }],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const title = injectRouteTitle({ injector: child });
      expect(title()).toBe('Overview');
      expect(title$.observed).toBe(true);

      child.destroy();
      expect(title$.observed).toBe(false);

      title$.next('After Destroy');
      expect(title()).toBe('Overview');
    });

    it('falls back cleanly when ActivatedRoute or title stream is absent (SSR)', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      TestBed.runInInjectionContext(() => {
        expect(injectRouteTitle()()).toBeUndefined();
        expect(injectRouteTitle({ defaultValue: 'Home' })()).toBe('Home');
        expect(injectRouteTitle({ transform: (t) => t.length })()).toBeUndefined();
        expect(injectRouteTitle({ transform: (t) => t.length, defaultValue: 0 })()).toBe(0);
      });
    });

    it('tracks static and resolved route titles across real provideRouter navigations', async () => {
      @Component({
        selector: 'test-title-page',
        template: `<h1>{{ title() }}</h1>`,
      })
      class TitlePageComponent {
        readonly title = injectRouteTitle({ defaultValue: 'Untitled' });
      }

      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            { path: 'about', component: TitlePageComponent, title: 'About Us' },
            {
              path: 'users/:name',
              component: TitlePageComponent,
              title: (route) => `User: ${route.paramMap.get('name') ?? 'Unknown'}`,
            },
            { path: 'plain', component: TitlePageComponent },
          ]),
        ],
      });

      const harness = await RouterTestingHarness.create();
      const about = await harness.navigateByUrl('/about', TitlePageComponent);
      expect(about.title()).toBe('About Us');

      const user = await harness.navigateByUrl('/users/ada', TitlePageComponent);
      expect(user.title()).toBe('User: ada');

      const userNext = await harness.navigateByUrl('/users/grace', TitlePageComponent);
      expect(userNext.title()).toBe('User: grace');

      const plain = await harness.navigateByUrl('/plain', TitlePageComponent);
      expect(plain.title()).toBe('Untitled');
    });
  });

  describe('injectParams & injectRouteData hierarchy scope', () => {
    it('resolves self, ancestors, descendants, and all scopes with root-to-leaf precedence and DestroyRef cleanup', () => {
      const rootParams$ = new Subject<Params>();
      const selfParams$ = new Subject<Params>();
      const selfData$ = new Subject<Data>();
      const events$ = new Subject<RouterEvent>();

      const rootRoute = {
        snapshot: {
          params: { orgId: 'acme', shared: 'root' },
          data: { section: 'root', layout: 'shell' },
        },
        params: rootParams$.asObservable(),
        data: new Subject<Data>().asObservable(),
        parent: null,
        children: [] as Partial<ActivatedRoute>[],
        firstChild: null as Partial<ActivatedRoute> | null,
      } as unknown as Partial<ActivatedRoute>;

      const childRoute = {
        snapshot: {
          params: { itemId: '42', shared: 'child' },
          data: { section: 'child', detail: true },
        },
        params: new Subject<Params>().asObservable(),
        data: new Subject<Data>().asObservable(),
        parent: null as Partial<ActivatedRoute> | null,
        children: [] as Partial<ActivatedRoute>[],
        firstChild: null,
      } as unknown as Partial<ActivatedRoute>;

      const selfRoute = {
        snapshot: {
          params: { teamId: 'eng', shared: 'self' },
          data: { section: 'self', role: 'editor' },
        },
        params: selfParams$.asObservable(),
        data: selfData$.asObservable(),
        parent: rootRoute,
        children: [childRoute],
        firstChild: childRoute,
      } as unknown as Partial<ActivatedRoute>;

      (rootRoute as { children: Partial<ActivatedRoute>[] }).children = [selfRoute];
      (rootRoute as { firstChild: Partial<ActivatedRoute> | null }).firstChild = selfRoute;
      (childRoute as { parent: Partial<ActivatedRoute> | null }).parent = selfRoute;

      TestBed.configureTestingModule({
        providers: [
          { provide: ActivatedRoute, useValue: selfRoute },
          {
            provide: Router,
            useValue: { url: '/orgs/acme/teams/eng/items/42', events: events$.asObservable() },
          },
        ],
      });

      const parentInjector = TestBed.inject(EnvironmentInjector);
      const childInjector = createEnvironmentInjector([], parentInjector);

      const selfOnlyOrg = injectParams('orgId', { injector: childInjector });
      const ancestorOrg = injectParams('orgId', { scope: 'ancestors', injector: childInjector });
      const ancestorShared = injectParams('shared', {
        scope: 'ancestors',
        injector: childInjector,
      });
      const descendantItem = injectParams('itemId', {
        scope: 'descendants',
        transform: Number,
        defaultValue: 0,
        injector: childInjector,
      });
      const descendantShared = injectParams('shared', {
        scope: 'descendants',
        injector: childInjector,
      });
      const allParams = injectParams({ scope: 'all', injector: childInjector });

      const ancestorLayout = injectRouteData<string>('layout', {
        scope: 'ancestors',
        injector: childInjector,
      });
      const descendantDetail = injectRouteData<boolean>('detail', {
        scope: 'descendants',
        injector: childInjector,
      });
      const allData = injectRouteData({ scope: 'all', injector: childInjector });

      expect(selfOnlyOrg()).toBeUndefined();
      expect(ancestorOrg()).toBe('acme');
      expect(ancestorShared()).toBe('self');
      expect(descendantItem()).toBe(42);
      expect(descendantShared()).toBe('child');
      expect(allParams()).toEqual({
        orgId: 'acme',
        teamId: 'eng',
        itemId: '42',
        shared: 'child',
      });
      expect(ancestorLayout()).toBe('shell');
      expect(descendantDetail()).toBe(true);
      expect(allData()).toEqual({
        layout: 'shell',
        role: 'editor',
        detail: true,
        section: 'child',
      });

      // Mutating ancestor/descendant snapshots and emitting NavigationEnd refreshes scoped signals
      (rootRoute.snapshot as { params: Params }).params = { orgId: 'beta', shared: 'root' };
      (childRoute.snapshot as { params: Params; data: Data }).params = {
        itemId: '99',
        shared: 'child-v2',
      };
      (childRoute.snapshot as { params: Params; data: Data }).data = {
        section: 'child-v2',
        detail: false,
      };
      events$.next(
        new NavigationEnd(1, '/orgs/beta/teams/eng/items/99', '/orgs/beta/teams/eng/items/99'),
      );

      expect(ancestorOrg()).toBe('beta');
      expect(descendantItem()).toBe(99);
      expect(descendantShared()).toBe('child-v2');
      expect(allParams()).toEqual({
        orgId: 'beta',
        teamId: 'eng',
        itemId: '99',
        shared: 'child-v2',
      });
      expect(descendantDetail()).toBe(false);
      expect(allData()).toEqual({
        layout: 'shell',
        role: 'editor',
        detail: false,
        section: 'child-v2',
      });

      // Local emission also updates scoped signals
      (selfRoute.snapshot as { params: Params }).params = { teamId: 'platform', shared: 'self' };
      selfParams$.next({ teamId: 'platform', shared: 'self' });
      expect(allParams()).toEqual({
        orgId: 'beta',
        teamId: 'platform',
        itemId: '99',
        shared: 'child-v2',
      });

      // DestroyRef teardown unsubscribes all local and router subscriptions
      expect(selfParams$.observed).toBe(true);
      expect(selfData$.observed).toBe(true);
      expect(events$.observed).toBe(true);
      childInjector.destroy();
      expect(selfParams$.observed).toBe(false);
      expect(selfData$.observed).toBe(false);
      expect(events$.observed).toBe(false);
    });

    it('resolves ancestor and descendant params and data across nested provideRouter transitions under emptyOnly paramsInheritanceStrategy', async () => {
      @Component({
        selector: 'test-scoped-child',
        template: `<p>{{ orgId() }}-{{ projectId() }}-{{ section() }}</p>`,
      })
      class ScopedChildComponent {
        readonly localOrgId = injectParams('orgId');
        readonly orgId = injectParams('orgId', { scope: 'ancestors' });
        readonly projectId = injectParams('projectId', { transform: Number, defaultValue: 0 });
        readonly layout = injectRouteData<string>('layout', { scope: 'ancestors' });
        readonly section = injectRouteData<string>('section', { scope: 'all' });
        readonly allParams = injectParams({ scope: 'all' });
      }

      @Component({
        selector: 'test-scoped-layout',
        imports: [RouterOutlet],
        template: `<router-outlet />`,
      })
      class ScopedLayoutComponent {
        readonly orgId = injectParams('orgId');
        readonly activeProjectId = injectParams('projectId', {
          scope: 'descendants',
          transform: Number,
          defaultValue: 0,
        });
        readonly activeSection = injectRouteData<string>('section', { scope: 'descendants' });
        readonly allData = injectRouteData({ scope: 'all' });
      }

      TestBed.configureTestingModule({
        providers: [
          provideRouter(
            [
              {
                path: 'orgs/:orgId',
                component: ScopedLayoutComponent,
                data: { section: 'org', layout: 'workspace-shell' },
                children: [
                  {
                    path: 'projects/:projectId',
                    component: ScopedChildComponent,
                    data: { section: 'project', detail: true },
                  },
                ],
              },
            ],
            withRouterConfig({ paramsInheritanceStrategy: 'emptyOnly' }),
          ),
        ],
      });

      const harness = await RouterTestingHarness.create();
      const layout = await harness.navigateByUrl('/orgs/acme/projects/10', ScopedLayoutComponent);
      const childDebug = harness.routeDebugElement?.children.find(
        (el) => el.componentInstance instanceof ScopedChildComponent,
      );
      const child = childDebug?.componentInstance as ScopedChildComponent;

      expect(layout.orgId()).toBe('acme');
      expect(layout.activeProjectId()).toBe(10);
      expect(layout.activeSection()).toBe('project');
      expect(layout.allData()).toEqual({
        section: 'project',
        layout: 'workspace-shell',
        detail: true,
      });

      // Under default 'emptyOnly' inheritance, local child route does not receive :orgId
      expect(child.localOrgId()).toBeUndefined();
      expect(child.orgId()).toBe('acme');
      expect(child.projectId()).toBe(10);
      expect(child.layout()).toBe('workspace-shell');
      expect(child.section()).toBe('project');
      expect(child.allParams()).toEqual({ orgId: 'acme', projectId: '10' });

      // Navigating updates both ancestor and descendant scoped signals
      await harness.navigateByUrl('/orgs/beta/projects/25', ScopedLayoutComponent);
      expect(layout.orgId()).toBe('beta');
      expect(layout.activeProjectId()).toBe(25);
      expect(child.orgId()).toBe('beta');
      expect(child.projectId()).toBe(25);
      expect(child.allParams()).toEqual({ orgId: 'beta', projectId: '25' });
    });
  });

  describe('injectIsActiveRoute', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectIsActiveRoute('/users')).toThrow();
    });

    it('reads initial active state synchronously and updates on NavigationEnd and reactive target changes', () => {
      const events$ = new Subject<RouterEvent>();
      let currentUrl = '/users/42?tab=overview';
      const urlTree = new UrlTree();

      const createUrlTree = vi.fn((commands: readonly unknown[]) => {
        const tree = new UrlTree();
        (tree as unknown as { __path: string }).__path = commands.join('/');
        return tree;
      });
      const isActive = vi.fn((url: string | UrlTree, options: IsActiveMatchOptions) => {
        if (url === urlTree) {
          return currentUrl.startsWith('/tree');
        }
        const raw =
          typeof url === 'string' ? url : ((url as unknown as { __path?: string }).__path ?? '');
        const normalized = raw.startsWith('/') ? raw : `/${raw}`;
        if (options.paths === 'exact') {
          const [pathPart] = currentUrl.split('?');
          return options.queryParams === 'exact'
            ? currentUrl === normalized
            : pathPart === normalized;
        }
        return currentUrl.startsWith(normalized);
      });

      TestBed.configureTestingModule({
        providers: [
          {
            provide: Router,
            useValue: {
              events: events$.asObservable(),
              isActive,
              createUrlTree,
            },
          },
        ],
      });

      TestBed.runInInjectionContext(() => {
        const targetSignal = signal<string | null>('/users');
        const usersSubset = injectIsActiveRoute('/users');
        const usersExact = injectIsActiveRoute('/users', { exact: true });
        const usersExactPathIgnoredQuery = injectIsActiveRoute('/users/42', {
          matchOptions: { paths: 'exact', queryParams: 'ignored' },
        });
        const usersTopLevelMatchOpts = injectIsActiveRoute('/users/42', {
          paths: 'exact',
          queryParams: 'ignored',
        });
        const commandTarget = injectIsActiveRoute(['/users', '42'], {
          paths: 'exact',
          queryParams: 'ignored',
        });
        const treeTarget = injectIsActiveRoute(urlTree);
        const reactiveTarget = injectIsActiveRoute(targetSignal);

        expect(isSignal(usersSubset)).toBe(true);
        expect(usersSubset()).toBe(true);
        expect(usersExact()).toBe(false);
        expect(usersExactPathIgnoredQuery()).toBe(true);
        expect(usersTopLevelMatchOpts()).toBe(true);
        expect(commandTarget()).toBe(true);
        expect(treeTarget()).toBe(false);
        expect(reactiveTarget()).toBe(true);

        // Reactive target signal updates immediately without NavigationEnd
        targetSignal.set('/settings');
        expect(reactiveTarget()).toBe(false);

        targetSignal.set(null);
        expect(reactiveTarget()).toBe(false);

        targetSignal.set('/users/42');
        expect(reactiveTarget()).toBe(true);

        // Non-NavigationEnd events do not trigger re-evaluation
        const callCountBefore = isActive.mock.calls.length;
        events$.next(new NavigationStart(1, '/tree'));
        expect(treeTarget()).toBe(false);
        expect(isActive.mock.calls.length).toBe(callCountBefore);

        // NavigationEnd updates all active route signals
        currentUrl = '/tree';
        events$.next(new NavigationEnd(1, '/tree', '/tree'));
        expect(usersSubset()).toBe(false);
        expect(treeTarget()).toBe(true);
        expect(reactiveTarget()).toBe(false);
      });
    });

    it('supports explicit injector and unsubscribes on DestroyRef teardown', () => {
      const events$ = new Subject<RouterEvent>();
      let active = false;
      const mockRouter = {
        events: events$.asObservable(),
        isActive: () => active,
      };

      TestBed.configureTestingModule({
        providers: [{ provide: Router, useValue: mockRouter }],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const isActive = injectIsActiveRoute('/dashboard', { injector: child });
      expect(isActive()).toBe(false);
      expect(events$.observed).toBe(true);

      active = true;
      events$.next(new NavigationEnd(1, '/dashboard', '/dashboard'));
      expect(isActive()).toBe(true);

      child.destroy();
      expect(events$.observed).toBe(false);

      active = false;
      events$.next(new NavigationEnd(2, '/home', '/home'));
      expect(isActive()).toBe(true);
    });

    it('returns a stable readonly false signal when Router is absent (SSR / standalone)', () => {
      const serverInjector = Injector.create({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const staticActive = injectIsActiveRoute('/dashboard', { injector: serverInjector });
      const reactiveActive = injectIsActiveRoute(() => '/dashboard', { injector: serverInjector });

      expect(isSignal(staticActive)).toBe(true);
      expect(staticActive()).toBe(false);
      expect(reactiveActive()).toBe(false);
    });

    it('integrates with real provideRouter for exact, subset, relativeTo, and reactive targets', async () => {
      @Component({
        selector: 'test-active-child',
        template: `<p>child</p>`,
      })
      class ActiveChildComponent {}

      @Component({
        selector: 'test-active-layout',
        imports: [RouterOutlet],
        template: `
          <a [attr.aria-current]="isUsersExact() ? 'page' : null">Users</a>
          <router-outlet />
        `,
      })
      class ActiveLayoutComponent {
        readonly selectedId = signal('1');
        readonly isUsersSubset = injectIsActiveRoute('/users');
        readonly isUsersExact = injectIsActiveRoute('/users', { exact: true });
        readonly isRelativeChild = injectIsActiveRoute(['details']);
        readonly isRootRelative = injectIsActiveRoute(['users', 'details'], { relativeTo: null });
        readonly isSelectedUser = injectIsActiveRoute(() => ['/users', this.selectedId()]);
      }

      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            {
              path: 'users',
              component: ActiveLayoutComponent,
              children: [
                { path: 'details', component: ActiveChildComponent },
                { path: ':id', component: ActiveChildComponent },
              ],
            },
            { path: 'about', component: ActiveChildComponent },
          ]),
        ],
      });

      const harness = await RouterTestingHarness.create();
      const layout = await harness.navigateByUrl('/users', ActiveLayoutComponent);

      expect(layout.isUsersSubset()).toBe(true);
      expect(layout.isUsersExact()).toBe(true);
      expect(layout.isRelativeChild()).toBe(false);
      expect(layout.isSelectedUser()).toBe(false);

      await harness.navigateByUrl('/users/details', ActiveLayoutComponent);
      expect(layout.isUsersSubset()).toBe(true);
      expect(layout.isUsersExact()).toBe(false);
      expect(layout.isRelativeChild()).toBe(true);
      expect(layout.isRootRelative()).toBe(true);

      await harness.navigateByUrl('/users/42', ActiveLayoutComponent);
      expect(layout.isSelectedUser()).toBe(false);

      layout.selectedId.set('42');
      expect(layout.isSelectedUser()).toBe(true);
    });
  });

  describe('injectBreadcrumbs', () => {
    it('throws when called outside an injection context without an injector option', () => {
      expect(() => injectBreadcrumbs()).toThrow();
    });

    it('traverses Router.routerState.root, skips unlabeled routes, deduplicates URLs, and cleans up via DestroyRef', () => {
      const events$ = new Subject<RouterEvent>();

      const makeSnapshot = (
        segments: string[],
        data: Data,
        title?: string,
        outlet = 'primary',
      ): ActivatedRouteSnapshot =>
        ({
          url: segments.map((s) => new UrlSegment(s, {})),
          data,
          title,
          outlet,
          children: [],
          firstChild: null,
        }) as unknown as ActivatedRouteSnapshot;

      const leafRoute = {
        outlet: 'primary',
        snapshot: makeSnapshot(['42'], { breadcrumb: 'Ada Lovelace' }, 'User 42'),
        children: [],
        firstChild: null,
      };
      const duplicateUrlChild = {
        outlet: 'primary',
        snapshot: makeSnapshot([], { breadcrumb: 'Directory' }, 'Users Directory'),
        children: [leafRoute],
        firstChild: leafRoute,
      };
      const auxOutletRoute = {
        outlet: 'sidebar',
        snapshot: makeSnapshot(['help'], { breadcrumb: 'Help Sidebar' }, 'Help', 'sidebar'),
        children: [],
        firstChild: null,
      };
      const sectionRoute = {
        outlet: 'primary',
        snapshot: makeSnapshot(['users'], { breadcrumb: 'Users' }, 'Users'),
        children: [auxOutletRoute, duplicateUrlChild],
        firstChild: duplicateUrlChild,
      };
      const unlabeledWrapper = {
        outlet: 'primary',
        snapshot: makeSnapshot(['app'], {}),
        children: [sectionRoute],
        firstChild: sectionRoute,
      };
      const rootRoute = {
        outlet: 'primary',
        snapshot: makeSnapshot([], {}),
        children: [unlabeledWrapper],
        firstChild: unlabeledWrapper,
      };

      const mockRouter = {
        events: events$.asObservable(),
        routerState: { root: rootRoute },
      };

      TestBed.configureTestingModule({
        providers: [{ provide: Router, useValue: mockRouter }],
      });

      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector([], parent);

      const defaultTrail = injectBreadcrumbs({ injector: child });
      const nonDedupedTrail = injectBreadcrumbs({ deduplicate: false, injector: child });
      const withRootTrail = injectBreadcrumbs({ root: 'Home', injector: child });
      const customResolverTrail = injectBreadcrumbs({
        labelResolver: (snap) => {
          const base = snap.data?.['breadcrumb'];
          return typeof base === 'string' ? `[${base}]` : null;
        },
        injector: child,
      });

      // Deduplicated by default: 'Directory' collapses over 'Users' at '/app/users', aux outlet ignored
      expect(
        defaultTrail().map((b) => ({ label: b.label, url: b.url, isCurrent: b.isCurrent })),
      ).toEqual([
        { label: 'Directory', url: '/app/users', isCurrent: false },
        { label: 'Ada Lovelace', url: '/app/users/42', isCurrent: true },
      ]);
      expect(defaultTrail()[1].route).toBe(leafRoute.snapshot);

      // With deduplicate: false, consecutive duplicate URLs are preserved
      expect(
        nonDedupedTrail().map((b) => ({ label: b.label, url: b.url, isCurrent: b.isCurrent })),
      ).toEqual([
        { label: 'Users', url: '/app/users', isCurrent: false },
        { label: 'Directory', url: '/app/users', isCurrent: false },
        { label: 'Ada Lovelace', url: '/app/users/42', isCurrent: true },
      ]);

      // With root item prepended
      expect(
        withRootTrail().map((b) => ({ label: b.label, url: b.url, isCurrent: b.isCurrent })),
      ).toEqual([
        { label: 'Home', url: '/', isCurrent: false },
        { label: 'Directory', url: '/app/users', isCurrent: false },
        { label: 'Ada Lovelace', url: '/app/users/42', isCurrent: true },
      ]);

      // Custom labelResolver
      expect(customResolverTrail().map((b) => b.label)).toEqual(['[Directory]', '[Ada Lovelace]']);

      // Updating snapshot and emitting NavigationEnd refreshes breadcrumbs
      leafRoute.snapshot = makeSnapshot(['99'], { breadcrumb: 'Grace Hopper' }, 'User 99');
      events$.next(new NavigationEnd(1, '/app/users/99', '/app/users/99'));
      expect(
        defaultTrail().map((b) => ({ label: b.label, url: b.url, isCurrent: b.isCurrent })),
      ).toEqual([
        { label: 'Directory', url: '/app/users', isCurrent: false },
        { label: 'Grace Hopper', url: '/app/users/99', isCurrent: true },
      ]);

      // DestroyRef teardown unsubscribes cleanly
      expect(events$.observed).toBe(true);
      child.destroy();
      expect(events$.observed).toBe(false);

      leafRoute.snapshot = makeSnapshot(['100'], { breadcrumb: 'After Destroy' });
      events$.next(new NavigationEnd(2, '/app/users/100', '/app/users/100'));
      expect(defaultTrail()[1].label).toBe('Grace Hopper');
    });

    it('returns a stable readonly empty array when Router is absent (SSR / standalone)', () => {
      const serverInjector = Injector.create({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const trail = injectBreadcrumbs({
        root: { label: 'Home', url: '/' },
        injector: serverInjector,
      });
      expect(isSignal(trail)).toBe(true);
      expect(trail()).toEqual([]);
    });

    it('builds ordered, deduplicated breadcrumbs across nested and lazy-loaded provideRouter routes', async () => {
      @Component({
        selector: 'test-crumb-leaf',
        template: `<p>leaf</p>`,
      })
      class CrumbLeafComponent {}

      @Component({
        selector: 'test-crumb-shell',
        imports: [RouterOutlet],
        template: `
          <nav aria-label="Breadcrumb">
            @for (item of crumbs(); track item.url) {
              <a [attr.aria-current]="item.isCurrent ? 'page' : null">{{ item.label }}</a>
            }
          </nav>
          <router-outlet />
        `,
      })
      class CrumbShellComponent {
        readonly crumbs = injectBreadcrumbs({ root: { label: 'Home', url: '/' } });
        readonly titleFallbackCrumbs = injectBreadcrumbs({
          dataKey: 'crumb',
          fallbackToTitle: true,
        });
      }

      TestBed.configureTestingModule({
        providers: [
          provideRouter([
            {
              path: '',
              component: CrumbShellComponent,
              children: [
                {
                  path: 'catalog',
                  data: { breadcrumb: 'Catalog' },
                  title: 'Catalog Page',
                  loadChildren: () =>
                    Promise.resolve([
                      {
                        path: '',
                        component: CrumbLeafComponent,
                      },
                      {
                        path: 'items/:id',
                        component: CrumbLeafComponent,
                        data: {
                          breadcrumb: (route: ActivatedRouteSnapshot) =>
                            `Item #${route.params['id'] ?? ''}`,
                        },
                        title: 'Item Detail',
                      },
                      {
                        path: 'unlabeled/:slug',
                        component: CrumbLeafComponent,
                      },
                    ]),
                },
                {
                  path: 'docs',
                  title: 'Documentation',
                  data: { crumb: 'Docs' },
                  children: [
                    {
                      path: 'getting-started',
                      component: CrumbLeafComponent,
                      title: 'Getting Started',
                    },
                  ],
                },
              ],
            },
          ]),
        ],
      });

      const harness = await RouterTestingHarness.create();
      const shell = await harness.navigateByUrl('/catalog/items/42', CrumbShellComponent);

      expect(
        shell.crumbs().map((b) => ({ label: b.label, url: b.url, isCurrent: b.isCurrent })),
      ).toEqual([
        { label: 'Home', url: '/', isCurrent: false },
        { label: 'Catalog', url: '/catalog', isCurrent: false },
        { label: 'Item #42', url: '/catalog/items/42', isCurrent: true },
      ]);

      // Unlabeled child route does not duplicate parent's inherited data.breadcrumb
      await harness.navigateByUrl('/catalog/unlabeled/intro', CrumbShellComponent);
      expect(
        shell.crumbs().map((b) => ({ label: b.label, url: b.url, isCurrent: b.isCurrent })),
      ).toEqual([
        { label: 'Home', url: '/', isCurrent: false },
        { label: 'Catalog', url: '/catalog', isCurrent: true },
      ]);

      // Custom dataKey + fallbackToTitle resolves both custom data and route title
      await harness.navigateByUrl('/docs/getting-started', CrumbShellComponent);
      expect(
        shell.titleFallbackCrumbs().map((b) => ({
          label: b.label,
          url: b.url,
          isCurrent: b.isCurrent,
        })),
      ).toEqual([
        { label: 'Docs', url: '/docs', isCurrent: false },
        { label: 'Getting Started', url: '/docs/getting-started', isCurrent: true },
      ]);
    });
  });
});
