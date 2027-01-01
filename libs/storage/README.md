# 💾 @angular-helpers/storage

Tiered, encrypted reactive storage for Angular 20–22. Combines synchronous L1 Signal state with asynchronous L2 persistence (LocalStorage, SessionStorage, IndexedDB, Cache API, or Web Worker transports), reactive `Signal<string>` keys, and O(1) `EntityStore`.

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/storage
ng add @angular-helpers/storage
```

### 2. Tree-Shakable Provider Setup

Plain JSON `localStorage` / `sessionStorage` with SSR in-memory fallback works out of the box with zero extra configuration via the lightweight `DefaultStorageTransport` (without bundling IndexedDB, Cache API, workers, WebCrypto, or TOON).

Opt into additional transports, encryption, or TOON serialization using composable `with*()` features:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideStorage,
  withWebStorage,
  withIndexedDB,
  withCacheApi,
  withCrypto,
  withToon,
} from '@angular-helpers/storage';

export const appConfig: ApplicationConfig = {
  providers: [
    provideStorage(
      withWebStorage(),
      withIndexedDB(),
      withCacheApi(),
      withCrypto('app-secret-passphrase'), // Required when encrypt: true is used
      withToon(), // Required when serializer: 'toon' is used
    ),
  ],
};
```

> Requesting `encrypt: true`, `serializer: 'toon'`, or an unregistered `storageType` (such as `'indexeddb'` or `'cacheapi'`) without registering the matching `with*()` feature throws a clear runtime error.

### 3. Signal & Resource Storage (Static or Reactive Keys)

```typescript
import { Component, signal } from '@angular/core';
import { injectStorageSignal, injectStorageResource } from '@angular-helpers/storage';

@Component({
  selector: 'app-prefs',
  template: `
    <p>Theme: {{ theme() }}</p>
    <p>Draft: {{ draft.resource.value() }}</p>
  `,
})
export class PrefsComponent {
  readonly docId = signal('draft:1');
  readonly theme = injectStorageSignal<'light' | 'dark'>('app-theme', 'dark');
  readonly draft = injectStorageResource(this.docId, '');
}
```

### 4. O(1) Reactive `EntityStore` (`@angular-helpers/storage/entity-store`)

```typescript
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface Product {
  id: string;
  name: string;
}

const store = injectEntityStore<string, Product>({
  idKey: 'id',
  persistKey: 'products',
  storageOptions: { storageType: 'indexeddb' },
});

store.setOne({ id: 'p1', name: 'Angular Guide' });
const item = store.entitySignal('p1'); // O(1) Signal<Product | undefined>
```

---

## Core Primitives & Secondary Entry Points

| Primitive / Entry Point                                                | Category         | Description                                                                                                                                                                                                                                                                                                                                                                            |
| :--------------------------------------------------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `provideStorage(...features)`                                          | **DI Setup**     | Composes `withWebStorage()`, `withIndexedDB()`, `withCacheApi()`, `withWorker(factory?, opts?)`, `withCrypto()`, `withToon()`. `withWorker()` routes `'indexeddb'` by default (opt into `'cacheapi'` via `{ storageTypes: ['indexeddb', 'cacheapi'] }`), keeping `withWebStorage()` (`'local'`/`'session'`), `'memory'`, and main-thread `withCacheApi()` isolated on the main thread. |
| `injectStorageSignal(key, defaultValue, opts?)`                        | **Signals**      | L1/L2 signal supporting static `string` or reactive `Signal<string>` keys with lightweight default Web Storage.                                                                                                                                                                                                                                                                        |
| `injectStorageResource(key, defaultValue, opts?)`                      | **Resources**    | Angular `resource()`-backed storage synced to reactive `Signal<string>` keys.                                                                                                                                                                                                                                                                                                          |
| `@angular-helpers/storage/entity-store`                                | **Entity State** | `EntityStore` & `injectEntityStore(options)` with freeze-on-write and O(1) `entitySignal(id)`.                                                                                                                                                                                                                                                                                         |
| `@angular-helpers/storage/offline-sync`                                | **Offline**      | `OfflineSyncService` for queueing mutations offline and replaying when connectivity returns.                                                                                                                                                                                                                                                                                           |
| `@angular-helpers/storage/transports`                                  | **Transports**   | Individual transports (`WebStorageTransport`, `IndexedDBTransport`, `CacheApiTransport`, `WorkerStorageTransport`, `LocalStorageTransport`).                                                                                                                                                                                                                                           |
| `attachStorageWorker(...features)` (`@angular-helpers/storage/worker`) | **Web Worker**   | Binds a hardened IndexedDB + BroadcastChannel RPC handler with composable `withWorkerCrypto()`, `withWorkerToon()`, and `withWorkerSerializer(...)` features and no hardcoded passphrase.                                                                                                                                                                                              |

### 5. Web Worker Entry (`storage.worker.ts`)

Opt into encryption and TOON serialization inside the worker using composable `withWorker*()` features (mirroring `provideStorage(...)` on the main thread):

```typescript
/// <reference lib="webworker" />
import {
  attachStorageWorker,
  withWorkerCrypto,
  withWorkerToon,
} from '@angular-helpers/storage/worker';

attachStorageWorker(withWorkerCrypto(), withWorkerToon());
```

For a minimal JSON-only worker bundle (tree-shaking out WebCrypto and TOON code), call `attachStorageWorker()` with no features:

```typescript
/// <reference lib="webworker" />
import { attachStorageWorker } from '@angular-helpers/storage/worker';

attachStorageWorker();
```

> When `encrypt: true` is enabled, register `withWorkerCrypto()` in `attachStorageWorker(...)` and provide an explicit `passphrase` via `withCrypto(passphrase)`, `provideStorage({ passphrase })`, or `options.passphrase` — the worker never falls back to a hardcoded default key.

---

## Interactive Documentation & Demo

👉 **[Storage Docs](https://gaspar1992.github.io/angular-helpers/docs/storage)**
👉 **[Storage Live Demo](https://gaspar1992.github.io/angular-helpers/demo/storage)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
