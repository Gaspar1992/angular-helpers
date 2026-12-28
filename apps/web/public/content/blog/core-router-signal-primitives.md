---
title: 'Signal-First Angular Routing with @angular-helpers/core/router'
publishedAt: '2026-12-24'
tags: ['core', 'angular', 'router', 'signals', 'ssr', 'zoneless']
package: 'core'
spotlightImage: 'core-router'
excerpt: 'Replace ActivatedRoute subscriptions with synchronous, SSR-safe signal primitives from @angular-helpers/core/router: injectParams(), injectQueryParams(), injectRouteData(), injectFragment(), and injectNavigationEnd().'
---

# Signal-First Angular Routing with `@angular-helpers/core/router`

Reading route parameters, query strings, resolved route data, and URL fragments in Angular traditionally meant injecting `ActivatedRoute`, piping `Observable` streams through `map()`, and converting them with `toSignal()` — repeating the same boilerplate across every feature component.

`@angular-helpers/core/router` is a dedicated secondary entry point with an optional `@angular/router` peer dependency. It exposes five focused signal primitives that initialize synchronously from `ActivatedRoute.snapshot`, stay reactive across navigations, degrade gracefully during SSR, and clean up automatically via `DestroyRef`.

---

## 1. Typed Route & Query Parameters Without `ActivatedRoute` Boilerplate

`injectParams()` and `injectQueryParams()` accept an optional key, a synchronous `transform`, and a `defaultValue` fallback so your component signals are strongly typed from the first render:

```typescript
import { Component, computed } from '@angular/core';
import { injectParams, injectQueryParams } from '@angular-helpers/core/router';

@Component({
  selector: 'app-product-catalog',
  template: `
    <h1>Category #{{ categoryId() }}</h1>
    <p>Page {{ page() }} — Query: {{ query() }}</p>
    <p>{{ summary() }}</p>
  `,
})
export class ProductCatalogComponent {
  readonly categoryId = injectParams('categoryId', { transform: Number, defaultValue: 0 });
  readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
  readonly query = injectQueryParams('q', { defaultValue: '' });

  readonly summary = computed(
    () =>
      `Showing page ${this.page()} for category ${this.categoryId()} (${this.query() || 'all'})`,
  );
}
```

### Why This Beats Manual `toSignal(route.paramMap)`

- **Synchronous initial snapshot**: Initializes directly from `ActivatedRoute.snapshot` so there is no `undefined` flash on first paint or SSR.
- **Built-in transforms and defaults**: Parse numeric IDs, booleans, or enums inline without writing extra `computed()` wrappers.
- **Zero manual teardown**: Subscriptions tie into `DestroyRef` automatically.

---

## 2. Resolved Route Data, Hash Fragments, and Navigation Events

The same entry point covers the rest of Angular Router's reactive state:

- `injectRouteData(key?, options?)` — tracks static and resolver-populated `ActivatedRoute.data`.
- `injectFragment(options?)` — tracks the active URL hash fragment (`#section`) for in-page navigation and table-of-contents highlighting.
- `injectNavigationEnd(options?)` — exposes the latest `NavigationEnd` event from `Router.events` (seeded synchronously with the active `router.url`).

```typescript
import { Component, computed } from '@angular/core';
import { injectFragment, injectNavigationEnd, injectRouteData } from '@angular-helpers/core/router';

@Component({
  selector: 'app-docs-header',
  template: `
    <h1>{{ pageTitle() }}</h1>
    <p>Path: {{ currentUrl() }} · Section: {{ activeSection() }}</p>
  `,
})
export class DocsHeaderComponent {
  readonly pageTitle = injectRouteData('title', { defaultValue: 'Documentation' });
  readonly activeSection = injectFragment({ defaultValue: 'overview' });
  readonly lastNavigation = injectNavigationEnd();

  readonly currentUrl = computed(() => this.lastNavigation()?.urlAfterRedirects ?? '/');
}
```

---

## 3. Isolated Secondary Entry Point for Tree-Shaking

Because `@angular-helpers/core/router` lives in its own secondary entry point, apps that only use `@angular-helpers/core` signal primitives never pay for `@angular/router` bindings, and apps that use the router get full strict typing across Angular 20, 21, and 22 LTS.

Explore the full API reference in the [Core documentation](https://gaspar1992.github.io/angular-helpers/docs/core) or try the [interactive Core demo](https://gaspar1992.github.io/angular-helpers/demo/core).
