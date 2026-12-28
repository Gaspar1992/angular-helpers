---
package: core
release: 22.9.0-rxjs-interop
lang: en
title: 'Clean Signals + RxJS orchestration with rxMethod() and rxMutationSignal()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-rxjs-interop-rx-method-and-mutation-signal?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-rxjs-interop&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/core-rxjs-interop.png'
tags: ['Angular', 'Angular22', 'Signals', 'RxJS', 'TypeScript']
---

Signals simplify synchronous UI state, while RxJS remains unmatched for debounced search pipelines, `switchMap` cancellation, and `HttpClient` workflows.

`@angular-helpers/core/rxjs-interop` bridges both worlds in an isolated secondary entry point with `rxMethod()` and `rxMutationSignal()` — SSR-safe, zoneless-ready, and wired to `DestroyRef` automatically:

```typescript
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { debounceTime, distinctUntilChanged, pipe, switchMap, tap } from 'rxjs';
import { rxMethod, rxMutationSignal } from '@angular-helpers/core/rxjs-interop';

@Injectable({ providedIn: 'root' })
export class CatalogStore {
  private readonly http = inject(HttpClient);
  readonly items = signal<string[]>([]);

  readonly search = rxMethod<string>(
    pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((q) => this.http.get<string[]>(`/api/catalog?q=${encodeURIComponent(q)}`)),
      tap((results) => this.items.set(results)),
    ),
  );

  readonly saveItem = rxMutationSignal((name: string) =>
    this.http.post<{ ok: boolean }>('/api/catalog', { name }),
  );
}
```

Architecture highlights:

- `rxMethod()` accepts plain values, Angular `Signal<T>`, or `Observable<T>` triggers without manual `Subject` wiring.
- `rxMutationSignal()` exposes `status`, `isPending`, `value`, and `error` signals and cancels superseded in-flight requests automatically.
- Keeps `rxjs` completely optional for apps using `@angular-helpers/core` without RxJS.

Read the full walkthrough:
https://gaspar1992.github.io/angular-helpers/blog/core-rxjs-interop-rx-method-and-mutation-signal?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-rxjs-interop&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-rxjs-interop&utm_content=en

#Angular #Angular22 #Signals #RxJS #TypeScript
