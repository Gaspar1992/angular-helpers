---
title: 'Angular Helpers 22.7 to 22.11: Tree-Shakable Security, Hardened Storage, and Open/Closed DI'
publishedAt: '2026-12-12'
tags: ['release', 'security', 'storage', 'worker-http', 'openlayers', 'browser-web-apis', 'angular']
package: 'security'
excerpt: 'A deep dive into the November and December 2026 releases across @angular-helpers/*: provideSecurity(with*()), injectSessionIdle(), injectRateLimiter(), createStorageWorkerHandler, StorageLogger, EntityStore.entitySignal(id), OfflineQueueStore, OL_LAYER_FACTORIES, and new browser-web-apis signal primitives.'
---

# Angular Helpers `22.7.0` to `22.11.0`: Tree-Shakable Security, Hardened Storage, and Open/Closed DI

Between late November and December 2026, we shipped a focused wave of architecture, security, and developer experience improvements across the `@angular-helpers/*` ecosystem. Here is a practical tour of the highlights and the engineering tradeoffs behind them.

---

## 1. Tree-Shakable Security with `provideSecurity(with*())` (`v22.11.0`)

Previously, enabling features via a flat config object (`provideSecurity({ enableWebCrypto: true, ... })`) forced bundlers to retain unused service imports. `@angular-helpers/security` now provides **14 composable `with*()` feature helpers** alongside signal-first injection primitives `injectSessionIdle()` and `injectRateLimiter()`:

```typescript
import { ApplicationConfig } from '@angular/core';
import {
  provideSecurity,
  withWebCrypto,
  withRateLimiter,
  withSessionIdle,
} from '@angular-helpers/security';

export const appConfig: ApplicationConfig = {
  providers: [
    provideSecurity(
      withWebCrypto(),
      withRateLimiter({
        defaults: { login: { type: 'sliding-window', max: 5, windowMs: 60_000 } },
      }),
      withSessionIdle(),
    ),
  ],
};
```

Inside a component, `injectSessionIdle()` and `injectRateLimiter()` expose readonly signals (`isIdle`, `isWarning`, `timeRemaining`, `canExecute`, `remaining`) and clean up automatically via `DestroyRef` — with zero Zone.js dependency:

```typescript
import { Component } from '@angular/core';
import { injectRateLimiter, injectSessionIdle } from '@angular-helpers/security';

@Component({
  selector: 'app-secure-actions',
  template: `
    @if (idle.isWarning()) {
      <p>Session expiring in {{ idle.timeRemaining() }}ms</p>
    }
    <button [disabled]="!limiter.canExecute('submit')()" (click)="submit()">
      Submit ({{ limiter.remaining('submit')() }} left)
    </button>
  `,
})
export class SecureActionsComponent {
  readonly idle = injectSessionIdle({ timeoutMs: 300_000, warningThresholdMs: 30_000 });
  readonly limiter = injectRateLimiter();

  async submit(): Promise<void> {
    if (await this.limiter.tryConsume('submit')) {
      // Proceed with protected action
    }
  }
}
```

---

## 2. Hardened Storage Worker, `StorageLogger`, and O(1) `EntityStore` (`v22.7.0`)

`@angular-helpers/storage` received three major architectural upgrades:

1. **Framework-agnostic Worker RPC (`@angular-helpers/storage/worker`)**: `createStorageWorkerHandler` and `attachStorageWorker` let you stand up a storage worker in two lines with a Null Object fallback when `BroadcastChannel` is unavailable.
2. **Explicit encryption passphrase**: Removed hardcoded fallback passphrases — `encrypt: true` now requires an explicit passphrase via `provideStorage({ passphrase })`, `SECURE_STORAGE_PASSPHRASE`, or per-call options.
3. **Structured logging (`StorageLogger`) & O(1) entity reactivity**: Replaced direct `console.*` calls with `provideStorage({ logger })` (defaulting to `NOOP_STORAGE_LOGGER`), added reactive `Signal<string>` keys for `injectStorageSignal` / `injectStorageResource`, and shipped surgical O(1) `EntityStore.entitySignal(id)`:

