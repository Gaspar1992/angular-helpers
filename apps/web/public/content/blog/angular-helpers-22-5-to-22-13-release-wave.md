---
title: 'Angular Helpers 22.5 to 22.13: Signal Primitives, Keyboard & Breakpoint APIs, Worker Fallbacks, and Domain Entry Points'
publishedAt: '2026-12-28'
tags:
  [
    'release',
    'angular',
    'core',
    'browser-web-apis',
    'openlayers',
    'security',
    'storage',
    'worker-http',
    'testing',
    'yjs',
    'schematics',
  ]
package: 'none'
excerpt: 'A complete guide to the v22.5–v22.13 release wave across all nine published @angular-helpers/* packages: linkedQueryParam, derivedAsync, rxDerivedAsync, optimistic mutations, SSR-by-default, keyboard & breakpoint signals, worker-http fallbacks, per-map OlMapService, HKDF storage encryption, incremental Yjs awareness, runner-agnostic testing spies, and automated ng update migrations.'
---

# Angular Helpers `22.5` to `22.13`: Signal Primitives, Keyboard & Breakpoint APIs, Worker Fallbacks, and Domain Entry Points

This release wave ships coordinated improvements across **all nine published `@angular-helpers/*` packages** — combining new Angular 22 signal primitives, ergonomic browser keyboard and responsive helpers, resilient Web Worker HTTP pipelines, per-map OpenLayers isolation, hardened storage encryption, incremental CRDT awareness, runner-agnostic testing utilities, and automated `ng update` migrations.

| Package                             | New Version | Headline Additions                                                                                          |
| ----------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------- |
| `@angular-helpers/core`             | `22.10.0`   | `linkedQueryParam`, `derivedAsync`, `rxDerivedAsync`, optimistic mutation hooks, SSR-by-default             |
| `@angular-helpers/browser-web-apis` | `22.12.0`   | `injectKeyStroke`, `injectMagicKeys`, `injectKeyModifier`, `injectBreakpoints` presets, domain entry points |
| `@angular-helpers/openlayers`       | `22.13.0`   | Per-map `OlMapService` with `mapReady` and view constraints, decoupled 60 Hz frame callbacks                |
| `@angular-helpers/security`         | `22.13.0`   | Domain secondary entry points, signal primitives, prototype-safe DOM traversal, `v22-13-0` migration        |
| `@angular-helpers/storage`          | `22.9.0`    | `EntityStore` lazy transport & storage option parity, HKDF per-message AES-GCM keys                         |
| `@angular-helpers/worker-http`      | `22.9.0`    | Fallback pipeline (`withWorkerFallback`), context bridge, incremental `partialTextDelta` streaming          |
| `@angular-helpers/testing`          | `22.5.0`    | Runner-agnostic spies (`createMockSpy`), isolated `testing/forms` & `testing/router`, `waitFor`             |
| `@angular-helpers/yjs`              | `22.5.0`    | Incremental Yjs awareness reconciliation, recursive `Y.Array` delta patching                                |
| `@angular-helpers/schematics`       | `1.0.2`     | Workspace scaffolding updates and automated `ng update` migrations `v22-12-0` and `v22-13-0`                |

---

## 1. `@angular-helpers/core@22.10.0`: URL State, Async Derivation, Optimistic Mutations, and SSR-by-Default

### Two-Way URL Query State with `linkedQueryParam`

`@angular-helpers/core/router` introduces `linkedQueryParam()` — a writable signal synced bidirectionally with URL query parameters, complete with microtask batching, built-in parsers (`paramToNumber`, `paramToBoolean`), and app-wide configuration via `provideLinkedQueryParamConfig()`.

