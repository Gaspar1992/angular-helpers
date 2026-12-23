# ⚡ @angular-helpers/core

Shared signal primitives, worker pools, error boundaries, and platform utilities for modern zoneless Angular 22+ applications.

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/core
```

### 2. Signal & Utility Primitives

```typescript
import { Component, signal } from '@angular/core';
import { debouncedSignal, previousSignal, injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-search-box',
  template: `
    <input [value]="query()" (input)="query.set($any($event.target).value)" />
    <p>Debounced: {{ debounced() }} (Previous: {{ prev() }})</p>
  `,
})
export class SearchBoxComponent {
  readonly query = signal('');
  readonly debounced = debouncedSignal(this.query, 250);
  readonly prev = previousSignal(this.debounced);
  readonly platform = injectPlatform();
}
```

---

## Core Primitives

| Primitive / Entry Point              | Category           | Description                                                                                                           |
| :----------------------------------- | :----------------- | :-------------------------------------------------------------------------------------------------------------------- |
| `debouncedSignal(source, ms)`        | **Signals**        | Delays propagation of signal updates until idle for `ms` milliseconds.                                                |
| `throttledSignal(source, ms)`        | **Signals**        | Limits signal emissions to at most once per `ms` window.                                                              |
| `previousSignal(source)`             | **Signals**        | Tracks the previous emitted value of a signal without `effect()`.                                                     |
| `timerSignal(ms)`                    | **Signals**        | Reactive interval/countdown signal with automatic `DestroyRef` cleanup.                                               |
| `injectPlatform()`                   | **SSR / Platform** | SSR-safe access to `isBrowser`, `window`, and `document`.                                                             |
| `injectWorkerPool(url, opts?)`       | **Workers**        | Typed Web Worker pool with timeout, queueing, and main-thread fallback.                                               |
| `injectErrorBoundaryReporter()`      | **Resilience**     | Structured error reporting helper for Angular `@boundary` blocks.                                                     |
| `@angular-helpers/core/router`       | **Router**         | Reactive `injectParams`, `injectQueryParams`, `injectRouteData`, `injectFragment`, and `injectNavigationEnd` signals. |
| `@angular-helpers/core/rxjs-interop` | **RxJS Interop**   | Optional tree-shakable `rxMethod` and `rxMutationSignal` for `HttpClient` and RxJS pipes.                             |
| `@angular-helpers/core/state`        | **State**          | Lightweight `signalState`, `patchState`, and `withStorageSync` helpers.                                               |
| `@angular-helpers/core/utils`        | **Utilities**      | Shared retry, assertion, and functional helpers.                                                                      |

---

## Reactive Router Signals (`@angular-helpers/core/router`)

Read route parameters, query parameters, route data, URL fragments, and `NavigationEnd` events as readonly signals from the tree-shakable `@angular-helpers/core/router` secondary entry point (requires `@angular/router` as an optional peer dependency; zero router code is bundled when unused):

```typescript
import { Component } from '@angular/core';
import {
  injectParams,
  injectQueryParams,
  injectRouteData,
  injectFragment,
  injectNavigationEnd,
} from '@angular-helpers/core/router';

@Component({
  selector: 'app-product-detail',
  template: `
    <h1>{{ title() }} (#{{ id() }})</h1>
    <p>Page {{ page() }} — Section: {{ fragment() ?? 'top' }}</p>
  `,
})
export class ProductDetailComponent {
  readonly id = injectParams('id', { transform: Number, defaultValue: 0 });
  readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
  readonly title = injectRouteData('title', { defaultValue: 'Product' });
  readonly fragment = injectFragment();
  readonly lastNavigation = injectNavigationEnd();
}
```

---

## Lightweight Signal State (`@angular-helpers/core/state`)

For structured component or service state without adding a separate state management package, import from the tree-shakable `@angular-helpers/core/state` secondary entry point:

```typescript
import { Injectable } from '@angular/core';
import { signalState, patchState, withStorageSync } from '@angular-helpers/core/state';

interface FilterState {
  query: string;
  pagination: {
    page: number;
    pageSize: number;
  };
}

@Injectable({ providedIn: 'root' })
export class FilterStore {
  readonly state = signalState<FilterState>({
    query: '',
    pagination: { page: 1, pageSize: 25 },
  });

  readonly sync = withStorageSync(this.state, {
    key: 'app:filters',
    // Accepts any minimal { getItem, setItem, removeItem? } adapter (defaults to localStorage in browser; no-op under SSR)
  });

  setQuery(query: string): void {
    patchState(this.state, { query }, (s) => ({
      pagination: { ...s.pagination, page: 1 },
    }));
  }
}
```

---

## Guarantees

- **Zoneless & SSR Ready**: Zero Zone.js assumptions; safe under Angular SSR and incremental hydration.
- **Tree-Shakable**: Pure functions and `sideEffects: false`.

---

## Interactive Documentation

👉 **[Angular Helpers Core Docs](https://gaspar1992.github.io/angular-helpers/docs/core)**

## License

MIT
