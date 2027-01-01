# ⚡ @angular-helpers/core

Shared signal primitives, worker pools, error boundaries, and platform utilities for modern zoneless Angular 20–22 applications.

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/core
ng add @angular-helpers/core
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

| Primitive / Entry Point                  | Category           | Description                                                                                                                                                        |
| :--------------------------------------- | :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debouncedSignal(source, ms)`            | **Signals**        | Delays propagation of signal updates until idle for `ms` milliseconds.                                                                                             |
| `throttledSignal(source, ms)`            | **Signals**        | Limits signal emissions to at most once per `ms` window.                                                                                                           |
| `previousSignal(source)`                 | **Signals**        | Tracks the previous emitted value of a signal without `effect()`.                                                                                                  |
| `timerSignal(delay, interval?)`          | **Signals**        | Reactive delay/interval signal with automatic `DestroyRef` cleanup.                                                                                                |
| `signalMethod(fn, opts?)`                | **Signals**        | Typed side-effect runner accepting plain values or `Signal<T>` with auto cleanup.                                                                                  |
| `explicitEffect(deps, fn, opts?)`        | **Signals**        | Tracks an explicit tuple of signals/getters and runs `fn` inside `untracked()` with `onCleanup`, `defer`, and `browserOnly`.                                       |
| `mutationSignal(fn, opts?)`              | **Signals**        | Wraps async `Promise` workflows with reactive signals and race-condition guards.                                                                                   |
| `historySignal(source, opts?)`           | **Signals**        | Bounded local undo/redo history stacks for a `WritableSignal<T>`.                                                                                                  |
| `selectSignal(source, projector, opts?)` | **Signals**        | Derives a memoized readonly slice from one or more signals with custom equality.                                                                                   |
| `transferStateSignal(key, init, opts?)`  | **SSR / Signals**  | `WritableSignal<T>` that serializes to Angular `TransferState` on SSR and hydrates synchronously in the browser.                                                   |
| `assertInjector(fn, injector?, runner?)` | **DI / Context**   | Asserts an injection context or runs a callback inside an explicit `Injector`.                                                                                     |
| `createInjectionToken(factory, opts?)`   | **DI / Context**   | Creates a strongly typed `[injectFn, provideFn, token]` tuple for Angular DI.                                                                                      |
| `injectPlatform()`                       | **SSR / Platform** | SSR-safe access to `isBrowser`, `window`, and `document`.                                                                                                          |
| `injectWorkerPool(url, opts?)`           | **Workers**        | Typed Web Worker pool with timeout, queueing, and main-thread fallback.                                                                                            |
| `injectErrorBoundaryReporter()`          | **Resilience**     | Structured error reporting helper for Angular `@boundary` blocks.                                                                                                  |
| `@angular-helpers/core/forms`            | **Forms**          | Reactive `controlValueSignal`, `linkedControlValue`, `controlStatusSignal`, `controlStateSignal`, and `controlEventsSignal` bridges.                               |
| `@angular-helpers/core/router`           | **Router**         | Reactive `injectParams`, `injectQueryParams`, `injectRouteData`, `injectRouteTitle`, `injectFragment`, `injectNavigationEnd`, and `injectNavigationState` signals. |
| `@angular-helpers/core/rxjs-interop`     | **RxJS Interop**   | Optional tree-shakable `rxMethod` and `rxMutationSignal` for `HttpClient` and RxJS pipes.                                                                          |
| `@angular-helpers/core/state`            | **State**          | Lightweight `signalState`, `patchState`, `getState`, `watchState`, call-state & entity helpers, `withStorageSync`, `withTransferState`, and `withDevtools`.        |
| `@angular-helpers/core/utils`            | **Utilities**      | Shared retry, assertion, and functional helpers.                                                                                                                   |

---

## Reactive Forms Signal Bridge (`@angular-helpers/core/forms`)

Bridge Angular Reactive Forms (`FormControl`, `FormGroup`, `FormArray`, `FormRecord`, and `AbstractControl`) to readonly Angular signals via `AbstractControl.events` from the tree-shakable `@angular-helpers/core/forms` secondary entry point (requires `@angular/forms` as an optional peer dependency; zero forms code is bundled when unused):

```typescript
import { Component, computed } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { debouncedSignal } from '@angular-helpers/core';
import {
  controlEventsSignal,
  controlStateSignal,
  controlStatusSignal,
  controlValueSignal,
} from '@angular-helpers/core/forms';

