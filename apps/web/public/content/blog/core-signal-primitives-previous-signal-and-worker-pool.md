---
title: 'Signal Primitives, SSR Platform Guards, and Worker Pools in @angular-helpers/core'
publishedAt: '2026-12-21'
tags: ['core', 'angular', 'signals', 'previousSignal', 'debouncedSignal', 'web-workers', 'ssr']
package: 'core'
excerpt: 'A practical tour of @angular-helpers/core: track previous signal emissions with previousSignal() without effect(), debounce user input with debouncedSignal(), guard SSR code with injectPlatform(), and offload heavy computation using injectWorkerPool().'
---

# Signal Primitives, SSR Platform Guards, and Worker Pools in `@angular-helpers/core`

`@angular-helpers/core` is the shared foundation across the `@angular-helpers/*` suite, and it is also designed to stand on its own as a lightweight, tree-shakable toolkit for zoneless Angular 22+ applications.

Instead of wiring RxJS subjects or ad-hoc `effect()` hooks for everyday reactive patterns, `@angular-helpers/core` gives you focused primitives that stay inside Angular's signal graph and clean up automatically via `DestroyRef`.

---

## 1. Tracking Prior Values Without `effect()`: `previousSignal()`

Comparing the current and previous value of a signal is a common UI requirement — animating deltas, showing undo hints, or highlighting metric changes. Reaching for `effect()` to store the previous value introduces asynchronous timing glitches and manual cleanup.

In `v22.7.0`, `@angular-helpers/core` added `previousSignal(source)`, implemented directly on top of Angular's `linkedSignal()` and `computed()`:

```typescript
import { Component, computed, signal } from '@angular/core';
import { debouncedSignal, previousSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-price-ticker',
  template: `
    <p>Current: {{ debouncedPrice() }} (Previous: {{ previousPrice() ?? '—' }})</p>
    <p>Delta: {{ delta() }}</p>
  `,
})
export class PriceTickerComponent {
  readonly rawPrice = signal(100);
  readonly debouncedPrice = debouncedSignal(this.rawPrice, 200);
  readonly previousPrice = previousSignal(this.debouncedPrice);

  readonly delta = computed(() => {
    const prev = this.previousPrice();
    return prev === undefined ? 0 : this.debouncedPrice() - prev;
  });
}
```

### Why `linkedSignal()` Beats `effect()` Here

- **Synchronous consistency**: `previousPrice()` updates in the same reactive graph pass as `debouncedPrice()`, eliminating stale intermediate frames.
- **No write-in-effect antipattern**: There are no side effects mutating another writable signal.
- **Zero teardown boilerplate**: Because it is pure derived state, garbage collection handles cleanup automatically.

---

## 2. Timing Primitives: `debouncedSignal()`, `throttledSignal()`, and `timerSignal()`

When dealing with rapid user input or periodic UI updates, `@angular-helpers/core` provides three signal-native timing helpers:

- `debouncedSignal(source, delayMs)` — delays propagation until the source settles.
- `throttledSignal(source, intervalMs)` — emits at most once per time window.
- `timerSignal(intervalMs)` — creates a reactive interval counter that automatically stops when the host `DestroyRef` is destroyed.

All three are zoneless-safe and SSR-safe: they avoid scheduling runaway timers during server-side rendering.

---

## 3. SSR-Safe Platform Access with `injectPlatform()`

Accessing `window` or `document` directly breaks Angular SSR and prerendering. `injectPlatform()` wraps `PLATFORM_ID` and browser token lookups into a single, ergonomic object:

```typescript
import { Component } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-viewport-banner',
  template: `
    @if (platform.isBrowser) {
      <span>Running in browser</span>
    } @else {
      <span>Rendered on server</span>
    }
  `,
})
export class ViewportBannerComponent {
  readonly platform = injectPlatform();
}
```

---

## 4. Typed Off-Main-Thread Compute with `injectWorkerPool()`

For CPU-bound tasks (parsing CSVs, sorting large datasets, cryptographic hashing), `injectWorkerPool()` manages a bounded pool of Web Workers with automatic request queueing, timeouts, and clean teardown via `DestroyRef`:

```typescript
import { Injectable } from '@angular/core';
import { injectWorkerPool } from '@angular-helpers/core';

@Injectable({ providedIn: 'root' })
export class AnalyticsWorkerService {
  private readonly pool = injectWorkerPool(new URL('./stats.worker', import.meta.url), {
    defaultTimeout: 5000,
  });

  computeAverage(samples: number[]): Promise<number> {
    return this.pool.execute<number>('average', samples);
  }
}
```

---

## Getting Started

Install `@angular-helpers/core` via Angular CLI or your package manager:

```bash
ng add @angular-helpers/core
```

Explore the full API reference in the [Core documentation](https://gaspar1992.github.io/angular-helpers/docs/core) or try the [interactive Core demo](https://gaspar1992.github.io/angular-helpers/demo/core).
