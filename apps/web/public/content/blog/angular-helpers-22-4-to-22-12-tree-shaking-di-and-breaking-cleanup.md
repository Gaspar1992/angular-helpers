---
title: 'Angular Helpers 22.4 to 22.12: Tree-Shaking, DI Primitives, and Breaking API Cleanup'
publishedAt: '2026-12-22'
tags:
  [
    'release',
    'angular',
    'browser-web-apis',
    'storage',
    'security',
    'worker-http',
    'core',
    'migration',
  ]
package: 'browser-web-apis'
excerpt: 'Everything in the December 2026 release wave across 8 updated packages in the 9-package @angular-helpers/* suite (while @angular-helpers/schematics stays at 1.0.0): why we stay on the 22.x line aligned with Angular 22, migration guides for security/storage/browser-web-apis, performance wins, and the rebuilt docs and demo experience.'
---

# Angular Helpers `22.4` to `22.12`: Tree-Shaking, DI Primitives, and Breaking API Cleanup

This release wave ships accumulated improvements across **8 updated packages in the 9-package `@angular-helpers/*` suite** (while `@angular-helpers/schematics` stays at `1.0.0`) — from stricter tree-shaking and composable providers to overdue API cleanups, signal performance tuning, and a rebuilt docs and demo experience.

---

## Why This Wave Stays on `22.x`

We keep `@angular-helpers/*` major versions **aligned with Angular's major version** (currently **Angular 22**). Even though this release includes targeted breaking cleanups of APIs that were already marked deprecated in earlier `22.x` releases, bumping to `23` would break that mental model for consumers.

Instead, we shipped a coordinated minor wave on `22.x` alongside this migration guide so you can upgrade predictably with clear before/after steps:

| Package                             | Previous  | New       |
| ----------------------------------- | --------- | --------- |
| `@angular-helpers/core`             | `22.7.0`  | `22.8.0`  |
| `@angular-helpers/browser-web-apis` | `22.10.0` | `22.11.0` |
| `@angular-helpers/storage`          | `22.7.0`  | `22.8.0`  |
| `@angular-helpers/security`         | `22.11.0` | `22.12.0` |
| `@angular-helpers/worker-http`      | `22.7.0`  | `22.8.0`  |
| `@angular-helpers/openlayers`       | `22.10.0` | `22.11.0` |
| `@angular-helpers/testing`          | `22.3.0`  | `22.4.0`  |
| `@angular-helpers/yjs`              | `22.3.0`  | `22.4.0`  |

> [!NOTE]
> `@angular-helpers/schematics` stays at `1.0.0` because no changes landed in `libs/schematics` since its initial release.

---

## Breaking Changes & Migration Guide

### 1. `@angular-helpers/security@22.12.0`: Pure Feature-Based `provideSecurity`

The legacy `SecurityConfig` runtime branch has been removed from `provideSecurity(...features)` so the function carries **zero static references** to unused security services or `REGEX_WORKER_INLINE`.

```typescript
// Recommended: composable tree-shakable features
import {
  provideSecurity,
  withWebCrypto,
  withRateLimiter,
  withSessionIdle,
} from '@angular-helpers/security';

export const appConfig = {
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

If you need a temporary bridge while migrating from a legacy `SecurityConfig` object, switch to the separate deprecated `provideSecurityConfig(config?)` helper:

```typescript
import { provideSecurityConfig } from '@angular-helpers/security';

export const appConfig = {
  providers: [provideSecurityConfig({/* legacy config */})],
};
```

---

### 2. `@angular-helpers/storage@22.8.0`: Composable Providers & Secondary Entry Points

`provideStorage(...)` now accepts tree-shakable feature functions: `withWebStorage()`, `withIndexedDB()`, `withCacheApi()`, `withWorker()`, `withCrypto()`, and `withToon()`. Unregistered storage types and features fail fast with clear runtime errors instead of silently pulling in unused transports, WebCrypto, or TOON.

```typescript
import {
  provideStorage,
  withWebStorage,
  withIndexedDB,
  withCrypto,
} from '@angular-helpers/storage';