```typescript
import { provideStorage, type StorageLogger } from '@angular-helpers/storage';
import { EntityStore } from '@angular-helpers/storage/entity-store';

const customLogger: StorageLogger = {
  warn: (msg, ...args) => telemetry.warn(msg, args),
  error: (msg, ...args) => telemetry.error(msg, args),
};

// In app.config.ts
provideStorage({
  passphrase: runtimeConfig.storagePassphrase,
  logger: customLogger,
});

// Granular O(1) entity tracking — only re-evaluates when 'user-42' changes
const users = new EntityStore<string, { id: string; name: string }>({ idKey: 'id' });
const activeUser = users.entitySignal('user-42');
```

---

## 3. Decoupled `OfflineQueueStore` in `@angular-helpers/worker-http` (`v22.7.0`)

In `@angular-helpers/worker-http/interceptors`, we extracted `OfflineQueueStore` (`IndexedDBQueueStore` and `InMemoryQueueStore`) plus `WorkerHttpLogger` / `NOOP_WORKER_HTTP_LOGGER`.

Decoupling queue persistence from offline replay orchestration makes custom storage adapters trivial and makes unit testing offline replay deterministic without IndexedDB mocks:

```typescript
import {
  createWorkerPipeline,
  offlineSyncQueueInterceptor,
  InMemoryQueueStore,
} from '@angular-helpers/worker-http/interceptors';

const pipeline = createWorkerPipeline([
  offlineSyncQueueInterceptor({
    store: new InMemoryQueueStore(),
  }),
]);
```

---

## 4. Open/Closed Layer Extensibility in `@angular-helpers/openlayers` (`v22.10.0`)

`@angular-helpers/openlayers/layers` now exposes `OL_LAYER_FACTORIES`, `OL_FORMAT_FACTORIES`, `provideLayerFactories()`, and `provideFormatFactories()`. Instead of forking internal builders to add a custom layer or geospatial format, register your factory via Angular DI:

```typescript
import { provideLayerFactories } from '@angular-helpers/openlayers/layers';
import TileLayer from 'ol/layer/Tile';

export const mapProviders = [
  provideLayerFactories({
    customRaster: (config) => new TileLayer({ opacity: config.opacity ?? 1 }),
  }),
];
```

---

## 5. New Signal Primitives in `@angular-helpers/browser-web-apis` (`v22.10.0`)

`@angular-helpers/browser-web-apis` added three SSR-safe, zoneless-friendly `inject*()` primitives:

- `injectFullscreen()` — reactive `isFullscreen()` and `isSupported()` signals with `enter()`, `exit()`, and `toggle()`.
- `injectNotifications()` — reactive `permission()` and `isSupported()` signals with `requestPermission()` and `show()`.
- `injectWebShare()` — reactive `isSupported()`, `canShareFiles()`, `isSharing()`, and `lastError()` signals with `share()`.

```typescript
import { Component } from '@angular/core';
import {
  injectFullscreen,
  injectNotifications,
  injectWebShare,
} from '@angular-helpers/browser-web-apis';

@Component({
  selector: 'app-media-toolbar',
  template: `
    <button (click)="fullscreen.toggle()">
      {{ fullscreen.isFullscreen() ? 'Exit Fullscreen' : 'Fullscreen' }}
    </button>
    @if (webShare.isSupported()) {
      <button (click)="shareArticle()">Share</button>
    }
  `,
})
export class MediaToolbarComponent {
  readonly fullscreen = injectFullscreen();
  readonly notifications = injectNotifications();
  readonly webShare = injectWebShare();

  shareArticle(): void {
    void this.webShare.share({
      title: 'Angular Helpers',
      url: 'https://gaspar1992.github.io/angular-helpers/',
    });
  }
}
```

---

## Explore the Demos & Docs

Every package ships an Angular CLI `ng-add` schematic and interactive documentation:

- [Security Docs & Demo](https://gaspar1992.github.io/angular-helpers/demo/security)
- [Storage Docs & Demo](https://gaspar1992.github.io/angular-helpers/demo/storage)
- [Worker HTTP Docs & Demo](https://gaspar1992.github.io/angular-helpers/demo/worker-http)
- [OpenLayers Docs & Demo](https://gaspar1992.github.io/angular-helpers/demo/openlayers)
- [Browser Web APIs Docs & Demo](https://gaspar1992.github.io/angular-helpers/demo/browser-apis)