```typescript
import { Component } from '@angular/core';
import { linkedQueryParam, paramToBoolean, paramToNumber } from '@angular-helpers/core/router';

@Component({
  selector: 'app-catalog-filters',
  template: `
    <p>Page: {{ page() }} | In stock only: {{ inStockOnly() }}</p>
    <button type="button" (click)="page.set(page() + 1)">Next page</button>
  `,
})
export class CatalogFiltersComponent {
  readonly page = linkedQueryParam('page', {
    parse: paramToNumber({ defaultValue: 1 }),
  });

  readonly inStockOnly = linkedQueryParam('inStock', {
    parse: paramToBoolean({ defaultValue: false }),
  });
}
```

### `derivedAsync`, `rxDerivedAsync`, Optimistic Mutations, and SSR-by-Default

- `derivedAsync()` in `@angular-helpers/core` and `rxDerivedAsync()` in `@angular-helpers/core/rxjs-interop` compute reactive async signals directly from signal inputs with automatic cancellation (`switch`, `concat`, `merge`, `exhaust` in `rxDerivedAsync`).
- `mutationSignal()` now supports optimistic update hooks (`onMutate`, `onSuccess`, `onError`, `onSettled`) with strongly typed rollback context snapshots.
- Core async primitives run **SSR-by-default** and expose an explicit `browserOnly: true` opt-out whenever an operation should skip server rendering.

```typescript
import { signal } from '@angular/core';
import { derivedAsync, mutationSignal } from '@angular-helpers/core';
import { rxDerivedAsync } from '@angular-helpers/core/rxjs-interop';
import { of } from 'rxjs';

const userId = signal('42');

export const profile = derivedAsync(
  async ({ signal: abortSignal }) => {
    const response = await fetch(`/api/users/${userId()}`, { signal: abortSignal });
    return (await response.json()) as { name: string };
  },
  { keepPreviousValue: true },
);

export const userLabel = rxDerivedAsync(() => of(`User #${userId()}`), {
  initialValue: 'Loading...',
  behavior: 'switch',
});

const items = signal<string[]>(['alpha']);

export const addItem = mutationSignal(
  async (label: string) => {
    return label.trim();
  },
  {
    browserOnly: true,
    onMutate: (label) => {
      const previous = items();
      items.set([...previous, label]);
      return previous;
    },
    onError: (_err, _label, previous) => {
      if (previous) items.set(previous);
    },
  },
);
```

---

## 2. `@angular-helpers/browser-web-apis@22.12.0`: Keyboard Signals, Breakpoint Presets, and Domain Entry Points

Keyboard and responsive layout ergonomics take center stage in `v22.12.0`:

- `injectKeyStroke()` listens for filtered key events with automatic `DestroyRef` cleanup and editable-target guards.
- `injectMagicKeys()` tracks pressed keys and chord combinations (such as `ctrl+k` or `meta+s`) as reactive signals.
- `injectKeyModifier()` exposes DOM modifier states (`Shift`, `Control`, `CapsLock`, `Meta`) as a signal.
- `injectBreakpoints()` adds built-in presets (`BREAKPOINTS_TAILWIND`, `BREAKPOINTS_BOOTSTRAP`, `BREAKPOINTS_MATERIAL`) and range helpers (`greaterOrEqual`, `smaller`, `between`).

```typescript
import { Component, computed } from '@angular/core';
import {
  BREAKPOINTS_TAILWIND,
  injectBreakpoints,
  injectKeyModifier,
  injectKeyStroke,
  injectMagicKeys,
} from '@angular-helpers/browser-web-apis/dom';

@Component({
  selector: 'app-command-shell',
  template: `
    <p>Layout: {{ isDesktop() ? 'Desktop' : 'Compact' }}</p>
    <p>CapsLock: {{ capsLock() ? 'ON' : 'OFF' }}</p>
  `,
})
export class CommandShellComponent {
  private readonly breakpoints = injectBreakpoints(BREAKPOINTS_TAILWIND);
  readonly isDesktop = this.breakpoints.greaterOrEqual('lg');
  readonly capsLock = injectKeyModifier('CapsLock');
  readonly keys = injectMagicKeys();
  readonly commandPaletteChord = computed(() => this.keys.current().has('k'));