export const appConfig = {
  providers: [provideStorage(withWebStorage(), withIndexedDB(), withCrypto())],
};
```

#### Moved Exports

Update imports for specialized storage primitives to their dedicated secondary entry points:

| Symbol                                                                                                              | New Entry Point                         |
| ------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `EntityStore`, `injectEntityStore`                                                                                  | `@angular-helpers/storage/entity-store` |
| `OfflineSyncService`                                                                                                | `@angular-helpers/storage/offline-sync` |
| `LocalStorageTransport`, `WebStorageTransport`, `IndexedDBTransport`, `CacheApiTransport`, `WorkerStorageTransport` | `@angular-helpers/storage/transports`   |

This release also replaces the monolithic `LocalStorageTransport` fallback in `resolveStorageTransport()` with the lightweight `DefaultStorageTransport`, adds lazy versioned signals and `WeakRef` tracking in `EntityStore`, persists network-first caches in the background, and surfaces storage errors clearly.

---

### 3. `@angular-helpers/browser-web-apis@22.11.0`: Legacy Cleanup & New `a11y` Entry Point

Two sets of overdue `v22` deprecated wrappers have been removed:

#### `WebStorageService` (14 wrappers removed)

Migrate from flat methods (`setLocalStorage`, `getSessionStorage`, `watchLocalStorage`, etc.) to the namespaced API:

```typescript
// Before
storage.setLocalStorage('theme', 'dark');
const theme = storage.getLocalStorage<string>('theme');

// After
storage.local.set('theme', 'dark');
const theme = storage.local.get<string>('theme');
```

`storage.local` and `storage.session` expose `set`, `get`, `remove`, `clear`, `size`, `watch`, and `native`. `WebStorageService.isSupported()` and `WebStorageService.getStorageEvents()` remain unchanged.

#### `WebSocketService` (13 legacy APIs + 100ms polling removed)

The legacy single-client methods and internal `toObservableLike()` `setInterval(..., 100)` polling loop have been removed. Use `createClient(config)` for explicit multi-socket lifecycle management:

```typescript
// Before
wsService.connect({ url: 'wss://example.com/ws' });
wsService.send({ type: 'ping' });

// After
const client = wsService.createClient({ url: 'wss://example.com/ws' });
client.send({ type: 'ping' });
// client.status(), client.messages$, client.request(), client.close()
```

#### New Additions in `browser-web-apis@22.11.0`

- New `@angular-helpers/browser-web-apis/a11y` entry point (including `LiveAnnouncerService`).
- Structured `BrowserApiError` for consistent error handling.
- `{ injector }` option support across all 40 browser helpers.
- Secure-context metadata and `TransferState` hydration improvements.

---

## Performance & Architecture Highlights

- **`@angular-helpers/core@22.8.0`**: Centralized browser DI tokens, reusable DI primitives, `{ injector }` support, and SSR/`TransferState` refinements.
- **`@angular-helpers/worker-http@22.8.0`**: Empty-state gating on online queue drains so idle queues avoid unnecessary work, plus faster transferable scans and UTF-8 checks.
- **`@angular-helpers/openlayers@22.11.0`**: SSR/hydration fixes and DI/performance polish.
- **`@angular-helpers/testing@22.4.0` & `@angular-helpers/yjs@22.4.0`**: Angular 20–22 peer dependency and DI alignment.

---

## Rebuilt Docs & Interactive Demo Experience

Alongside the library releases, the documentation site received a major UX upgrade:

- **Above-the-fold split hero** with an interactive code showcase and synchronized install command bar.
- **Unified docs sidebar** with a built-in package switcher and docked Vitals indicator.
- **Consolidated demo shell** featuring contextual docs links, tabbed code/demo views, StackBlitz launch support, and API support banners.
- **Blog tokenization and filtering** with package-specific call-to-action cards.
- **WCAG 2.2 AA accessibility hardening** verified across unit tests, axe-core audits, and Playwright E2E checks.

---

## Upgrading

Install the updated packages with your preferred package manager:

```bash
pnpm add @angular-helpers/core@22.8.0 @angular-helpers/browser-web-apis@22.11.0 @angular-helpers/storage@22.8.0 @angular-helpers/security@22.12.0 @angular-helpers/worker-http@22.8.0 @angular-helpers/openlayers@22.11.0 @angular-helpers/testing@22.4.0 @angular-helpers/yjs@22.4.0
```

Only install the packages your application uses. Full details for each package are available in the [documentation](/docs) and [CHANGELOG](https://github.com/Gaspar1992/angular-helpers/blob/main/CHANGELOG.md).
