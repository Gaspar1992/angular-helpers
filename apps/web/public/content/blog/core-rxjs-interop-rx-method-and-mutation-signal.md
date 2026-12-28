---
title: 'Bridging Signals and RxJS Cleanly with @angular-helpers/core/rxjs-interop'
publishedAt: '2026-12-24'
tags: ['core', 'angular', 'rxjs', 'signals', 'zoneless', 'ssr']
package: 'core'
spotlightImage: 'core-rxjs-interop'
excerpt: 'Use rxMethod() and rxMutationSignal() from @angular-helpers/core/rxjs-interop to combine Angular Signals with RxJS switchMap, debounceTime, and automatic cancellation.'
---

# Bridging Signals and RxJS Cleanly with `@angular-helpers/core/rxjs-interop`

Modern Angular 22 apps are signal-first for local and derived state, yet async event orchestration — debounced typeahead search, `switchMap` request cancellation, retry backoff, and `HttpClient` mutations — is still where RxJS shines.

`@angular-helpers/core/rxjs-interop` isolates RxJS interop into a dedicated secondary entry point (keeping `rxjs` optional for `@angular-helpers/core`) and provides two production primitives: `rxMethod()` and `rxMutationSignal()`.

---

## 1. Reactive Side-Effect Pipelines with `rxMethod()`

`rxMethod()` creates a callable runner backed by an RxJS operator pipeline. Call it with a plain value, an Angular `Signal<T>`, or an `Observable<T>` — and let `DestroyRef` handle cleanup automatically:

```typescript
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { debounceTime, distinctUntilChanged, pipe, switchMap, tap } from 'rxjs';
import { rxMethod } from '@angular-helpers/core/rxjs-interop';

@Injectable({ providedIn: 'root' })
export class CatalogSearchStore {
  private readonly http = inject(HttpClient);
  readonly query = signal('');
  readonly results = signal<string[]>([]);

  readonly loadResults = rxMethod<string>(
    pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((term) => this.http.get<string[]>(`/api/catalog?q=${encodeURIComponent(term)}`)),
      tap((items) => this.results.set(items)),
    ),
  );

  constructor() {
    // Re-runs automatically whenever query() changes; cleans up on DestroyRef
    this.loadResults(this.query);
  }
}
```

### Key Guardrails Built Into `rxMethod()`

- **SSR-safe**: Skips subscriptions and effect scheduling during server-side rendering.
- **Fine-grained cancellation**: Each invocation returns an `RxMethodRef` with `destroy()`, alongside a top-level `destroy()` method on the runner.
- **No manual `Subject` + `takeUntilDestroyed()` boilerplate**.

---

## 2. Imperative `HttpClient` Mutations with `rxMutationSignal()`

For write operations (saving a form, deleting a record, submitting checkout), `rxMutationSignal()` wraps any function returning an `Observable<TResult>` or `Promise<TResult>` with reactive signals (`status`, `isPending`, `value`, `error`) and automatic in-flight cancellation:

```typescript
import { Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { rxMutationSignal } from '@angular-helpers/core/rxjs-interop';

@Component({
  selector: 'app-profile-editor',
  template: `
    <button (click)="save.mutate({ name: 'Ada' })" [disabled]="save.isPending()">
      {{ save.isPending() ? 'Saving...' : 'Save profile' }}
    </button>
    @if (save.error()) {
      <p role="alert">Save failed. Please retry.</p>
    }
  `,
})
export class ProfileEditorComponent {
  private readonly http = inject(HttpClient);

  readonly save = rxMutationSignal((payload: { name: string }) =>
    this.http.post<{ ok: boolean }>('/api/profile', payload),
  );
}
```

Calling `mutate()` while a previous request is still in flight, calling `reset()`, or destroying the component unsubscribes from the active `Observable` and aborts the underlying `AbortSignal` automatically.

---

## Getting Started

Both primitives ship inside `@angular-helpers/core` under the `@angular-helpers/core/rxjs-interop` secondary entry point — zero extra package install required if you already use `@angular-helpers/core`.

Explore the API docs for [rxMethod](https://gaspar1992.github.io/angular-helpers/docs/core/rx-method) and [rxMutationSignal](https://gaspar1992.github.io/angular-helpers/docs/core/rx-mutation-signal), or try the [interactive Core demo](https://gaspar1992.github.io/angular-helpers/demo/core).
