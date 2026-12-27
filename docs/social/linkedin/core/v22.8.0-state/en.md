---
package: core
release: 22.8.0-state
lang: en
title: 'Deeply reactive signal state and SSR-safe storage sync with @angular-helpers/core/state'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-signal-state-and-storage-sync?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0-state&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/core-state.png'
tags: ['Angular', 'Angular22', 'Signals', 'StateManagement', 'TypeScript']
---

Need fine-grained, readonly signal state with browser persistence in Angular 22 — without adding heavy store boilerplate?

`@angular-helpers/core/state` ships a lightweight, tree-shakable secondary entry point with `signalState()`, `patchState()`, `withStorageSync()`, and `DeepSignal<T>` typing for nested object trees:

```typescript
import { Injectable } from '@angular/core';
import {
  type DeepSignal,
  patchState,
  signalState,
  withStorageSync,
} from '@angular-helpers/core/state';

interface FilterState {
  query: string;
  pagination: { page: number; pageSize: number };
}

@Injectable({ providedIn: 'root' })
export class FilterStore {
  readonly state = signalState<FilterState>({
    query: '',
    pagination: { page: 1, pageSize: 25 },
  });

  readonly pagination: DeepSignal<FilterState['pagination']> = this.state.pagination;
  readonly sync = withStorageSync(this.state, { key: 'catalog-filters' });

  setQuery(query: string): void {
    patchState(this.state, { query }, (s) => ({
      pagination: { ...s.pagination, page: 1 },
    }));
  }
}
```

Why teams use `@angular-helpers/core/state`:

- Lazy `DeepSignal` reads (`state.pagination.page()`) keep templates and `computed()` expressions finely scoped.
- `patchState()` folds multiple partial objects or updater functions into a single atomic signal update.
- `withStorageSync()` hydrates and persists to sync or async storage adapters while remaining a clean no-op during SSR.

Full guide & examples:
https://gaspar1992.github.io/angular-helpers/blog/core-signal-state-and-storage-sync?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0-state&utm_content=en

#Angular #Angular22 #Signals #StateManagement #TypeScript
