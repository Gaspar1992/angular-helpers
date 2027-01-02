import type { ServiceDoc } from '../../models/doc-meta.model';

export const CORE_ROUTER_SERVICES: ServiceDoc[] = [
  {
    id: 'inject-params',
    name: 'injectParams',
    symbolKind: 'function',
    description:
      'Reads route parameters from `ActivatedRoute.params` as a readonly Angular `Signal`, with optional single-key extraction, `RouteScope` hierarchy traversal (`scope`), synchronous `transform`, and `defaultValue` fallback.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-query-params', 'inject-route-data', 'linked-query-param'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes synchronously from ActivatedRoute.snapshot.params and updates reactively on ActivatedRoute.params emissions.',
      'Supports scope: RouteScope ("self" | "ancestors" | "descendants" | "all") via RouteScopeOptions to merge parameters across parent or child routes.',
      'SSR safe: falls back to defaultValue (or undefined / empty Params) when ActivatedRoute is absent.',
      'Automatically unsubscribes via DestroyRef on teardown.',
    ],
    methods: [
      {
        name: 'injectParams',
        signature:
          'injectParams<T>(key?: string, options?: { scope?: RouteScope; transform?: (value: string) => T; defaultValue?: T; injector?: Injector }): Signal<T | string | Params | undefined>',
        description:
          'Returns a readonly Signal for all route params or a single keyed parameter with optional RouteScope, transform, and defaultValue.',
        returns: 'Signal<T | string | Params | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectParams } from '@angular-helpers/core/router';

@Component({
  selector: 'app-product-detail',
  template: \`<h1>Product #{{ id() }}</h1>\`,
})
export class ProductDetailComponent {
  readonly id = injectParams('id', { transform: Number, defaultValue: 0 });
}`,
  },
  {
    id: 'inject-query-params',
    name: 'injectQueryParams',
    symbolKind: 'function',
    description:
      'Reads URL query parameters from `ActivatedRoute.queryParams` as a readonly Angular `Signal`, supporting single-key selection, `transform`, and `defaultValue`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['linked-query-param', 'inject-params', 'inject-fragment'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes synchronously from ActivatedRoute.snapshot.queryParams and tracks subsequent query string changes.',
      'SSR safe: returns defaultValue or empty Params when ActivatedRoute is unavailable.',
    ],
    methods: [
      {
        name: 'injectQueryParams',
        signature:
          'injectQueryParams<T>(key?: string, options?: { transform?: (value: string) => T; defaultValue?: T; injector?: Injector }): Signal<T | string | Params | undefined>',
        description:
          'Returns a readonly Signal for all query params or a single keyed query parameter.',
        returns: 'Signal<T | string | Params | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectQueryParams } from '@angular-helpers/core/router';

@Component({
  selector: 'app-catalog',
  template: \`<p>Page {{ page() }} — Search: {{ query() }}</p>\`,
})
export class CatalogComponent {
  readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
  readonly query = injectQueryParams('q', { defaultValue: '' });
}`,
  },
  {
    id: 'inject-route-data',
    name: 'injectRouteData',
    symbolKind: 'function',
    description:
      'Reads resolved and static route `data` from `ActivatedRoute.data` as a readonly Angular `Signal`, with optional key lookup, `RouteScope` hierarchy traversal (`scope`), `transform`, and `defaultValue`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-params', 'inject-query-params', 'inject-navigation-end'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes from ActivatedRoute.snapshot.data and stays synchronized with route resolvers.',
      'Supports scope: RouteScope ("self" | "ancestors" | "descendants" | "all") via RouteScopeOptions to read merged route data across parent or child routes.',
      'SSR safe: gracefully falls back to defaultValue when ActivatedRoute is absent.',
    ],
    methods: [
      {
        name: 'injectRouteData',
        signature:
          'injectRouteData<T>(key?: string, options?: { scope?: RouteScope; transform?: (value: unknown) => T; defaultValue?: T; injector?: Injector }): Signal<T | Data | undefined>',
        description:
          'Returns a readonly Signal for the entire route data object or a single keyed entry with optional RouteScope.',
        returns: 'Signal<T | Data | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectRouteData } from '@angular-helpers/core/router';

@Component({
  selector: 'app-page-header',
  template: \`<h1>{{ title() }}</h1>\`,
})
export class PageHeaderComponent {
  readonly title = injectRouteData('title', { defaultValue: 'Documentation' });
}`,
  },
  {
    id: 'inject-fragment',
    name: 'injectFragment',
    symbolKind: 'function',
    description:
      'Reads the current URL hash fragment from `ActivatedRoute.fragment` as a readonly Angular `Signal`, with optional `transform` and `defaultValue`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-query-params', 'inject-params', 'inject-navigation-end'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Returns Signal<string | null> by default, or Signal<T> when defaultValue is supplied.',
      'Automatically unsubscribes on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'injectFragment',
        signature:
          'injectFragment<T = string>(options?: { transform?: (value: string) => T; defaultValue?: T; injector?: Injector }): Signal<T | string | null>',
        description:
          'Returns a readonly Signal tracking the active URL hash fragment from ActivatedRoute.',
        returns: 'Signal<T | string | null>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectFragment } from '@angular-helpers/core/router';

@Component({
  selector: 'app-toc',
  template: \`<p>Active section: {{ section() }}</p>\`,
})
export class TocComponent {
  readonly section = injectFragment({ defaultValue: 'overview' });
}`,
  },
  {
    id: 'inject-navigation-end',
    name: 'injectNavigationEnd',
    symbolKind: 'function',
    description:
      'Exposes the latest `NavigationEnd` event from Angular `Router.events` as a readonly `Signal<NavigationEnd | null>`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-params', 'inject-query-params', 'inject-route-data'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes synchronously with a synthetic NavigationEnd(0, router.url, router.url) when Router has an active URL.',
      'SSR safe: returns a stable Signal holding null when Router is not provided.',
    ],
    methods: [
      {
        name: 'injectNavigationEnd',
        signature:
          'injectNavigationEnd(options?: { injector?: Injector }): Signal<NavigationEnd | null>',
        description:
          'Returns a readonly Signal emitting the latest NavigationEnd event from Router.events.',
        returns: 'Signal<NavigationEnd | null>',
      },
    ],
    example: `import { Component, computed } from '@angular/core';
import { injectNavigationEnd } from '@angular-helpers/core/router';

@Component({
  selector: 'app-breadcrumb',
  template: \`<span>{{ currentUrl() }}</span>\`,
})
export class BreadcrumbComponent {
  readonly lastNav = injectNavigationEnd();
  readonly currentUrl = computed(() => this.lastNav()?.urlAfterRedirects ?? '/');
}`,
  },
  {
    id: 'inject-navigation-state',
    name: 'injectNavigationState',
    symbolKind: 'function',
    description:
      'Tracks Angular `Router.events` across `NavigationStart`, `NavigationEnd`, `NavigationCancel`, `NavigationError`, and `NavigationSkipped` as a structured `NavigationState` of readonly signals.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-navigation-end', 'inject-route-title', 'inject-is-active-route'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency, zero RxJS imports).',
      'Designed for zoneless components and WCAG 2.2 accessibility bindings such as [attr.aria-busy]="nav.isNavigating()" and aria-live error announcements.',
      'SSR safe: returns stable readonly signals in the "idle" state when Router or Router.events is absent.',
      'Automatically unsubscribes via DestroyRef on teardown.',
    ],
    methods: [
      {
        name: 'injectNavigationState',
        signature: 'injectNavigationState(options?: InjectNavigationStateOptions): NavigationState',
        description:
          'Returns a NavigationState object exposing readonly signals for the active and latest Angular Router navigation lifecycle.',
        returns: 'NavigationState',
      },
      {
        name: 'status',
        signature: 'readonly status: Signal<NavigationStatus>',
        description:
          'Current navigation lifecycle status ("idle" | "navigating" | "succeeded" | "cancelled" | "errored" | "skipped").',
        returns: 'Signal<NavigationStatus>',
      },
      {
        name: 'isNavigating',
        signature: 'readonly isNavigating: Signal<boolean>',
        description: 'Whether a navigation is currently in flight (status() === "navigating").',
        returns: 'Signal<boolean>',
      },
      {
        name: 'url',
        signature: 'readonly url: Signal<string | null>',
        description: 'Last settled active router URL, or null when unavailable.',
        returns: 'Signal<string | null>',
      },
      {
        name: 'targetUrl',
        signature: 'readonly targetUrl: Signal<string | null>',
        description: 'Destination URL of the in-flight navigation, or null when not navigating.',
        returns: 'Signal<string | null>',
      },
      {
        name: 'error',
        signature: 'readonly error: Signal<unknown>',
        description: 'Error payload from the latest NavigationError, or null when none is active.',
        returns: 'Signal<unknown>',
      },
      {
        name: 'event',
        signature: 'readonly event: Signal<NavigationStateEvent | null>',
        description:
          'Latest tracked router lifecycle event (NavigationStart | NavigationEnd | NavigationCancel | NavigationError | NavigationSkipped), or null before any event fires.',
        returns: 'Signal<NavigationStateEvent | null>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectNavigationState } from '@angular-helpers/core/router';

@Component({
  selector: 'app-nav-progress',
  template: \`
    <div [attr.aria-busy]="nav.isNavigating()">
      @if (nav.isNavigating()) {
        <span>Loading {{ nav.targetUrl() }}...</span>
      }
      @if (nav.status() === 'errored') {
        <p role="alert">Navigation failed</p>
      }
    </div>
  \`,
})
export class NavProgressComponent {
  readonly nav = injectNavigationState();
}`,
  },
  {
    id: 'inject-route-title',
    name: 'injectRouteTitle',
    symbolKind: 'function',
    description:
      'Reads the resolved route title from `ActivatedRoute.title` as a readonly Angular `Signal`, with optional synchronous `transform` and `defaultValue` fallback.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-route-data', 'inject-navigation-state', 'inject-breadcrumbs'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency, zero RxJS imports).',
      'Initializes synchronously from ActivatedRoute.snapshot.title and updates reactively on ActivatedRoute.title emissions.',
      'Overloaded return types narrow to Signal<string> or Signal<T> when defaultValue is supplied.',
      'SSR safe: falls back to defaultValue (or undefined) when ActivatedRoute is absent.',
    ],
    methods: [
      {
        name: 'injectRouteTitle',
        signature:
          'injectRouteTitle<T>(options: InjectRouteTitleTransformDefaultOptions<T>): Signal<T>',
        description:
          'Reads ActivatedRoute.title, applies transform when present, and falls back to defaultValue when absent.',
        returns: 'Signal<T>',
      },
      {
        name: 'injectRouteTitle (transform)',
        signature:
          'injectRouteTitle<T>(options: InjectRouteTitleTransformOptions<T>): Signal<T | undefined>',
        description: 'Reads ActivatedRoute.title and applies transform when present.',
        returns: 'Signal<T | undefined>',
      },
      {
        name: 'injectRouteTitle (default)',
        signature:
          'injectRouteTitle(options?: InjectRouteTitleDefaultOptions<string> | InjectRouteTitleOptions): Signal<string | undefined>',
        description:
          'Reads ActivatedRoute.title as a readonly Signal<string | undefined>, or Signal<string> when defaultValue is provided.',
        returns: 'Signal<string | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectRouteTitle } from '@angular-helpers/core/router';

@Component({
  selector: 'app-page-title',
  template: \`<h1>{{ title() }}</h1>\`,
})
export class PageTitleComponent {
  readonly title = injectRouteTitle({ defaultValue: 'Overview' });
}`,
  },
  {
    id: 'inject-is-active-route',
    name: 'injectIsActiveRoute',
    symbolKind: 'function',
    description:
      'Reactively tracks whether a static or signal-driven route target (URL string, command array, or `UrlTree`) matches the active Angular Router URL as a readonly `Signal<boolean>`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-navigation-state', 'inject-breadcrumbs', 'inject-navigation-end'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency, zero RxJS imports).',
      'Accepts static targets or a reactive getter/Signal (ActiveRouteTargetInput) and updates on NavigationEnd and signal changes.',
      'Supports exact shorthand (default false for subset matching), granular IsActiveMatchOptions, and relativeTo resolution.',
      'SSR safe: returns a stable Signal holding false when Router is not provided.',
    ],
    methods: [
      {
        name: 'injectIsActiveRoute',
        signature:
          'injectIsActiveRoute(target: ActiveRouteTargetInput, options?: InjectIsActiveRouteOptions): Signal<boolean>',
        description:
          'Returns a readonly Signal<boolean> indicating whether target matches the active Router URL.',
        returns: 'Signal<boolean>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectIsActiveRoute } from '@angular-helpers/core/router';

@Component({
  selector: 'app-nav-link',
  template: \`<a [attr.aria-current]="isSettingsActive() ? 'page' : null">Settings</a>\`,
})
export class NavLinkComponent {
  readonly isSettingsActive = injectIsActiveRoute('/settings', { exact: true });
}`,
  },
  {
    id: 'inject-breadcrumbs',
    name: 'injectBreadcrumbs',
    symbolKind: 'function',
    description:
      'Derives an ordered readonly `Signal<readonly BreadcrumbItem[]>` trail from the active Angular Router primary route chain using route `data`, `title` fallback, or a custom `labelResolver`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-route-title', 'inject-route-data', 'inject-is-active-route'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency, zero RxJS imports).',
      'Reads route.data[dataKey] (default "breadcrumb"), optionally falls back to route.title (fallbackToTitle), or delegates to labelResolver.',
      'Marks the final item with isCurrent: true for WCAG 2.2 aria-current="page" bindings and supports root prepending and URL deduplication.',
      'SSR safe: returns an empty array when Router is absent.',
    ],
    methods: [
      {
        name: 'injectBreadcrumbs',
        signature:
          'injectBreadcrumbs(options?: InjectBreadcrumbsOptions): Signal<readonly BreadcrumbItem[]>',
        description:
          'Returns a readonly Signal containing the ordered BreadcrumbItem trail for the active primary route chain.',
        returns: 'Signal<readonly BreadcrumbItem[]>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectBreadcrumbs } from '@angular-helpers/core/router';

@Component({
  selector: 'app-breadcrumbs',
  template: \`
    <nav aria-label="Breadcrumb">
      @for (crumb of breadcrumbs(); track crumb.url) {
        <span [attr.aria-current]="crumb.isCurrent ? 'page' : null">{{ crumb.label }}</span>
      }
    </nav>
  \`,
})
export class BreadcrumbsComponent {
  readonly breadcrumbs = injectBreadcrumbs({ root: 'Home', fallbackToTitle: true });
}`,
  },
  {
    id: 'linked-query-param',
    name: 'linkedQueryParam',
    symbolKind: 'function',
    description:
      'Creates a writable Angular `linkedSignal` synchronized two-way with a URL query parameter, with microtask write batching, `paramToNumber` / `paramToBoolean` parsers, and `provideLinkedQueryParamConfig`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'router',
    ssrSupport: 'ssr-safe',
    related: ['inject-query-params', 'inject-params', 'debounced-signal'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency, zero RxJS imports).',
      'Synchronous writes to multiple linkedQueryParam signals in the same tick coalesce into one Router.navigate call.',
      'Configure default navigation extras (such as replaceUrl or queryParamsHandling) once via provideLinkedQueryParamConfig (backed by LINKED_QUERY_PARAM_CONFIG).',
      'SSR safe: falls back to a local writable signal when ActivatedRoute or Router is absent.',
    ],
    methods: [
      {
        name: 'linkedQueryParam',
        signature:
          'linkedQueryParam<T>(key: string, options?: LinkedQueryParamBaseOptions<T>): WritableSignal<T>',
        description:
          'Creates a writable signal linked to a query parameter with optional parse, stringify, defaultValue, source, equal, and navigation extras.',
        returns: 'WritableSignal<T>',
      },
      {
        name: 'paramToNumber',
        signature:
          'paramToNumber(options?: { defaultValue: number }): (value: string | null) => number | null',
        description:
          'Parses numeric query parameter strings with an optional defaultValue fallback.',
        returns: '(value: string | null) => number | null',
      },
      {
        name: 'paramToBoolean',
        signature:
          'paramToBoolean(options?: { defaultValue: boolean }): (value: string | null) => boolean | null',
        description:
          'Parses boolean query parameter strings ("true" / "false") with an optional defaultValue fallback.',
        returns: '(value: string | null) => boolean | null',
      },
      {
        name: 'provideLinkedQueryParamConfig',
        signature: 'provideLinkedQueryParamConfig(config: LinkedQueryParamConfig): Provider',
        description:
          'Provides default Router.navigate options for linkedQueryParam via LINKED_QUERY_PARAM_CONFIG.',
        returns: 'Provider',
      },
    ],
    example: `import { Component } from '@angular/core';
import {
  linkedQueryParam,
  paramToBoolean,
  paramToNumber,
} from '@angular-helpers/core/router';

@Component({
  selector: 'app-catalog',
  template: \`<button (click)="reset()">Reset</button>\`,
})
export class CatalogComponent {
  readonly query = linkedQueryParam('q', {
    defaultValue: '',
    stringify: (v) => v.trim() || null,
    replaceUrl: true,
  });
  readonly page = linkedQueryParam('page', {
    parse: paramToNumber({ defaultValue: 1 }),
  });
  readonly compact = linkedQueryParam('compact', {
    parse: paramToBoolean({ defaultValue: false }),
  });

  reset(): void {
    this.query.set('');
    this.page.set(1);
    this.compact.set(false);
  }
}`,
  },
];
