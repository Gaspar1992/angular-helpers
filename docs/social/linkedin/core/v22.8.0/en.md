---
package: core
release: 22.8.0
lang: en
title: 'Tracking previous signal values in Angular 22 without effect()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-signal-primitives-previous-signal-and-worker-pool?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/core.png'
tags: ['Angular', 'Angular22', 'Signals', 'TypeScript', 'WebDev']
---

How do you track the previous value of an Angular signal without writing an `effect()`?

Using `effect()` to copy the old value into a second writable signal introduces asynchronous timing glitches and manual teardown. In `@angular-helpers/core@22.8.0`, `previousSignal()` solves this cleanly on top of Angular's `linkedSignal()` and `computed()` — staying 100% synchronous inside the signal graph, now paired with centralized browser DI tokens and `{ injector }` support.

Pair it with `debouncedSignal()` and `injectPlatform()` for zoneless, SSR-safe UI state:

```typescript
import { Component, computed, signal } from '@angular/core';
import { debouncedSignal, previousSignal, injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-price-ticker',
  template: `
    <p>Current: {{ debounced() }} (Prev: {{ prev() ?? '—' }})</p>
    <p>Delta: {{ delta() }}</p>
  `,
})
export class PriceTickerComponent {
  readonly raw = signal(100);
  readonly debounced = debouncedSignal(this.raw, 200);
  readonly prev = previousSignal(this.debounced);
  readonly platform = injectPlatform();

  readonly delta = computed(() => {
    const p = this.prev();
    return p === undefined ? 0 : this.debounced() - p;
  });
}
```

Architecture takeaway:

- Pure derived state means zero stale intermediate frames.
- No `effect()` write-back antipatterns.
- Automatic `DestroyRef` cleanup for timing primitives and `injectWorkerPool()`, plus explicit `{ injector }` support for non-injection-context usage.

Full walkthrough and code examples:
https://gaspar1992.github.io/angular-helpers/blog/core-signal-primitives-previous-signal-and-worker-pool?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=en

#Angular #Angular22 #Signals #TypeScript #WebDev
