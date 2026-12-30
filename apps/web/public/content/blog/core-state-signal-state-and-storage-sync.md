---
title: 'Deeply Reactive Signal State & Persistence Without Boilerplate: @angular-helpers/core/state'
publishedAt: '2026-12-29'
channel: 'next'
tags: ['core', 'angular', 'state', 'signals', 'zoneless', 'ssr']
package: 'core'
spotlightImage: 'core-state'
excerpt: 'Build lightweight, deeply reactive signal stores in Angular 20-22 with signalState(), patchState(), withStorageSync(), withAsyncStorageSync(), and composable entity updaters from @angular-helpers/core/state.'
---

# Deeply Reactive Signal State & Persistence Without Boilerplate: `@angular-helpers/core/state`

> **Prerelease (`@next`) preview:** `signalState()`, `patchState()`, `withStorageSync()`, and `STATE_SOURCE` shipped in `@angular-helpers/core@22.10.0` (`latest`). `withAsyncStorageSync()` and the normalized entity helpers (`entityConfig()`, `initialEntityState()`, `addEntity()`, `updateEntity()`, `upsertEntity()`, `removeEntity()`, `selectEntities()`, `selectEntityById()`, `selectEntityCount()`) require `@angular-helpers/core@22.11.0-next.1`:
>
> ```bash
> npm install @angular-helpers/core@22.11.0-next.1
> # or track the next dist-tag:
> npm install @angular-helpers/core@next
> ```

When a feature outgrows a handful of standalone `signal()` fields, teams often face an awkward gap: either wire nested `computed()` selectors, immutable updates, and `localStorage` synchronization by hand, or pull in a heavyweight store abstraction with actions, reducers, and extra ceremony.

`@angular-helpers/core/state` is a tree-shakable secondary entry point that closes that gap for zoneless Angular 20–22 applications. It gives you deeply reactive readonly signal trees via `signalState()`, atomic immutable updates via `patchState()`, and SSR-safe synchronous persistence via `withStorageSync()` in `@angular-helpers/core@22.10.0` — plus asynchronous persistence via `withAsyncStorageSync()` and composable normalized entity updaters in `@angular-helpers/core@22.11.0-next.1` (`@next`), with zero external state-management dependencies.

---

## 1. Fine-Grained Nested State: `signalState()` and `patchState()`

`signalState()` wraps a plain state object in a readonly `SignalState<T>` where every nested plain-object property is lazily exposed as its own `DeepSignal`. Callers read fine-grained leaves like `state.pagination.page()` without triggering unrelated recomputations, while all writes flow through `patchState()` in a single atomic update:

```typescript
import { Injectable } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

interface CatalogFilterState {
  query: string;
  pagination: {
    page: number;
    pageSize: number;
  };
}

@Injectable({ providedIn: 'root' })
export class CatalogFilterStore {
  readonly state = signalState<CatalogFilterState>({
    query: '',
    pagination: { page: 1, pageSize: 25 },
  });

  // Fine-grained nested reads:
  // this.state.query()
  // this.state.pagination.page()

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

### Why `signalState()` + `patchState()` Works Well in Zoneless Apps

- **Readonly by default**: Consumers can read any branch as a `Signal` without accidentally calling `.set()` or `.update()` outside the owning store.
- **Single atomic emission**: Passing multiple partial objects and `(state) => Partial<T>` updaters to `patchState()` folds them sequentially and commits once — skipping emission entirely when all patched values are `Object.is`-equal.
- **No injection context required**: `signalState()` and `patchState()` work in services, components, and unit tests alike, with full SSR safety.

---

## 2. SSR-Safe Persistence: `withStorageSync()` and `withAsyncStorageSync()`

Persisting user preferences or draft filters usually means guarding against SSR (`window` is undefined on the server), catching `QuotaExceededError` or corrupt JSON, and wiring an Angular `effect()` to keep storage in sync.

`withStorageSync()` handles synchronous adapters (`localStorage`, `sessionStorage`, or any `{ getItem, setItem, removeItem? }` `StateStorageAdapter`), while `withAsyncStorageSync()` targets asynchronous adapters (`AsyncStateStorageAdapter`) or structural `StateStorageTransport` backends such as IndexedDB or `@angular-helpers/storage` transports:

```typescript
import { Injectable } from '@angular/core';
import {
  patchState,
  signalState,
  withAsyncStorageSync,
  withStorageSync,
  type AsyncStateStorageAdapter,
} from '@angular-helpers/core/state';