  constructor() {
    injectKeyStroke('Escape', (event) => {
      event.preventDefault();
    });
  }
}
```

Domain secondary entry points (`/dom`, `/sensors`, `/observers`, `/media`, `/clipboard`, `/realtime`, `/hardware`, `/router`, `/common`) decouple router and feature bundles for tighter tree-shaking.

---

## 3. `@angular-helpers/worker-http@22.9.0`: Fallback Pipeline, Context Bridge, and Incremental Streaming

Production apps cannot assume Web Workers are always available in every constrained browser or SSR environment. `v22.9.0` adds:

- **Fallback pipeline**: `withWorkerFallback('main-thread')` transparently falls back to Angular's `FetchBackend` when workers are unavailable or fail initialization.
- **Context bridge**: `withWorkerContextSerializers(...)` and `WORKER_HTTP_CONTEXT` forward custom `HttpContext` metadata safely across the `postMessage` boundary.
- **Performance**: streaming responses emit incremental `partialTextDelta` chunks instead of re-sending full accumulated strings, and `OfflineQueueStore` supports an optional `count()` method for fast badge queries.

```typescript
import type { ApplicationConfig } from '@angular/core';
import { HttpContextToken } from '@angular/common/http';
import {
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerContextSerializers,
  withWorkerFallback,
  withWorkerRoutes,
} from '@angular-helpers/worker-http/backend';

const TRACE_ID = new HttpContextToken<string>(() => '');

export const appConfig: ApplicationConfig = {
  providers: [
    provideWorkerHttpClient(
      withWorkerConfigs([{ id: 'api', workerUrl: new URL('./api.worker', import.meta.url) }]),
      withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
      withWorkerFallback('main-thread'),
      withWorkerContextSerializers([
        {
          token: TRACE_ID,
          key: 'traceId',
          serialize: (value) => value,
        },
      ]),
    ),
  ],
};
```

---

## 4. `@angular-helpers/openlayers@22.13.0`: Per-Map `OlMapService` and `mapReady`

Multi-map dashboards previously shared singleton state unless carefully isolated. In `v22.13.0`, `OlMapService` is scoped per `<ol-map>` instance with a `mapReady` output event (`(mapReady)`), `onReady()` callback, and declarative view constraints, while 60 Hz animation frame callbacks are decoupled from the `currentTime` signal to avoid unnecessary change-detection churn.

```typescript
import { Component, inject } from '@angular/core';
import { OlMapComponent, OlMapService } from '@angular-helpers/openlayers/core';

@Component({
  selector: 'app-map-panel',
  imports: [OlMapComponent],
  providers: [OlMapService],
  template: `<ol-map [center]="[0, 0]" [zoom]="4" (mapReady)="onMapReady()" />`,
})
export class MapPanelComponent {
  readonly mapService = inject(OlMapService);

  onMapReady(): void {
    this.mapService.setZoom(6);
  }
}
```

---

## 5. `@angular-helpers/storage@22.9.0`: `EntityStore` Lazy Transport and HKDF Per-Message AES-GCM Keys

`@angular-helpers/storage@22.9.0` upgrades both ergonomics and cryptographic hygiene:

- **Lazy transport & option parity**: `EntityStore` lazily resolves its backing transport and mirrors `storageSignal()` options for consistent TTL, serialization, and encryption configuration.
- **HKDF per-message AES-GCM keys**: WebCrypto encryption derives a unique per-message AES-GCM key via HKDF from a cached PBKDF2 master key, eliminating repeated expensive key-derivation rounds while strengthening ciphertext isolation.

```typescript
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface Task {
  id: string;
  title: string;
  done: boolean;
}