@Component({
  selector: 'app-profile-editor',
  template: `
    <p>Status: {{ status() }} (Valid: {{ state.valid() }}, Dirty: {{ state.dirty() }})</p>
    <p>Debounced name: {{ debouncedName() }}</p>
  `,
})
export class ProfileEditorComponent {
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    role: new FormControl({ value: 'editor', disabled: true }, { nonNullable: true }),
  });

  readonly rawValue = controlValueSignal(this.form, { raw: true });
  readonly status = controlStatusSignal(this.form);
  readonly state = controlStateSignal(this.form);
  readonly latestEvent = controlEventsSignal(this.form);

  readonly debouncedName = debouncedSignal(
    computed(() => this.rawValue().name),
    250,
  );
}
```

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
import { patchState, signalState, withStorageSync } from '@angular-helpers/core/state';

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

> **Preview (`@angular-helpers/core@next`, `22.11.0-next.1`):** `withAsyncStorageSync`, `deepMergeState`, `version` + `migrate` schema migrations, `skipHydration`, `onRehydrateStorage`, and `isHydrated: Signal<boolean>` are available on the `@next` dist-tag (`npm install @angular-helpers/core@next`).

### Normalized Entity Collections (`@next`)

> Available on `@angular-helpers/core@next` (`22.11.0-next.1`): `npm install @angular-helpers/core@next`.

Manage normalized lists (`entityMap` + `ids`) atomically inside `patchState` using tree-shakable CRUD updaters (`addEntity`, `addEntities`, `setEntity`, `setAllEntities`, `updateEntity`, `updateEntities`, `upsertEntity`, `upsertEntities`, `removeEntity`, `removeEntities`, `removeAllEntities`) and derived signal helpers (`selectEntities`, `selectEntityCount`, `selectEntityById`):

```typescript
import { Injectable } from '@angular/core';
import {
  initialCallState,
  initialEntityState,
  patchState,
  removeEntity,
  selectCallStateError,
  selectEntities,
  selectEntityById,
  selectEntityCount,
  selectIsPending,
  setError,
  setFulfilled,
  setPending,
  signalState,
  updateEntity,
  upsertEntity,
} from '@angular-helpers/core/state';

interface Task {
  id: string;
  title: string;
  done: boolean;
}

@Injectable({ providedIn: 'root' })
export class TaskStore {
  readonly state = signalState({
    ...initialEntityState<Task>(),
    ...initialCallState(),
    selectedId: null as string | null,
  });

  readonly tasks = selectEntities(this.state);
  readonly count = selectEntityCount(this.state);
  readonly selectedTask = selectEntityById(this.state, this.state.selectedId);
  readonly isPending = selectIsPending(this.state);
  readonly error = selectCallStateError(this.state);

  startLoad(): void {
    patchState(this.state, setPending());
  }

  save(task: Task): void {
    patchState(this.state, upsertEntity(task), setFulfilled());
  }

  fail(message: string): void {
    patchState(this.state, setError(message));
  }

  toggle(id: string): void {
    patchState(this.state, updateEntity({ id, changes: (task) => ({ done: !task.done }) }));
  }

  remove(id: string): void {
    patchState(this.state, removeEntity(id));
  }
}
```

Use `entityConfig({ selectId, collection })` to key entities by a custom field (such as `sku`) or store multiple named collections inside a single `signalState`. Because `entityMap` and `ids` are plain JSON objects and arrays, they work with `withStorageSync` without custom serializers.

### Companion State Utilities (`@next`)

> Available on `@angular-helpers/core@next` (`22.11.0-next.1`): `npm install @angular-helpers/core@next`.

Import only what you need — every helper is tree-shakable, zoneless, and SSR-safe:

- **Untracked snapshots (`getState`)**: Read the latest state object outside reactive tracking (`const snapshot = getState(state)`).
- **Reactive watching (`watchState`)**: Subscribe to state transitions with automatic `DestroyRef` cleanup (`const ref = watchState(state, (next) => ...)`).
- **Async call-state helpers**: Spread `initialCallState()` into `signalState`, update status atomically via `setPending()`, `setFulfilled()`, `setError(err)`, and `resetCallState()`, and derive signals with `selectIsPending`, `selectIsFulfilled`, `selectCallStateError`, and `selectHasError`.
- **Redux DevTools (`withDevtools`)**: Connect any `signalState` to the browser Redux DevTools extension with custom store names, optional `stateSanitizer`, time-travel jump/reset support, and automatic `DestroyRef` cleanup (safe no-op during SSR or when the extension is absent):

```typescript
import { Injectable, isDevMode } from '@angular/core';
import { getState, signalState, watchState, withDevtools } from '@angular-helpers/core/state';

@Injectable({ providedIn: 'root' })
export class CounterStore {
  readonly state = signalState({ count: 0 });
  readonly devtools = withDevtools(this.state, {
    name: 'CounterStore',
    enabled: isDevMode(),
  });
  readonly watcher = watchState(this.state, (next) => {
    console.log('Counter updated:', next.count);
  });

  snapshot() {
    return getState(this.state);
  }
}
```

---

## Guarantees

- **Zoneless & SSR Ready**: Zero Zone.js assumptions; safe under Angular SSR and incremental hydration.
- **Tree-Shakable**: Pure functions and `sideEffects: false`.

---

## Interactive Documentation & Demo

👉 **[Angular Helpers Core Docs](https://gaspar1992.github.io/angular-helpers/docs/core)**
👉 **[Core Live Demo](https://gaspar1992.github.io/angular-helpers/demo/core)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
