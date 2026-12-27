---
title: 'Lightweight Deep Signal State and Storage Sync with @angular-helpers/core/state'
publishedAt: '2026-12-27'
tags: ['core', 'angular', 'signals', 'state-management', 'zoneless', 'ssr']
package: 'core'
excerpt: 'Build fine-grained, readonly signal stores with signalState(), atomic updates via patchState(), DeepSignal typing, and SSR-safe persistence using withStorageSync() from @angular-helpers/core/state.'
---

# Lightweight Deep Signal State and Storage Sync with `@angular-helpers/core/state`

Many Angular feature modules need structured, deeply reactive state with immutable updates and browser storage persistence — without adopting a heavy action/reducer boilerplate layer.

`@angular-helpers/core/state` provides a tree-shakable secondary entry point with four focused primitives: `signalState()`, `patchState()`, `withStorageSync()`, and the `DeepSignal<T>` type. Every nested plain-object property is lazily exposed as a fine-grained readonly `Signal`, mutations stay atomic and explicit, and persistence degrades cleanly during SSR.

---

## 1. Deeply Reactive, Readonly State with `signalState()` and `patchState()`

`signalState()` wraps a plain state tree in a readonly `SignalState<T>` proxy. Nested objects become `DeepSignal` branches automatically, so templates and `computed()` expressions only re-evaluate when the specific leaf they read changes.

```typescript
import { Injectable } from '@angular/core';
import { type DeepSignal, patchState, signalState } from '@angular-helpers/core/state';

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

  readonly pagination: DeepSignal<FilterState['pagination']> = this.state.pagination;

  setQuery(query: string): void {
    patchState(this.state, { query }, (current) => ({
      pagination: { ...current.pagination, page: 1 },
    }));
  }

  nextPage(): void {
    patchState(this.state, (current) => ({
      pagination: { ...current.pagination, page: current.pagination.page + 1 },
    }));
  }
}
```

### Why Teams Choose `signalState()`

- **Readonly by default**: Direct callers can read `state.pagination.page()` without accidental mutations; writes flow exclusively through `patchState()`.
- **Atomic multi-updater patches**: Passing multiple partial objects or `(state) => Partial<T>` updaters to `patchState()` folds them into a single signal update.
- **Zero injection-context lock-in**: `signalState()` works in services, components, or plain TypeScript modules in zoneless and SSR apps.

---

## 2. SSR-Safe Persistence with `withStorageSync()`

`withStorageSync()` hydrates a `SignalState` from `localStorage`, `sessionStorage`, or a custom async adapter (including `@angular-helpers/storage` transports), persists subsequent changes automatically, and becomes a safe no-op during server-side rendering.

```typescript
import { Injectable } from '@angular/core';
import { patchState, signalState, withStorageSync } from '@angular-helpers/core/state';

interface PreferencesState {
  theme: 'light' | 'dark';
  density: 'compact' | 'comfortable';
  transientBanner: string | null;
}

@Injectable({ providedIn: 'root' })
export class PreferencesStore {
  readonly state = signalState<PreferencesState>({
    theme: 'dark',
    density: 'comfortable',
    transientBanner: null,
  });

  readonly sync = withStorageSync(this.state, {
    key: 'app-preferences',
    select: ({ theme, density }) => ({ theme, density }),
  });

  setTheme(theme: PreferencesState['theme']): void {
    patchState(this.state, { theme });
  }

  resetPersisted(): void {
    this.sync.clear();
  }
}
```

Use `select` to persist only durable preferences while keeping transient UI flags in memory, and call `sync.clear()` or `sync.hydrate()` whenever you need explicit lifecycle control.

---

## 3. Isolated Secondary Entry Point

Because `@angular-helpers/core/state` ships as a dedicated secondary entry point, applications that only import signal helpers from `@angular-helpers/core` never bundle state management or storage sync code.

Explore the full API reference in the [Core documentation](https://gaspar1992.github.io/angular-helpers/docs/core).