export function createTaskStore() {
  return injectEntityStore<string, Task>({
    idKey: 'id',
    persistKey: 'tasks-v1',
  });
}
```

---

## 6. `@angular-helpers/security@22.13.0`: Domain Secondary Entry Points and Hardened Sanitization

`@angular-helpers/security@22.13.0` splits its surface into tree-shakable domain entry points (`/crypto`, `/auth`, `/sanitization`, `/regex`, `/session`, `/forms`, `/signal-forms`), hardens DOM traversal with prototype-safe accessors, eliminates double sanitization passes, and fixes signal helper lifecycle & DI cleanup.

```typescript
import type { ApplicationConfig } from '@angular/core';
import { provideSecurity } from '@angular-helpers/security';
import { withWebCrypto } from '@angular-helpers/security/crypto';
import { withRateLimiter, withSessionIdle } from '@angular-helpers/security/session';

export const appConfig: ApplicationConfig = {
  providers: [provideSecurity(withWebCrypto(), withRateLimiter(), withSessionIdle())],
};
```

---

## 7. `@angular-helpers/yjs@22.5.0`: Incremental Awareness and Recursive `Y.Array` Reconciliation

Collaborative apps with dozens of active cursors benefit from two targeted performance improvements in `v22.5.0`:

- **Incremental awareness reconciliation**: `@angular-helpers/yjs/awareness` updates its reactive `users` and `remoteUsers` signals incrementally from `added`, `updated`, and `removed` client deltas instead of rebuilding the full roster on every heartbeat.
- **Recursive `Y.Array` delta patching**: remote `Y.YEvent` deltas patch Angular signal arrays structurally rather than cloning whole collections.

```typescript
import { inject } from '@angular/core';
import { YjsDocService } from '@angular-helpers/yjs';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';
import { Awareness } from 'y-protocols/awareness';

interface PresenceState {
  name: string;
  color: string;
}

export function createPresence(roomId: string) {
  const docs = inject(YjsDocService);
  const awareness = new Awareness(docs.getDoc(roomId));
  return injectYjsAwareness<PresenceState>(awareness);
}
```

---

## 8. `@angular-helpers/testing@22.5.0`: Runner-Agnostic Spies and Isolated Subpaths

`@angular-helpers/testing@22.5.0` removes static test-runner coupling:

- `createMockSpy()` automatically delegates to a custom `spyFactory`, Vitest (`vi.fn`), Jest (`jest.fn`), Jasmine (`jasmine.createSpy`), or a built-in fallback spy.
- Forms and router helpers live in isolated `@angular-helpers/testing/forms` and `@angular-helpers/testing/router` subpaths.
- `render()` and `waitFor()` expand semantic DOM queries and async assertions for zoneless Angular 22 tests.

```typescript
import { createMockSpy, render, waitFor } from '@angular-helpers/testing';

it('tracks handler calls across Vitest, Jest, or Jasmine', async () => {
  const onSave = createMockSpy();
  const view = await render(MyComponent);
  await waitFor(() => {
    expect(view.getByRole('button')).toBeTruthy();
  });
  onSave('saved');
});
```

---

## 9. `@angular-helpers/schematics@1.0.2` and Automated `ng update` Migrations (`v22-12-0`, `v22-13-0`)

Upgrading to the new domain secondary entry points is automated via Angular CLI migrations:

- `ng update @angular-helpers/browser-web-apis` runs migration `v22-12-0`, relocating root imports to `/dom`, `/sensors`, `/observers`, `/media`, `/clipboard`, `/realtime`, `/hardware`, `/router`, and `/common`.
- `ng update @angular-helpers/security` runs migration `v22-13-0`, relocating root imports to `/crypto`, `/auth`, `/sanitization`, `/regex`, and `/session`.

```bash
# Relocate imports to domain secondary entry points automatically
ng update @angular-helpers/browser-web-apis
ng update @angular-helpers/security

# Scaffold zoneless Angular 22 helpers in any workspace
ng add @angular-helpers/schematics
```

Explore the full documentation for every package in the [Documentation Hub](/docs).
