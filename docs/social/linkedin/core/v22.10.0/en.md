---
package: core
release: 22.10.0
lang: en
title: 'Two-way URL query signals, derivedAsync, and optimistic mutations in @angular-helpers/core@22.10.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.10.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/core.png'
tags: ['Angular', 'Angular22', 'Signals', 'TypeScript', 'SSR']
---

Keeping URL query params, async derived state, and optimistic UI rollbacks in sync usually means gluing together `ActivatedRoute`, RxJS subjects, and manual `effect()` cleanups.

`@angular-helpers/core@22.10.0` brings four ergonomic Angular 22 signal primitives with **SSR-by-default** execution (plus an explicit `browserOnly: true` opt-out):

- `linkedQueryParam()` in `@angular-helpers/core/router` for batched two-way URL query state with `paramToNumber` and `paramToBoolean`.
- `derivedAsync()` and `rxDerivedAsync()` for reactive async derivation with automatic cancellation.
- Optimistic update hooks (`onMutate`, `onError`, `onSettled`) in `mutationSignal()` with typed rollback context.

```typescript
import { Component, signal } from '@angular/core';
import { derivedAsync, mutationSignal } from '@angular-helpers/core';
import { linkedQueryParam, paramToNumber } from '@angular-helpers/core/router';

@Component({
  selector: 'app-catalog-view',
  template: `
    <p>Page: {{ page() }}</p>
    <p>Status: {{ saveNote.status() }}</p>
  `,
})
export class CatalogViewComponent {
  readonly page = linkedQueryParam('page', {
    parse: paramToNumber({ defaultValue: 1 }),
  });

  readonly summary = derivedAsync(async ({ signal: abortSignal }) => {
    const res = await fetch(`/api/catalog?page=${this.page()}`, { signal: abortSignal });
    return (await res.json()) as { total: number };
  });

  readonly notes = signal<string[]>([]);
  readonly saveNote = mutationSignal(async (text: string) => text.trim(), {
    onMutate: (text) => {
      const prev = this.notes();
      this.notes.set([...prev, text]);
      return prev;
    },
    onError: (_err, _text, prev) => {
      if (prev) this.notes.set(prev);
    },
  });
}
```

Architecture takeaways:

- Microtask batching in `linkedQueryParam()` avoids redundant router navigations when updating multiple filters at once.
- SSR-by-default keeps server-rendered views consistent while letting browser-only work opt out cleanly.
- Zero `effect()` write-backs required for optimistic rollbacks.

Explore `@angular-helpers/core` documentation:
https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.10.0&utm_content=en

#Angular #Angular22 #Signals #TypeScript #SSR
