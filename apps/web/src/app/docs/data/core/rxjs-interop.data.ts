import type { ServiceDoc } from '../../models/doc-meta.model';

export const CORE_RXJS_INTEROP_SERVICES: ServiceDoc[] = [
  {
    id: 'rx-method',
    name: 'rxMethod',
    symbolKind: 'function',
    description:
      'Creates a reactive side-effect runner backed by an RxJS operator pipeline that accepts plain values, Angular `Signal<Input>`, computation getter functions `() => Input`, or RxJS `Observable<Input>` triggers routed through one shared `Subject<Input>` with automatic `DestroyRef` cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/core/rxjs-interop',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'rxjs-interop',
    ssrSupport: 'ssr-safe',
    related: ['signal-method', 'rx-mutation-signal', 'rx-derived-async'],
    notes: [
      'Imported from @angular-helpers/core/rxjs-interop (optional rxjs peer dependency).',
      'Runs on both browser and server (SSR) platforms by default; pass { browserOnly: true } to skip subscriptions and effect scheduling on the server.',
      'Routes plain values, Signal<Input>, () => Input getters, and Observable<Input> inputs through one shared Subject<Input> so switchMap and exhaustMap coordinate across invocations.',
      'Returns an RxMethodRef with destroy() to stop that invocation without tearing down the shared pipeline, plus a top-level destroy() method.',
    ],
    methods: [
      {
        name: 'rxMethod',
        signature:
          'rxMethod<Input>(generator: (source$: Observable<Input>) => Observable<unknown>, options?: RxMethodOptions): RxMethod<Input>',
        description:
          'Creates a callable reactive method that routes plain values, Signals, () => Input getters, or Observables through one shared RxJS operator pipeline.',
        returns: 'RxMethod<Input>',
      },
      {
        name: 'destroy',
        signature: 'destroy(): void',
        description:
          'Unsubscribes all active subscriptions and destroys all active reactive effects.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { debounceTime, distinctUntilChanged, pipe, switchMap, tap } from 'rxjs';
import { rxMethod } from '@angular-helpers/core/rxjs-interop';

@Component({
  selector: 'app-rx-method-demo',
  template: \`
    <button (click)="search('angular')">Search "angular"</button>
    <p>Results: {{ results().length }}</p>
  \`,
})
export class RxMethodDemoComponent {
  private readonly http = inject(HttpClient);
  protected readonly results = signal<string[]>([]);

  readonly search = rxMethod<string>(
    pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((q) => this.http.get<string[]>(\`/api/search?q=\${encodeURIComponent(q)}\`)),
      tap((items) => this.results.set(items)),
    ),
  );
}`,
  },
  {
    id: 'rx-mutation-signal',
    name: 'rxMutationSignal',
    symbolKind: 'function',
    description:
      'Wraps an imperative async workflow returning an RxJS `Observable<TResult>` or `Promise<TResult>` with reactive signals (`status`, `isPending`, `value`, `error`) and automatic unsubscribe / `AbortSignal` cancellation.',
    scope: 'provided',
    importPath: '@angular-helpers/core/rxjs-interop',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'rxjs-interop',
    ssrSupport: 'ssr-safe',
    related: ['mutation-signal', 'rx-method', 'rx-derived-async'],
    notes: [
      'Imported from @angular-helpers/core/rxjs-interop (optional rxjs peer dependency).',
      'Calling mutate() while a request is in flight, calling reset(), or destroying the owning DestroyRef unsubscribes from the active Observable and aborts the active AbortSignal.',
      'Runs on both browser and server (SSR) platforms by default; pass { browserOnly: true } to skip mutation execution on the server.',
    ],
    methods: [
      {
        name: 'mutate',
        signature: 'mutate(input: TInput): Promise<TResult | undefined>',
        description:
          'Triggers the mutation Observable or Promise, cancelling any prior in-flight execution.',
        returns: 'Promise<TResult | undefined>',
      },
      {
        name: 'reset',
        signature: 'reset(): void',
        description:
          'Cancels any in-flight Observable/AbortSignal and resets status, value, and error to initial state.',
        returns: 'void',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { rxMutationSignal } from '@angular-helpers/core/rxjs-interop';

@Component({
  selector: 'app-save-profile',
  template: \`
    <button (click)="save.mutate({ name: 'Ada' })" [disabled]="save.isPending()">
      {{ save.isPending() ? 'Saving...' : 'Save' }}
    </button>
  \`,
})
export class SaveProfileComponent {
  private readonly http = inject(HttpClient);
  readonly save = rxMutationSignal((payload: { name: string }) =>
    this.http.post<{ ok: boolean }>('/api/profile', payload),
  );
}`,
  },
  {
    id: 'rx-derived-async',
    name: 'rxDerivedAsync',
    symbolKind: 'function',
    description:
      'Derives reactive signal state (`value`, `status`, `isLoading`, `error`) from an RxJS `Observable`, `Promise`, or synchronous value with configurable flattening (`switch`, `concat`, `merge`, or `exhaust`).',
    scope: 'provided',
    importPath: '@angular-helpers/core/rxjs-interop',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'rxjs-interop',
    ssrSupport: 'ssr-safe',
    related: ['derived-async', 'rx-method', 'rx-mutation-signal'],
    notes: [
      'Imported from @angular-helpers/core/rxjs-interop (optional rxjs peer dependency).',
      'Supports switch (default), concat, merge, and exhaust flattening strategies via the behavior option.',
      'Automatically manages subscriptions and unsubscribes on re-trigger or DestroyRef teardown.',
      'SSR safe: skips subscriptions and effect scheduling on the server and returns initialValue cleanly.',
    ],
    methods: [
      {
        name: 'rxDerivedAsync',
        signature:
          'rxDerivedAsync<T, TError = unknown>(computation: (ctx: { previousValue: T | undefined }) => Observable<T> | Promise<T> | T, options?: RxDerivedAsyncOptions<T, TError>): DerivedAsyncSignal<T | undefined, TError>',
        description:
          'Creates reactive value, status, isLoading, and error signals from an Observable, Promise, or synchronous value using the configured RxJS flattening strategy.',
        returns: 'DerivedAsyncSignal<T | undefined, TError>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { rxDerivedAsync } from '@angular-helpers/core/rxjs-interop';

@Component({
  selector: 'app-user-profile',
  template: \`
    @if (profile.isLoading()) {
      <p>Loading profile...</p>
    }
    <p>{{ profile.value()?.name }}</p>
  \`,
})
export class UserProfileComponent {
  private readonly http = inject(HttpClient);
  readonly userId = signal(1);

  readonly profile = rxDerivedAsync(
    () => this.http.get<{ name: string }>(\`/api/users/\${this.userId()}\`),
    { behavior: 'switch' },
  );
}`,
  },
];
