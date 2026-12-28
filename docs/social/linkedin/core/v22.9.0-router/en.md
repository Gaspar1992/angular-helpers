---
package: core
release: 22.9.0-router
lang: en
title: 'Signal-first Angular routing without ActivatedRoute boilerplate'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-router-signal-primitives?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-router&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/core-router.png'
tags: ['Angular', 'Angular22', 'Signals', 'Router', 'TypeScript']
---

Still injecting `ActivatedRoute` and piping `paramMap` through `toSignal()` in every routed component?

`@angular-helpers/core/router` moves route state into five dedicated, SSR-safe signal primitives — `injectParams()`, `injectQueryParams()`, `injectRouteData()`, `injectFragment()`, and `injectNavigationEnd()` — initialized synchronously from `ActivatedRoute.snapshot` with built-in transforms and automatic `DestroyRef` cleanup:

```typescript
import { Component, computed } from '@angular/core';
import { injectParams, injectQueryParams, injectFragment } from '@angular-helpers/core/router';

@Component({
  selector: 'app-product-catalog',
  template: `
    <h1>Category #{{ categoryId() }}</h1>
    <p>Page {{ page() }} · Section {{ section() }}</p>
    <p>{{ summary() }}</p>
  `,
})
export class ProductCatalogComponent {
  readonly categoryId = injectParams('categoryId', { transform: Number, defaultValue: 0 });
  readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
  readonly section = injectFragment({ defaultValue: 'overview' });

  readonly summary = computed(() => `Category ${this.categoryId()} — Page ${this.page()}`);
}
```

Why teams adopt `@angular-helpers/core/router`:

- Zero `undefined` flash on first paint or SSR thanks to synchronous snapshot initialization.
- Optional `@angular/router` peer dependency isolated in a secondary entry point for clean tree-shaking.
- Works seamlessly across Angular 20, 21, and 22 LTS.

Full guide & examples:
https://gaspar1992.github.io/angular-helpers/blog/core-router-signal-primitives?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-router&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-router&utm_content=en

#Angular #Angular22 #Signals #Router #TypeScript