@Injectable({ providedIn: 'root' })
export class WorkspacePreferencesStore {
  readonly state = signalState({
    theme: 'light' as 'light' | 'dark',
    sidebarCollapsed: false,
    transientBanner: '',
  });

  // Synchronous localStorage hydration + automatic persistence (no-op on SSR)
  readonly localSync = withStorageSync(this.state, {
    key: 'app:workspace-preferences',
    select: (s) => ({ theme: s.theme, sidebarCollapsed: s.sidebarCollapsed }),
    onError: (err, op) => console.warn(`Storage sync ${op} failed:`, err),
  });

  toggleTheme(): void {
    patchState(this.state, (s) => ({
      theme: s.theme === 'light' ? ('dark' as const) : ('light' as const),
    }));
  }
}

export function attachAsyncDraftSync(
  adapter: AsyncStateStorageAdapter,
  draft = signalState({ title: '', body: '' }),
) {
  return withAsyncStorageSync(draft, {
    key: 'app:article-draft',
    storage: adapter,
    onError: (err, op) => console.warn(`Async storage ${op} failed:`, err),
  });
}
```

Both helpers return a control handle (`StorageSyncRef` / `AsyncStorageSyncRef`) exposing `hydrate()`, `persist()`, `clear()`, and `destroy()` so you can force re-hydration, clear persisted keys on sign-out, or stop the persistence effect explicitly. On the server, both return safe no-op handles without touching browser globals.

---

## 3. Composable Normalized Collections: Entity Updaters & Selectors

For collection-heavy stores, `@angular-helpers/core/state` provides pure `PartialStateUpdater` helpers that plug straight into `patchState()`, alongside fine-grained `computed()` selectors (`selectEntities`, `selectEntityCount`, and `selectEntityById`). Use `entityConfig()` when you need a custom `selectId` function or multiple named collections in a single store:

```typescript
import { Injectable } from '@angular/core';
import {
  addEntity,
  entityConfig,
  initialEntityState,
  patchState,
  removeEntity,
  selectEntities,
  selectEntityById,
  selectEntityCount,
  signalState,
  updateEntity,
  upsertEntity,
} from '@angular-helpers/core/state';

interface Task {
  readonly code: string;
  readonly title: string;
  readonly completed: boolean;
}

const taskConfig = entityConfig<Task, 'tasks'>({
  collection: 'tasks',
  selectId: (task) => task.code,
});

@Injectable({ providedIn: 'root' })
export class TaskBoardStore {
  readonly state = signalState({
    ...initialEntityState(taskConfig),
    selectedCode: null as string | null,
  });

  readonly tasks = selectEntities(this.state, taskConfig);
  readonly totalTasks = selectEntityCount(this.state, taskConfig);
  readonly selectedTask = selectEntityById(this.state, this.state.selectedCode, taskConfig);

  add(task: Task): void {
    patchState(this.state, addEntity(task, taskConfig));
  }

  rename(code: string, title: string): void {
    patchState(this.state, updateEntity({ id: code, changes: { title } }, taskConfig));
  }

  save(task: Task): void {
    patchState(this.state, upsertEntity(task, taskConfig));
  }

  remove(code: string): void {
    patchState(this.state, removeEntity(code, taskConfig));
  }
}
```

Because `selectEntities()` and `selectEntityCount()` read the fine-grained `ids` and `entityMap` leaf signals directly from `SignalState`, updating unrelated fields like `selectedCode` never forces collection recomputation.

---

## Explore the Docs & Interactive Demo

- API Reference: [`signalState`](https://gaspar1992.github.io/angular-helpers/docs/core/signal-state), [`patchState`](https://gaspar1992.github.io/angular-helpers/docs/core/patch-state), and [`withStorageSync`](https://gaspar1992.github.io/angular-helpers/docs/core/with-storage-sync)
- Live Playground: Try the interactive [`@angular-helpers/core` demo](/demo/core)
