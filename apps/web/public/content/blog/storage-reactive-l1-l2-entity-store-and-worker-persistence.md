---
title: 'Tiered L1/L2 Signal Storage, EntityStore, and Worker Persistence with @angular-helpers/storage'
publishedAt: '2026-12-30'
tags: ['storage', 'angular', 'signals', 'indexeddb', 'cache-api', 'web-workers']
package: 'storage'
spotlightImage: 'storage'
excerpt: 'Build tiered L1/L2 reactive storage in Angular 20-22 with provideStorage(with*()), injectStorageSignal(), injectStorageResource(), O(1) EntityStore signals, and off-main-thread worker persistence.'
---

# Tiered L1/L2 Signal Storage, `EntityStore`, and Worker Persistence with `@angular-helpers/storage`

Browser persistence in Angular apps often forces an awkward tradeoff: `localStorage` is synchronous but blocks the main thread on large payloads, while `IndexedDB` and the `Cache API` are asynchronous and require manual synchronization with component state.

`@angular-helpers/storage` (`22.9.0`) unifies both layers behind a tiered L1/L2 model: fast synchronous Angular Signals in memory backed by composable asynchronous L2 transports, optional AES-GCM encryption, TOON serialization, and an O(1) reactive `EntityStore`.

---

## 1. Composable Transports with `provideStorage(with*())`

Plain JSON Web Storage with an SSR-safe in-memory fallback works out of the box without bundling IndexedDB, Cache API, workers, or crypto. When your application needs additional backends or serialization features, opt into them explicitly:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideStorage,
  withCacheApi,
  withCrypto,
  withIndexedDB,
  withToon,
  withWebStorage,
} from '@angular-helpers/storage';

export const appConfig: ApplicationConfig = {
  providers: [
    provideStorage(
      withWebStorage(),
      withIndexedDB(),
      withCacheApi(),
      withCrypto('app-secret-passphrase'),
      withToon(),
    ),
  ],
};
```

Requesting `encrypt: true`, `serializer: 'toon'`, or an unregistered `storageType` (such as `'indexeddb'` or `'cacheapi'`) without registering the corresponding `with*()` helper fails fast with a clear runtime message rather than silently falling back.

---

## 2. Reactive Keys with `injectStorageSignal()` and `injectStorageResource()`

Both `injectStorageSignal()` and `injectStorageResource()` accept either static `string` keys or reactive `Signal<string>` keys, automatically reloading when the key changes:

```typescript
import { Component, signal } from '@angular/core';
import { injectStorageResource, injectStorageSignal } from '@angular-helpers/storage';

@Component({
  selector: 'app-preferences',
  template: `
    <p>Theme: {{ theme() }}</p>
    <p>Draft: {{ draft.resource.value() }}</p>
    <button type="button" (click)="toggleTheme()">Toggle Theme</button>
  `,
})
export class PreferencesComponent {
  readonly docId = signal('draft:1');
  readonly theme = injectStorageSignal<'light' | 'dark'>('app-theme', 'dark');
  readonly draft = injectStorageResource(this.docId, '');

  toggleTheme(): void {
    this.theme.update((current) => (current === 'dark' ? 'light' : 'dark'));
  }
}
```

---

## 3. O(1) Entity Tracking with `@angular-helpers/storage/entity-store`

For collections persisted to IndexedDB or Web Storage, `@angular-helpers/storage/entity-store` provides `injectEntityStore()` with freeze-on-write immutability and surgical per-ID signals so updating one entity never triggers unrelated item subscriptions:

```typescript
import { Component } from '@angular/core';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface Product {
  id: string;
  name: string;
}

@Component({
  selector: 'app-catalog',
  template: `
    <p>Selected: {{ featured()?.name ?? 'None' }}</p>
    <button type="button" (click)="seed()">Add Product</button>
  `,
})
export class CatalogComponent {
  readonly store = injectEntityStore<string, Product>({
    idKey: 'id',
    persistKey: 'products',
    storageOptions: { storageType: 'indexeddb' },
  });

  readonly featured = this.store.entitySignal('p1');

  seed(): void {
    this.store.setOne({ id: 'p1', name: 'Angular Guide' });
  }
}
```

---

## 4. Off-Main-Thread Storage Worker

To keep IndexedDB writes, TOON compression, and AES-GCM encryption off the UI thread, attach the hardened worker handler in `storage.worker.ts` and wire `withWorker()` in `provideStorage(...)`:

```typescript
/// <reference lib="webworker" />
import { attachStorageWorker } from '@angular-helpers/storage/worker';

attachStorageWorker();
```

For offline mutation queueing and replay, `@angular-helpers/storage/offline-sync` also ships `OfflineSyncService` as an isolated secondary entry point.

---

## Getting Started

```bash
ng add @angular-helpers/storage
```

Explore the full API reference in the [Storage documentation](https://gaspar1992.github.io/angular-helpers/docs/storage) or try the [interactive Storage demo](https://gaspar1992.github.io/angular-helpers/demo/storage).
