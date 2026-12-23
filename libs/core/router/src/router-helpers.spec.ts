import {
  Component,
  createEnvironmentInjector,
  EnvironmentInjector,
  Injector,
  PLATFORM_ID,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  NavigationEnd,
  NavigationStart,
  provideRouter,
  Router,
  type Data,
  type Event as RouterEvent,
  type Params,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  injectFragment,
  injectNavigationEnd,
  injectParams,
  injectQueryParams,
  injectRouteData,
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
});
