import type { ServiceDoc } from '../models/doc-meta.model';

export const CORE_SERVICES: ServiceDoc[] = [
  {
    id: 'inject-platform',
    name: 'injectPlatform',
    symbolKind: 'function',
    description: `Composable that resolves the current platform environment using Angular's Dependency Injection. Returns a typed object with \`isBrowser\`, \`isServer\`, \`window\`, and \`document\` fields. Gracefully falls back when called outside an injection context (e.g. unit tests).`,
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'platform',
    ssrSupport: 'ssr-safe',
    related: ['assert-injector', 'create-injection-token', 'worker-pool'],
    notes: [
      'MUST be called within an injection context (constructor, factory, or inject-phase function).',
      'Falls back to typeof window/document checks when called outside DI (useful in unit tests).',
      'Returns null for window/document when running in SSR — always guard before accessing.',
      'Prefer this over raw PLATFORM_ID + isPlatformBrowser() to avoid import duplication across packages.',
    ],
    methods: [],
    example: `import { Component } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-platform-aware',
  template: '<p>Running on: {{ platform.isBrowser ? "Browser" : "Server" }}</p>'
})
export class PlatformAwareComponent {
  protected readonly platform = injectPlatform();

  constructor() {
    if (this.platform.isBrowser) {
      // Safe to access browser APIs here
      console.log('Viewport:', this.platform.window?.innerWidth);
    }
  }
}`,
  },
  {
    id: 'is-transferable',
    name: 'isTransferable',
    symbolKind: 'function',
    description: `Pure predicate that returns \`true\` if a value is a \`Transferable\` instance that can be moved zero-copy via \`postMessage\`. Guards every Transferable type with a \`typeof\` check so it is safe in Web Workers, Node.js, and SSR contexts where some globals may be absent.`,
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + Web Workers + Node.js',
    category: 'workers',
    ssrSupport: 'ssr-safe',
    related: ['worker-pool', 'storage/worker-transport', 'worker-http/serializer'],
    notes: [
      'Supported Transferable types: ArrayBuffer, MessagePort, ImageBitmap, OffscreenCanvas, ReadableStream, WritableStream, TransformStream.',
      `Typed-array views (Uint8Array, etc.) are NOT Transferable — pass \`.buffer\` explicitly if needed.`,
      'Used internally by @angular-helpers/storage and @angular-helpers/worker-http to build zero-copy postMessage calls.',
      'Each global is guarded with typeof so the predicate is safe in environments where some globals are missing.',
    ],
    methods: [],
    example: `import { Component, signal } from '@angular/core';
import { isTransferable } from '@angular-helpers/core';

function buildTransferList(payload: unknown): Transferable[] {
  if (!payload || typeof payload !== 'object') return [];
  return Object.values(payload as Record<string, unknown>).filter(isTransferable);
}

@Component({
  selector: 'app-is-transferable-demo',
  template: \`
    <button (click)="inspect()">Check Transferables</button>
    <p>Found {{ count() }} transferable object(s)</p>
  \`,
})
export class IsTransferableDemoComponent {
  protected readonly count = signal(0);

  inspect(): void {
    const transferables = buildTransferList({
      buffer: new ArrayBuffer(1024),
      label: 'hello',
      size: 42,
    });
    this.count.set(transferables.length);
  }
}`,
  },
  {
    id: 'worker-pool',
    name: 'WorkerPool / injectWorkerPool',
    symbolKind: 'class',
    description: `Manages a pool of Web Workers with round-robin job dispatch. \`injectWorkerPool\` is the DI-aware factory that automatically terminates all workers when the injection context is destroyed. Used internally by \`@angular-helpers/security\` to run ReDoS-safe regex operations off the main thread.`,
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers with Web Worker support',
    category: 'workers',
    ssrSupport: 'ssr-noop',
    related: [
      'is-transferable',
      'inject-platform',
      'browser-web-apis/web-worker',
      'security/regex-security',
    ],
    notes: [
      'No-ops on server (SSR): returns a pool that immediately rejects all jobs.',
      'Pool size defaults to navigator.hardwareConcurrency (capped at 4) or falls back to 1.',
      'Workers are terminated automatically via DestroyRef when the component/service is destroyed.',
      'Round-robin dispatch ensures work is spread evenly across all workers.',
    ],
    methods: [
      {
        name: 'execute',
        signature:
          'execute(type: string, data: any, timeoutMsOrOptions?: number | { timeoutMs?: number; transfer?: Transferable[] }): Promise<T>',
        description: 'Executes a task in the worker',
        returns: 'Promise<T>',
      },
      {
        name: 'terminate',
        signature: 'terminate(): void',
        description: 'Terminates all active workers in the pool and rejects any pending tasks.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { injectWorkerPool } from '@angular-helpers/core';

@Component({
  selector: 'app-worker-pool-demo',
  template: \`
    <button (click)="runTask()">Run in Worker Pool</button>
    <p>Result: {{ output() }}</p>
  \`,
})
export class WorkerPoolDemoComponent {
  private readonly pool = injectWorkerPool(new URL('./echo.worker', import.meta.url), {
    defaultTimeout: 5000,
  });
  protected readonly output = signal('Idle');

  async runTask(): Promise<void> {
    const res = await this.pool.execute<string>('echo', 'hello from main thread');
    this.output.set(String(res));
  }
}`,
    guides: [
      {
        title: 'Multi-Threaded Computations (Round-Robin WorkerPool)',
        description:
          'This guide details how to build a highly parallel computational service using injectWorkerPool. We create a pool of load-balanced background workers that handle heavy calculations asynchronously, avoiding UI thread freezing. It automatically handles worker lifecycle and terminations on context destruction.',
        code: `import { Injectable, inject } from '@angular/core';
import { injectWorkerPool } from '@angular-helpers/core';

export interface ComputePayload {
  matrixA: number[][];
  matrixB: number[][];
}

@Injectable({ providedIn: 'root' })
export class HighPerformanceComputeService {
  // 1. Instantiate the WorkerPool using direct DI integration.
  // Pool size is automatically adjusted up to navigator.hardwareConcurrency (capped at 4).
  // When this service (or owning context) is destroyed, all workers are automatically terminated via DestroyRef.
  private readonly pool = injectWorkerPool(
    () => new Worker(new URL('./compute.worker', import.meta.url), { type: 'module' }),
    { poolSize: 4 }
  );

  async multiplyMatrices(a: number[][], b: number[][]): Promise<number[][]> {
    const payload: ComputePayload = { matrixA: a, matrixB: b };

    try {
      // 2. Dispatch the computationally heavy task to the next available worker in a round-robin fashion.
      // This runs off-main-thread so that your Angular UI stays completely fluid at 60 FPS.
      const result = await this.pool.run<ComputePayload, number[][]>(payload);
      return result;
    } catch (error) {
      console.error('Off-thread computation failed:', error);
      throw error;
    }
  }

  terminatePool() {
    // 3. Optional manual termination of all active threads.
    this.pool.terminate();
  }
}`,
      },
    ],
  },
  {
    id: 'inject-error-boundary-reporter',
    name: 'injectErrorBoundaryReporter',
    symbolKind: 'function',
    description:
      'Injects an error reporter function that bubbles errors into the nearest Angular 22+ @boundary / ErrorBoundary block, or falls back gracefully to ErrorHandler.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All environments (Angular 22+)',
    category: 'platform',
    ssrSupport: 'ssr-safe',
    related: ['inject-platform', 'assert-injector'],
    notes: [
      'Injects the optional ERROR_BOUNDARY token if present, otherwise delegates to ErrorHandler.',
      'Enables declarative error bubbling from async tasks, background workers, and signal resources into template @boundary blocks.',
      'Zoneless and SSR safe.',
    ],
    methods: [],
    example: `import { Component } from '@angular/core';
import { injectErrorBoundaryReporter } from '@angular-helpers/core';

@Component({
  selector: 'app-data-loader',
  template: '<button (click)="loadData()">Fetch Sensitive Data</button>',
})
export class DataLoaderComponent {
  private readonly reportError = injectErrorBoundaryReporter();

  async loadData(): Promise<void> {
    try {
      await fetch('/api/data');
    } catch (err) {
      this.reportError(err); // Bubbles directly into the nearest @boundary
    }
  }
}`,
  },
  {
    id: 'assert-injector',
    name: 'assertInjector',
    symbolKind: 'function',
    description:
      'Asserts that an Angular injection context is available — either via an explicit `Injector` or the active injection context — and optionally executes a runner callback inside `runInInjectionContext`.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'platform',
    ssrSupport: 'ssr-safe',
    related: ['create-injection-token', 'inject-platform'],
    notes: [
      'Calls Angular assertInInjectionContext(fn) when no explicit injector is passed, preserving accurate error messages naming your helper.',
      'Accepts an optional runner callback and returns its result executed inside runInInjectionContext(assertedInjector, runner).',
      'Pairs with the exported InjectorOptions interface so custom inject* helpers can accept { injector?: Injector }.',
      'Fully zoneless and SSR safe.',
    ],
    methods: [
      {
        name: 'assertInjector',
        signature: 'assertInjector(fn: Function, injector?: Injector | null): Injector',
        description:
          'Resolves and returns the active or explicitly provided Injector, throwing a descriptive error if neither is available.',
        returns: 'Injector',
      },
      {
        name: 'assertInjector (with runner)',
        signature:
          'assertInjector<T>(fn: Function, injector: Injector | undefined | null, runner: () => T): T',
        description:
          'Resolves the Injector and executes runner inside runInInjectionContext, returning its result.',
        returns: 'T',
      },
    ],
    example: `import { Component, InjectionToken, Injector, inject } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

const FEATURE_BETA = new InjectionToken<boolean>('FEATURE_BETA', {
  factory: () => true,
});

export function injectFeatureFlag(
  token: InjectionToken<boolean>,
  options?: InjectorOptions,
): boolean {
  return assertInjector(injectFeatureFlag, options?.injector, () => {
    const injector = inject(Injector);
    return injector.get(token, false);
  });
}

@Component({
  selector: 'app-assert-injector-demo',
  template: \`<p>Beta enabled: {{ betaEnabled }}</p>\`,
})
export class AssertInjectorDemoComponent {
  protected readonly betaEnabled = injectFeatureFlag(FEATURE_BETA);
}`,
  },
  {
    id: 'create-injection-token',
    name: 'createInjectionToken',
    symbolKind: 'function',
    description:
      'Creates a strongly typed Angular `InjectionToken` together with matching `inject` and `provide` helper functions, returning a readonly `[injectFn, provideFn, token]` tuple.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'platform',
    ssrSupport: 'ssr-safe',
    related: ['assert-injector', 'inject-platform'],
    notes: [
      'Root-provided by default (isRoot: true) unless multi: true or isRoot: false is configured.',
      'The generated injectFn accepts standard Angular InjectOptions (optional, self, skipSelf, host) plus an explicit { injector } option.',
      'Supports factory dependencies via deps, wrapping an existing token, multi-providers, and extraProviders returned alongside the token provider.',
      'Zoneless and SSR safe.',
    ],
    methods: [
      {
        name: 'createInjectionToken',
        signature:
          'createInjectionToken<TFactory, TMulti = false>(factory: TFactory, options?: CreateInjectionTokenOptions<TFactory, Parameters<TFactory>, TMulti>): CreateInjectionTokenReturn<ReturnType<TFactory>, TMulti>',
        description:
          'Creates a typed [injectFn, provideFn, token] tuple from a factory function and optional configuration.',
        returns: 'readonly [InjectTokenFn, ProvideTokenFn, InjectionToken]',
      },
    ],
    example: `import { Component } from '@angular/core';
import { createInjectionToken } from '@angular-helpers/core';

export interface ApiConfig {
  baseUrl: string;
  timeoutMs: number;
}

export const [injectApiConfig, provideApiConfig, API_CONFIG] = createInjectionToken(
  (): ApiConfig => ({ baseUrl: '/api', timeoutMs: 5000 }),
  { description: 'API_CONFIG' },
);

@Component({
  selector: 'app-status',
  template: '<p>Endpoint: {{ config.baseUrl }}</p>',
  providers: [provideApiConfig({ baseUrl: 'https://api.example.com', timeoutMs: 3000 })],
})
export class StatusComponent {
  protected readonly config = injectApiConfig();
}`,
  },
  {
    id: 'debounced-signal',
    name: 'debouncedSignal',
    symbolKind: 'function',
    description:
      'Creates a readonly `Signal<T>` that delays propagating updates from a source signal until no new changes occur for `timeMs` milliseconds. Supports reactive delay signals, custom equality, and automatic `DestroyRef` cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['throttled-signal', 'previous-signal', 'derived-async'],
    notes: [
      'SSR safe: on the server, returns a computed() mirror of the source signal immediately without scheduling timers.',
      'Accepts either a static number or a reactive Signal<number> for timeMs.',
      'Automatically clears pending timers when the owning DestroyRef is destroyed.',
      'Accepts optional { equal, injector } options.',
    ],
    methods: [
      {
        name: 'debouncedSignal',
        signature:
          'debouncedSignal<T>(source: Signal<T>, timeMs: number | Signal<number>, options?: DebouncedSignalOptions<T>): Signal<T>',
        description:
          'Returns a readonly signal that emits the latest source value after timeMs of inactivity.',
        returns: 'Signal<T>',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { debouncedSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-search-input',
  template: \`
    <input [value]="query()" (input)="query.set($any($event.target).value)" placeholder="Search..." />
    <p>Debounced query: {{ debouncedQuery() }}</p>
  \`,
})
export class SearchInputComponent {
  readonly query = signal('');
  readonly debouncedQuery = debouncedSignal(this.query, 300);
}`,
  },
  {
    id: 'throttled-signal',
    name: 'throttledSignal',
    symbolKind: 'function',
    description:
      'Creates a readonly `Signal<T>` that rate-limits emissions from a source signal to at most once per `timeMs` cooldown window, with configurable `leading` and `trailing` edges.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['debounced-signal', 'timer-signal', 'pausable'],
    notes: [
      'Both leading and trailing default to true; configure { leading: false } or { trailing: false } as needed.',
      'SSR safe: on the server, returns a computed() mirror of the source signal without scheduling timers.',
      'Supports a reactive Signal<number> for timeMs and dynamically reschedules active cooldowns.',
      'Automatically cleans up timers via DestroyRef.',
    ],
    methods: [
      {
        name: 'throttledSignal',
        signature:
          'throttledSignal<T>(source: Signal<T>, timeMs: number | Signal<number>, options?: ThrottledSignalOptions<T>): Signal<T>',
        description:
          'Returns a readonly signal that limits source updates to at most once per timeMs window.',
        returns: 'Signal<T>',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { throttledSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-scroll-tracker',
  template: '<p>Throttled scroll Y: {{ throttledY() }}px</p>',
})
export class ScrollTrackerComponent {
  readonly scrollY = signal(0);
  readonly throttledY = throttledSignal(this.scrollY, 100, { leading: true, trailing: true });
}`,
  },
  {
    id: 'timer-signal',
    name: 'timerSignal',
    symbolKind: 'function',
    description:
      'Creates a readonly `Signal<number>` that emits `0` initially, increments to `1` after `delay` milliseconds, and optionally continues incrementing every `interval` milliseconds with automatic `DestroyRef` cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['throttled-signal', 'debounced-signal', 'pausable'],
    notes: [
      'SSR safe: returns a readonly signal stuck at 0 on the server without scheduling setTimeout or setInterval.',
      'Omit interval (or pass 0) for a one-shot delayed timer that emits 1 once after delay ms.',
      'Automatically clears both timeout and interval timers when the injection context is destroyed.',
      'Accepts optional { injector } when invoked outside an injection context.',
    ],
    methods: [
      {
        name: 'timerSignal',
        signature:
          'timerSignal(delay: number, interval?: number, options?: InjectorOptions): Signal<number>',
        description:
          'Creates a reactive timer signal starting at 0, firing after delay ms and repeating every interval ms if specified.',
        returns: 'Signal<number>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { timerSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-elapsed-ticks',
  template: '<p>Ticks (every second): {{ ticks() }}</p>',
})
export class ElapsedTicksComponent {
  readonly ticks = timerSignal(1000, 1000);
}`,
  },
  {
    id: 'previous-signal',
    name: 'previousSignal',
    symbolKind: 'function',
    description:
      'Tracks the previous emitted value of a source `Signal<T>` purely with `linkedSignal` and `computed` — no `effect()` or injection context required.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['history-signal', 'debounced-signal', 'select-signal'],
    notes: [
      'Returns undefined until the source signal changes, unless { initialValue } is provided.',
      'Supports custom { equal } comparators to ignore redundant consecutive updates.',
      'Pure reactive derivation using linkedSignal — does not require an injection context or effect().',
      'Zoneless and SSR safe.',
    ],
    methods: [
      {
        name: 'previousSignal',
        signature:
          'previousSignal<T>(source: Signal<T>, options?: PreviousSignalOptions<T>): Signal<T | undefined>',
        description:
          'Returns a readonly signal containing the previous distinct value of source (or initialValue when configured).',
        returns: 'Signal<T | undefined>',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { previousSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-counter-diff',
  template: \`
    <p>Current: {{ count() }} (Previous: {{ previousCount() }})</p>
    <button (click)="count.set(count() + 1)">Increment</button>
  \`,
})
export class CounterDiffComponent {
  readonly count = signal(1);
  readonly previousCount = previousSignal(this.count, { initialValue: 0 });
}`,
  },
  {
    id: 'signal-method',
    name: 'signalMethod',
    symbolKind: 'function',
    description:
      'Creates a typed side-effect runner that accepts a plain value, a reactive `Signal<Input>`, or a computation getter function `() => Input`. When invoked with a signal or getter, an Angular `effect()` automatically tracks updates and cleans up on `DestroyRef` teardown.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['rx-method', 'mutation-signal', 'signal-state'],
    notes: [
      'Runs on both browser and server (SSR) platforms by default; pass { browserOnly: true } to skip execution on the server for browser-only side effects.',
      'Accepts plain values, Signal<Input>, and multi-signal computation getter functions () => Input tracked inside effect().',
      'Each invocation returns a SignalMethodRef with a destroy() method to stop tracking that individual signal or getter.',
      'Calling runner.destroy() stops all active reactive effects created by the signalMethod.',
      'Executes processingFn inside untracked() so nested signal reads do not create unintended dependencies.',
    ],
    methods: [
      {
        name: 'signalMethod',
        signature:
          'signalMethod<Input>(processingFn: (input: Input) => void, options?: SignalMethodOptions): SignalMethod<Input>',
        description:
          'Creates a callable side-effect runner accepting plain values, Signal<Input>, or () => Input getters with automatic lifecycle cleanup.',
        returns: 'SignalMethod<Input>',
      },
      {
        name: 'destroy',
        signature: 'destroy(): void',
        description: 'Destroys all active reactive effects created by this signalMethod.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { signalMethod } from '@angular-helpers/core';

@Component({
  selector: 'app-analytics-tracker',
  template: '<button (click)="page.set(page() + 1)">Next Page</button>',
})
export class AnalyticsTrackerComponent {
  readonly page = signal(1);

  private readonly trackPage = signalMethod<number>((pageNumber) => {
    console.log('Tracked page view:', pageNumber);
  });

  constructor() {
    // Re-runs automatically whenever page() changes
    this.trackPage(this.page);
  }
}`,
  },
  {
    id: 'mutation-signal',
    name: 'mutationSignal',
    symbolKind: 'function',
    description:
      'Wraps an imperative async `Promise` workflow with reactive Angular signals (`status`, `isPending`, `value`, `error`) and automatic race-condition protection so stale requests never overwrite newer state.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['rx-mutation-signal', 'derived-async', 'signal-method'],
    notes: [
      'Superseded in-flight requests and requests settling after DestroyRef teardown or reset() are automatically aborted and ignored.',
      'Runs on both browser and server (SSR) platforms by default; pass { browserOnly: true } to skip execution on the server and resolve undefined.',
      'Supports initialValue, custom equal comparator, and lifecycle callbacks (onSuccess, onError, onSettled).',
      'Status transitions through idle -> pending -> success | error.',
    ],
    methods: [
      {
        name: 'mutate',
        signature: 'mutate(input: TInput): Promise<TResult | undefined>',
        description:
          'Triggers the async mutation and resolves with the result, or undefined if failed, superseded, or destroyed.',
        returns: 'Promise<TResult | undefined>',
      },
      {
        name: 'reset',
        signature: 'reset(): void',
        description:
          'Cancels tracking of any in-flight mutation and resets status, value, and error to their initial state.',
        returns: 'void',
      },
    ],
    example: `import { Component } from '@angular/core';
import { mutationSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-save-profile',
  template: \`
    <button [disabled]="saveMutation.isPending()" (click)="save()">
      {{ saveMutation.isPending() ? 'Saving...' : 'Save Profile' }}
    </button>
    @if (saveMutation.status() === 'success') {
      <p>Saved: {{ saveMutation.value()?.name }}</p>
    }
  \`,
})
export class SaveProfileComponent {
  readonly saveMutation = mutationSignal(
    async (name: string) => {
      const response = await fetch('/api/profile', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      return response.json() as Promise<{ name: string }>;
    },
    { onError: (err) => console.error('Save failed:', err) },
  );

  save(): void {
    void this.saveMutation.mutate('Ada Lovelace');
  }
}`,
  },
  {
    id: 'history-signal',
    name: 'historySignal',
    symbolKind: 'function',
    description:
      'Wraps a `WritableSignal<T>` with bounded local undo and redo history stacks without external CRDT dependencies. Tracks both handle mutations and external writes to the source signal.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['previous-signal', 'signal-state', 'yjs/inject-yjs-undo-manager'],
    notes: [
      'Default maxSize is 100 entries for both undo and redo stacks.',
      'Exposes readonly value, canUndo, canRedo, undoSize, and redoSize signals.',
      'Tracks direct set()/update() calls everywhere and also tracks external writes to source via effect() in browser environments.',
      'Supports custom { equal, maxSize, injector } options.',
    ],
    methods: [
      {
        name: 'set',
        signature: 'set(value: T): void',
        description:
          'Updates the underlying signal and pushes the previous value onto the undo stack.',
        returns: 'void',
      },
      {
        name: 'update',
        signature: 'update(updateFn: (value: T) => T): void',
        description: 'Updates the underlying signal via an updater function and records history.',
        returns: 'void',
      },
      {
        name: 'undo',
        signature: 'undo(): void',
        description:
          'Reverts to the most recent value in the undo stack and pushes current to redo.',
        returns: 'void',
      },
      {
        name: 'redo',
        signature: 'redo(): void',
        description: 'Re-applies the most recently undone value from the redo stack.',
        returns: 'void',
      },
      {
        name: 'clear',
        signature: 'clear(): void',
        description: 'Clears both undo and redo stacks without altering the current signal value.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { historySignal } from '@angular-helpers/core';

@Component({
  selector: 'app-draft-editor',
  template: \`
    <input [value]="history.value()" (input)="history.set($any($event.target).value)" />
    <button [disabled]="!history.canUndo()" (click)="history.undo()">Undo</button>
    <button [disabled]="!history.canRedo()" (click)="history.redo()">Redo</button>
  \`,
})
export class DraftEditorComponent {
  private readonly draft = signal('Initial draft');
  readonly history = historySignal(this.draft, { maxSize: 50 });
}`,
  },
  {
    id: 'select-signal',
    name: 'selectSignal',
    symbolKind: 'function',
    description:
      'Derives a memoized readonly slice from a single `Signal<T>` or a tuple of signals with an optional custom `ValueEqualityFn<R>` comparator.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['signal-state', 'previous-signal', 'derived-async'],
    notes: [
      'Pure computed() wrapper — requires no injection context and is fully zoneless and SSR safe.',
      'Accepts either a single Signal<T> or a non-empty tuple of signals with strongly typed projector arguments.',
      'Pass { equal } to prevent downstream notifications when projected objects or arrays remain structurally equal.',
    ],
    methods: [
      {
        name: 'selectSignal',
        signature:
          'selectSignal<T, R>(source: Signal<T>, projector: (value: T) => R, options?: SelectSignalOptions<R>): Signal<R>',
        description: 'Derives a memoized readonly slice from a single source signal.',
        returns: 'Signal<R>',
      },
      {
        name: 'selectSignal (multi-source)',
        signature:
          'selectSignal<Sources, R>(sources: Sources, projector: (...values: SignalValues<Sources>) => R, options?: SelectSignalOptions<R>): Signal<R>',
        description:
          'Combines and projects multiple signals into a single memoized readonly slice.',
        returns: 'Signal<R>',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { selectSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-user-summary',
  template: '<p>{{ summary() }}</p>',
})
export class UserSummaryComponent {
  readonly user = signal({ firstName: 'Ada', lastName: 'Lovelace', role: 'Admin' });
  readonly activeCount = signal(3);

  readonly fullName = selectSignal(this.user, (u) => \`\${u.firstName} \${u.lastName}\`);
  readonly summary = selectSignal(
    [this.fullName, this.activeCount],
    (name, count) => \`\${name} (\${count} active tasks)\`,
  );
}`,
  },
  {
    id: 'signal-state',
    name: 'signalState',
    symbolKind: 'function',
    description:
      'Creates a lightweight, deeply reactive readonly state container (`SignalState<T>`) exposing nested `DeepSignal` properties for plain object trees. Updates are applied immutably and atomically via `patchState`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    ssrSupport: 'ssr-safe',
    related: ['patch-state', 'with-storage-sync', 'select-signal'],
    notes: [
      'Imported from the tree-shakable @angular-helpers/core/state secondary entry point.',
      'Every nested plain-object property is lazily exposed as a fine-grained readonly Signal (e.g. state.pagination.page()).',
      'Keeps state readonly to direct callers; mutate only through patchState(state, ...) or synchronize with withStorageSync(state, ...).',
      'Pairs with getState(state) for untracked snapshots, watchState(state, listener, options?) for reactive effect-based watching, and withDevtools(state, options) for Redux DevTools inspection.',
      'Requires no injection context and is fully zoneless and SSR safe.',
    ],
    methods: [
      {
        name: 'signalState',
        signature: 'signalState<T extends object>(initialState: T): SignalState<T>',
        description:
          'Creates a deeply reactive readonly SignalState container from an initial plain state object.',
        returns: 'SignalState<T>',
      },
      {
        name: 'getState',
        signature: 'getState<T extends object>(state: WritableStateSource<T>): T',
        description:
          'Returns an untracked snapshot of the current state without registering a reactive dependency.',
        returns: 'T',
      },
      {
        name: 'watchState',
        signature:
          'watchState<T extends object>(state: WritableStateSource<T>, callback: (state: T) => void, options?: WatchStateOptions): WatchStateRef',
        description:
          'Observes state updates via an Angular effect() with automatic DestroyRef cleanup and a manual destroy() handle.',
        returns: 'WatchStateRef',
      },
      {
        name: 'withDevtools',
        signature:
          'withDevtools<T extends object>(state: WritableStateSource<T>, options: DevtoolsOptions<T>): DevtoolsRef',
        description:
          'Connects a WritableStateSource to the browser Redux DevTools extension with time-travel support and SSR no-op safety.',
        returns: 'DevtoolsRef',
      },
    ],
    example: `import { Component } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

interface FilterState {
  query: string;
  pagination: { page: number; pageSize: number };
}

@Component({
  selector: 'app-signal-state-demo',
  template: \`
    <p>Query: {{ state.query() || '(empty)' }} (page {{ state.pagination.page() }})</p>
    <button (click)="setQuery('angular')">Filter "angular"</button>
  \`,
})
export class SignalStateDemoComponent {
  protected readonly state = signalState<FilterState>({
    query: '',
    pagination: { page: 1, pageSize: 25 },
  });

  setQuery(query: string): void {
    patchState(this.state, { query }, (s) => ({
      pagination: { ...s.pagination, page: 1 },
    }));
  }
}`,
  },
  {
    id: 'patch-state',
    name: 'patchState',
    symbolKind: 'function',
    description:
      'Applies one or more partial state objects or pure updater functions to a `SignalState` immutably and atomically in a single signal update.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    ssrSupport: 'ssr-safe',
    related: ['signal-state', 'with-storage-sync'],
    notes: [
      'Imported from @angular-helpers/core/state.',
      'Accepts any sequence of Partial<T> objects and (state: T) => Partial<T> updater functions.',
      'Skips emitting a new state reference if no updaters are provided or all patched values are Object.is-equal to the current state.',
      'Multiple updaters are folded sequentially within a single atomic signal update.',
      'Pairs with normalized entity helpers (available in @angular-helpers/core@next: initialEntityState, entityConfig, addEntity, addEntities, setEntity, setAllEntities, updateEntity, updateEntities, upsertEntity, upsertEntities, removeEntity, removeEntities, removeAllEntities) and derived selectors (selectEntities, selectEntityCount, selectEntityById).',
      'Pairs with async call-state helpers (available in @angular-helpers/core@next: callStateConfig, initialCallState, setPending, setFulfilled, setError, resetCallState) and derived selectors (selectIsPending, selectIsFulfilled, selectCallStateError, selectHasError).',
    ],
    methods: [
      {
        name: 'patchState',
        signature:
          'patchState<T extends object>(state: WritableStateSource<T>, ...updaters: ReadonlyArray<StateUpdater<T>>): void',
        description:
          'Applies one or more partial objects or updater functions to a SignalState in a single atomic update.',
        returns: 'void',
      },
      {
        name: 'initialEntityState',
        signature:
          'initialEntityState<Entity, Collection extends string>(config?: EntityConfig<Entity, Collection>): EntityState<Entity> | NamedEntityState<Entity, Collection>',
        description:
          'Creates an empty normalized entity state ({ entityMap: {}, ids: [] }) or its named-collection equivalent.',
        returns: 'EntityState<Entity> | NamedEntityState<Entity, Collection>',
      },
      {
        name: 'entityConfig',
        signature:
          'entityConfig<Entity, Collection extends string>(config: EntityConfig<Entity, Collection>): EntityConfig<Entity, Collection>',
        description:
          'Defines a reusable entity configuration with optional custom selectId, named collection prefix, and/or sortComparer.',
        returns: 'EntityConfig<Entity, Collection>',
      },
      {
        name: 'addEntity / addEntities',
        signature:
          'addEntity(entity, config?) | addEntities(entities, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Adds one or more entities to the collection, skipping any IDs that already exist.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'setEntity / setAllEntities',
        signature:
          'setEntity(entity, config?) | setAllEntities(entities, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Inserts or replaces a single entity, or replaces the entire entity collection atomically.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'updateEntity / updateEntities',
        signature:
          'updateEntity(update, config?) | updateEntities(update, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Partially updates one or more existing entities by ID, ID list, predicate, or update array.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'upsertEntity / upsertEntities',
        signature:
          'upsertEntity(entity, config?) | upsertEntities(entities, config?): PartialStateUpdater<EntityState<Entity>>',
        description:
          'Inserts missing entities or shallow-merges changes into existing entities with no-op reference stability.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'removeEntity / removeEntities / removeAllEntities',
        signature:
          'removeEntity(id, config?) | removeEntities(idsOrPredicate, config?) | removeAllEntities(config?): PartialStateUpdater<EntityState<Entity>>',
        description: 'Removes one, multiple, or all entities from the collection immutably.',
        returns: 'PartialStateUpdater<EntityState<Entity>>',
      },
      {
        name: 'selectEntities / selectEntityCount / selectEntityById',
        signature:
          'selectEntities(state, config?) | selectEntityCount(state, config?) | selectEntityById(state, id, config?)',
        description:
          'Derived computed() signal helpers reading the ordered entity array, total count, and single-item lookup.',
        returns: 'Signal<Entity[]> | Signal<number> | Signal<Entity | undefined>',
      },
      {
        name: 'callStateConfig',
        signature:
          'callStateConfig<Collection extends string>(config: CallStateConfig<Collection>): CallStateConfig<Collection>',
        description:
          'Defines a reusable named call-state configuration targeting ${Collection}CallState so multiple async lifecycles can coexist in one SignalState.',
        returns: 'CallStateConfig<Collection>',
      },
      {
        name: 'initialCallState',
        signature:
          'initialCallState<E = string, Collection extends string = string>(config?: CallStateConfig<Collection>): CallStateSlice<E> | NamedCallStateSlice<Collection, E>',
        description:
          "Creates an initial call-state slice ({ callState: 'idle' }) or named equivalent ({ [collection]CallState: 'idle' }) for tracking async operation status.",
        returns: 'CallStateSlice<E> | NamedCallStateSlice<Collection, E>',
      },
      {
        name: 'setPending / setFulfilled / setError / resetCallState',
        signature:
          'setPending(config?) | setFulfilled(config?) | setError<E>(error: E, config?) | resetCallState(config?)',
        description:
          'Pure PartialStateUpdater helpers transitioning default or named callState between idle, pending, fulfilled, and error.',
        returns: 'PartialStateUpdater<CallStateSlice<E> | NamedCallStateSlice<Collection, E>>',
      },
      {
        name: 'selectIsPending / selectIsFulfilled / selectCallStateError / selectHasError',
        signature:
          'selectIsPending(state, config?) | selectIsFulfilled(state, config?) | selectCallStateError(state, config?) | selectHasError(state, config?)',
        description:
          'Fine-grained computed() selectors reading pending, fulfilled, error payload, and error presence from default or named callState.',
        returns: 'Signal<boolean> | Signal<E | null>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

@Component({
  selector: 'app-patch-state-demo',
  template: \`
    <p>{{ counterState.label() }}: {{ counterState.count() }}</p>
    <button (click)="increment()">Increment</button>
  \`,
})
export class PatchStateDemoComponent {
  protected readonly counterState = signalState({ count: 0, label: 'Clicks' });

  increment(): void {
    patchState(
      this.counterState,
      { label: 'Total Clicks' },
      (state) => ({ count: state.count + 1 }),
    );
  }
}`,
  },
  {
    id: 'with-storage-sync',
    name: 'withStorageSync',
    symbolKind: 'function',
    description:
      'Hydrates a `SignalState` from a synchronous storage adapter on initialization and automatically persists subsequent state updates via an Angular `effect()`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    ssrSupport: 'ssr-safe',
    related: ['signal-state', 'patch-state', 'storage/inject-storage-signal'],
    notes: [
      'Imported from @angular-helpers/core/state (withAsyncStorageSync and deepMergeState require @angular-helpers/core@next).',
      'Defaults to globalThis.localStorage in browser environments; accepts any synchronous StateStorageAdapter ({ getItem, setItem, removeItem? }) or lazy factory.',
      'For AsyncStateStorageAdapter, StateStorageTransport, or lazy async storage factories, use withAsyncStorageSync instead (the async overload on withStorageSync is deprecated).',
      'SSR safe: when running on the server, storage is never touched and a no-op StorageSyncRef is returned with isHydrated() permanently false.',
      'Supports versioned schema migrations (version, migrate — sync or async in withAsyncStorageSync), treating legacy unversioned payloads as version 0 and reporting migration issues via onError(error, "migrate").',
      'Supports custom merge(persistedState, currentState) or the exported deepMergeState helper to preserve nested default properties during hydration.',
      'Supports select (persist a subset of state), custom serialize/deserialize, skipHydration, onRehydrateStorage lifecycle hooks, onError, and explicit injector options.',
    ],
    methods: [
      {
        name: 'isHydrated',
        signature: 'isHydrated: Signal<boolean>',
        description:
          'Readonly signal indicating whether hydration has settled. Starts as false, flips to true after sync or async hydration completes, and remains false under SSR or when skipHydration is true until hydrate() runs.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'hydrate',
        signature: 'hydrate(): boolean | Promise<boolean>',
        description:
          'Re-hydrates the SignalState from storage, running version migrations and custom merge when configured. Returns true (or resolves to true) if a valid plain-object payload was loaded.',
        returns: 'boolean | Promise<boolean>',
      },
      {
        name: 'persist',
        signature: 'persist(): boolean | Promise<boolean>',
        description:
          'Persists the current state to storage immediately. Returns true (or resolves to true) if the write succeeded.',
        returns: 'boolean | Promise<boolean>',
      },
      {
        name: 'clear',
        signature: 'clear(): void | Promise<void>',
        description:
          'Removes the persisted key from storage if the configured adapter implements removeItem (or delete on StateStorageTransport).',
        returns: 'void | Promise<void>',
      },
      {
        name: 'destroy',
        signature: 'destroy(): void',
        description:
          'Stops the automatic persistence effect and cancels pending hydration updates.',
        returns: 'void',
      },
      {
        name: 'deepMergeState',
        signature: 'deepMergeState<T extends object>(persistedState: unknown, currentState: T): T',
        description:
          'Tree-shakable deep merge helper that recursively combines nested plain-object fields from persistedState with currentState defaults.',
        returns: 'T',
      },
      {
        name: 'withStorageSync (async overload)',
        signature:
          'withStorageSync<T extends object>(state: WritableStateSource<T>, options: AsyncStorageSyncOptions<T>): AsyncStorageSyncRef',
        description:
          'Legacy overload accepting AsyncStateStorageAdapter, StateStorageTransport, or lazy async storage factories.',
        returns: 'AsyncStorageSyncRef',
        deprecated: {
          message:
            'Calling `withStorageSync` with asynchronous adapters cannot reliably detect lazy async factories or plain Promise adapters during SSR. Use `withAsyncStorageSync` instead.',
          replacement: 'withAsyncStorageSync',
        },
      },
    ],
    example: `import { Component } from '@angular/core';
import {
  deepMergeState,
  patchState,
  signalState,
  withStorageSync,
} from '@angular-helpers/core/state';

@Component({
  selector: 'app-storage-sync-demo',
  template: \`
    <p>Theme: {{ state.theme() }} · Page size: {{ state.layout.pageSize() }}</p>
    <button (click)="toggleTheme()">Toggle Theme</button>
  \`,
})
export class StorageSyncDemoComponent {
  protected readonly state = signalState({
    theme: 'light' as 'light' | 'dark',
    layout: { sidebarOpen: true, pageSize: 25 },
  });

  protected readonly sync = withStorageSync(this.state, {
    key: 'app:preferences',
    version: 2,
    migrate: (persisted, fromVersion) => {
      const legacy = persisted as { darkMode?: boolean };
      return fromVersion === 0
        ? { theme: legacy.darkMode ? ('dark' as const) : ('light' as const) }
        : (persisted as Partial<ReturnType<typeof this.state>>);
    },
    merge: deepMergeState,
    onRehydrateStorage: () => (_state, err) => {
      if (err) console.warn('Rehydration failed:', err);
    },
    onError: (err, op) => console.warn(\`Storage sync \${op} failed:\`, err),
  });

  readonly isHydrated = this.sync.isHydrated;

  toggleTheme(): void {
    patchState(this.state, (s) => ({
      theme: s.theme === 'light' ? ('dark' as const) : ('light' as const),
    }));
  }
}`,
  },
  {
    id: 'with-async-storage-sync',
    name: 'withAsyncStorageSync',
    symbolKind: 'function',
    description:
      'Hydrates a `SignalState` from an `AsyncStateStorageAdapter`, `StateStorageTransport`, or lazy async storage factory on initialization and automatically persists subsequent state updates via an Angular `effect()`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/state',
    releaseChannel: 'next',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'state',
    notes: [
      'Requires @angular-helpers/core@next (22.11.0-next.1); not included in @angular-helpers/core@22.10.0 (latest).',
      'Imported from @angular-helpers/core/state.',
      'Accepts AsyncStorageSyncOptions<T> with a required storage property supporting AsyncStateStorageAdapter ({ getItem, setItem, removeItem? } returning Promises), StateStorageTransport ({ read, write, delete? }), or a lazy factory returning either.',
      'Always returns an AsyncStorageSyncRef whose hydrate(), persist(), and clear() methods return Promises — including under SSR and when adapters return null or throw synchronously in the browser.',
      'SSR no-op behavior: when running on the server, lazy storage factories are never invoked, storage is never touched, and a no-op AsyncStorageSyncRef (hydrate/persist resolve to false, clear resolves to void, destroy is a no-op) is returned.',
      'Supports select (persist a subset of state), custom serialize/deserialize, onError(error, operation), and explicit injector options.',
    ],
    methods: [
      {
        name: 'withAsyncStorageSync',
        signature:
          'withAsyncStorageSync<T extends object>(state: WritableStateSource<T>, options: AsyncStorageSyncOptions<T>): AsyncStorageSyncRef',
        description:
          'Connects a SignalState to an asynchronous storage adapter, StateStorageTransport, or lazy async factory with deterministic Promise semantics.',
        returns: 'AsyncStorageSyncRef',
      },
      {
        name: 'hydrate',
        signature: 'hydrate(): Promise<boolean>',
        description:
          'Re-hydrates the SignalState from async storage. Resolves to true if a valid plain-object payload was loaded, or false under SSR / error / stale hydration.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'persist',
        signature: 'persist(): Promise<boolean>',
        description:
          'Persists the current state to async storage immediately. Resolves to true if the write succeeded, or false under SSR / error.',
        returns: 'Promise<boolean>',
      },
      {
        name: 'clear',
        signature: 'clear(): Promise<void>',
        description:
          'Removes the persisted key from async storage via removeItem() or delete() when implemented by the adapter/transport.',
        returns: 'Promise<void>',
      },
      {
        name: 'destroy',
        signature: 'destroy(): void',
        description:
          'Stops the automatic persistence effect and cancels any pending async hydration updates.',
        returns: 'void',
      },
    ],
    example: `import { Injectable } from '@angular/core';
import {
  signalState,
  patchState,
  withAsyncStorageSync,
  type AsyncStateStorageAdapter,
} from '@angular-helpers/core/state';

@Injectable({ providedIn: 'root' })
export class PreferencesStore {
  private readonly asyncStorage: AsyncStateStorageAdapter = {
    async getItem(key) {
      return localStorage.getItem(key);
    },
    async setItem(key, value) {
      localStorage.setItem(key, value);
    },
    async removeItem(key) {
      localStorage.removeItem(key);
    },
  };

  readonly state = signalState({ theme: 'light' as 'light' | 'dark', pageSize: 25 });

  readonly sync = withAsyncStorageSync(this.state, {
    key: 'app:preferences',
    storage: () => this.asyncStorage,
    select: (s) => ({ theme: s.theme, pageSize: s.pageSize }),
    onError: (err, op) => console.warn(\`Async storage sync \${op} failed:\`, err),
  });

  async reset(): Promise<void> {
    await this.sync.clear();
    patchState(this.state, { theme: 'light', pageSize: 25 });
  }
}`,
  },
  {
    id: 'control-value-signal',
    name: 'controlValueSignal',
    symbolKind: 'function',
    description:
      'Bridges an Angular Reactive Forms `AbstractControl` value (or raw value including disabled controls) to a strongly typed readonly `Signal<T>`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: [
      'linked-control-value',
      'control-status-signal',
      'control-state-signal',
      'control-events-signal',
    ],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes synchronously from control.value (or control.getRawValue() when raw: true).',
      'Supports custom ValueEqualityFn<T> via equal and explicit injection via { injector }.',
      'Automatically unsubscribes from AbstractControl.events on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'controlValueSignal',
        signature:
          'controlValueSignal<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: ControlValueSignalOptions<TValue | TRawValue>): Signal<TValue | TRawValue>',
        description:
          'Returns a readonly Signal synchronized with control.value or control.getRawValue().',
        returns: 'Signal<TValue | TRawValue>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl } from '@angular/forms';
import { controlValueSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-search-input',
  template: \`<p>Query: {{ query() }}</p>\`,
})
export class SearchInputComponent {
  readonly queryControl = new FormControl('', { nonNullable: true });
  readonly query = controlValueSignal(this.queryControl);
}`,
  },
  {
    id: 'linked-control-value',
    name: 'linkedControlValue',
    symbolKind: 'function',
    description:
      'Creates a bidirectional `WritableSignal<T>` synchronized with an Angular Reactive Forms `AbstractControl` value (or raw value including disabled controls).',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: [
      'control-value-signal',
      'control-status-signal',
      'control-state-signal',
      'control-events-signal',
    ],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes synchronously from control.value (or control.getRawValue() when raw: true).',
      'Calling .set() or .update() writes back synchronously via setValue (default) or patchValue (writeMode: "patch") with re-entrancy and equality guards.',
      'Supports emitEvent, onlySelf, custom ValueEqualityFn<T> via equal, explicit { injector }, and automatic DestroyRef cleanup.',
    ],
    methods: [
      {
        name: 'linkedControlValue',
        signature:
          'linkedControlValue<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: LinkedControlValueOptions<TValue | TRawValue>): WritableSignal<TValue | TRawValue>',
        description:
          'Returns a WritableSignal bidirectionally synchronized with control.value or control.getRawValue().',
        returns: 'WritableSignal<TValue | TRawValue>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl } from '@angular/forms';
import { linkedControlValue } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-linked-search',
  template: \`
    <p>Query: {{ query() }}</p>
    <button type="button" (click)="query.set('angular')">Set Angular</button>
  \`,
})
export class LinkedSearchComponent {
  readonly queryControl = new FormControl('', { nonNullable: true });
  readonly query = linkedControlValue(this.queryControl);
}`,
  },
  {
    id: 'control-status-signal',
    name: 'controlStatusSignal',
    symbolKind: 'function',
    description:
      'Bridges `AbstractControl.status` to a readonly `Signal<FormControlStatus>` initialized synchronously and updated on validation or disabled status changes.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['control-value-signal', 'control-state-signal', 'control-events-signal'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes synchronously from control.status and tracks VALID, INVALID, PENDING, and DISABLED transitions.',
      'Automatically unsubscribes on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'controlStatusSignal',
        signature:
          'controlStatusSignal(control: AbstractControl, options?: ControlStatusSignalOptions): Signal<FormControlStatus>',
        description: 'Returns a readonly Signal tracking the current FormControlStatus.',
        returns: 'Signal<FormControlStatus>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, Validators } from '@angular/forms';
import { controlStatusSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-email-status',
  template: \`<span>Status: {{ status() }}</span>\`,
})
export class EmailStatusComponent {
  readonly email = new FormControl('', [Validators.required, Validators.email]);
  readonly status = controlStatusSignal(this.email);
}`,
  },
  {
    id: 'control-state-signal',
    name: 'controlStateSignal',
    symbolKind: 'function',
    description:
      'Exposes a complete readonly signal bundle (value, rawValue, status, validity/interaction flags, errors, resetCount, submittedCount) backed by a single `AbstractControl.events` subscription.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['control-value-signal', 'control-status-signal', 'control-events-signal'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Uses a single AbstractControl.events subscription with computed() derived flags.',
      'Tracks resetCount and submittedCount in addition to value, rawValue, status, dirty/pristine, touched/untouched, and errors.',
    ],
    methods: [
      {
        name: 'controlStateSignal',
        signature:
          'controlStateSignal<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: ControlStateSignalOptions<TValue, TRawValue>): ControlStateSignal<TValue, TRawValue>',
        description:
          'Returns a readonly signal bundle for all reactive state properties of an AbstractControl.',
        returns: 'ControlStateSignal<TValue, TRawValue>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { controlStateSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-signup-summary',
  template: \`<p>Valid: {{ state.valid() }} · Dirty: {{ state.dirty() }}</p>\`,
})
export class SignupSummaryComponent {
  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  readonly state = controlStateSignal(this.form);
}`,
  },
  {
    id: 'control-events-signal',
    name: 'controlEventsSignal',
    symbolKind: 'function',
    description:
      'Exposes the latest `ControlEvent` emitted by `AbstractControl.events` as a readonly `Signal<ControlEvent<TValue> | undefined>`, initialized to `undefined`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/forms',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['control-value-signal', 'control-status-signal', 'control-state-signal'],
    notes: [
      'Imported from @angular-helpers/core/forms (optional @angular/forms peer dependency).',
      'Initializes to undefined and updates on every ControlEvent emitted by AbstractControl.events.',
      'Automatically unsubscribes on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'controlEventsSignal',
        signature:
          'controlEventsSignal<TValue, TRawValue>(control: AbstractControl<TValue, TRawValue>, options?: ControlEventsSignalOptions): Signal<ControlEvent<TValue> | undefined>',
        description:
          'Returns a readonly Signal emitting the latest ControlEvent from control.events.',
        returns: 'Signal<ControlEvent<TValue> | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { FormControl } from '@angular/forms';
import { controlEventsSignal } from '@angular-helpers/core/forms';

@Component({
  selector: 'app-event-watcher',
  template: \`<p>Last event: {{ latestEvent()?.constructor?.name ?? 'none' }}</p>\`,
})
export class EventWatcherComponent {
  readonly control = new FormControl('');
  readonly latestEvent = controlEventsSignal(this.control);
}`,
  },
  {
    id: 'inject-params',
    name: 'injectParams',
    symbolKind: 'function',
    description:
      'Reads route parameters from `ActivatedRoute.params` as a readonly Angular `Signal`, with optional single-key extraction, synchronous `transform`, and `defaultValue` fallback.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['inject-query-params', 'inject-route-data', 'linked-query-param'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes synchronously from ActivatedRoute.snapshot.params and updates reactively on ActivatedRoute.params emissions.',
      'SSR safe: falls back to defaultValue (or undefined / empty Params) when ActivatedRoute is absent.',
      'Automatically unsubscribes via DestroyRef on teardown.',
    ],
    methods: [
      {
        name: 'injectParams',
        signature:
          'injectParams<T>(key?: string, options?: { transform?: (value: string) => T; defaultValue?: T; injector?: Injector }): Signal<T | string | Params | undefined>',
        description:
          'Returns a readonly Signal for all route params or a single keyed parameter with optional transform and defaultValue.',
        returns: 'Signal<T | string | Params | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectParams } from '@angular-helpers/core/router';

@Component({
  selector: 'app-product-detail',
  template: \`<h1>Product #{{ id() }}</h1>\`,
})
export class ProductDetailComponent {
  readonly id = injectParams('id', { transform: Number, defaultValue: 0 });
}`,
  },
  {
    id: 'inject-query-params',
    name: 'injectQueryParams',
    symbolKind: 'function',
    description:
      'Reads URL query parameters from `ActivatedRoute.queryParams` as a readonly Angular `Signal`, supporting single-key selection, `transform`, and `defaultValue`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['linked-query-param', 'inject-params', 'inject-fragment'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes synchronously from ActivatedRoute.snapshot.queryParams and tracks subsequent query string changes.',
      'SSR safe: returns defaultValue or empty Params when ActivatedRoute is unavailable.',
    ],
    methods: [
      {
        name: 'injectQueryParams',
        signature:
          'injectQueryParams<T>(key?: string, options?: { transform?: (value: string) => T; defaultValue?: T; injector?: Injector }): Signal<T | string | Params | undefined>',
        description:
          'Returns a readonly Signal for all query params or a single keyed query parameter.',
        returns: 'Signal<T | string | Params | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectQueryParams } from '@angular-helpers/core/router';

@Component({
  selector: 'app-catalog',
  template: \`<p>Page {{ page() }} — Search: {{ query() }}</p>\`,
})
export class CatalogComponent {
  readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
  readonly query = injectQueryParams('q', { defaultValue: '' });
}`,
  },
  {
    id: 'inject-route-data',
    name: 'injectRouteData',
    symbolKind: 'function',
    description:
      'Reads resolved and static route `data` from `ActivatedRoute.data` as a readonly Angular `Signal`, with optional key lookup, `transform`, and `defaultValue`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['inject-params', 'inject-query-params', 'inject-navigation-end'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes from ActivatedRoute.snapshot.data and stays synchronized with route resolvers.',
      'SSR safe: gracefully falls back to defaultValue when ActivatedRoute is absent.',
    ],
    methods: [
      {
        name: 'injectRouteData',
        signature:
          'injectRouteData<T>(key?: string, options?: { transform?: (value: unknown) => T; defaultValue?: T; injector?: Injector }): Signal<T | Data | undefined>',
        description:
          'Returns a readonly Signal for the entire route data object or a single keyed entry.',
        returns: 'Signal<T | Data | undefined>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectRouteData } from '@angular-helpers/core/router';

@Component({
  selector: 'app-page-header',
  template: \`<h1>{{ title() }}</h1>\`,
})
export class PageHeaderComponent {
  readonly title = injectRouteData('title', { defaultValue: 'Documentation' });
}`,
  },
  {
    id: 'inject-fragment',
    name: 'injectFragment',
    symbolKind: 'function',
    description:
      'Reads the current URL hash fragment from `ActivatedRoute.fragment` as a readonly Angular `Signal`, with optional `transform` and `defaultValue`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['inject-query-params', 'inject-params', 'inject-navigation-end'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Returns Signal<string | null> by default, or Signal<T> when defaultValue is supplied.',
      'Automatically unsubscribes on DestroyRef teardown.',
    ],
    methods: [
      {
        name: 'injectFragment',
        signature:
          'injectFragment<T = string>(options?: { transform?: (value: string) => T; defaultValue?: T; injector?: Injector }): Signal<T | string | null>',
        description:
          'Returns a readonly Signal tracking the active URL hash fragment from ActivatedRoute.',
        returns: 'Signal<T | string | null>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectFragment } from '@angular-helpers/core/router';

@Component({
  selector: 'app-toc',
  template: \`<p>Active section: {{ section() }}</p>\`,
})
export class TocComponent {
  readonly section = injectFragment({ defaultValue: 'overview' });
}`,
  },
  {
    id: 'inject-navigation-end',
    name: 'injectNavigationEnd',
    symbolKind: 'function',
    description:
      'Exposes the latest `NavigationEnd` event from Angular `Router.events` as a readonly `Signal<NavigationEnd | null>`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['inject-params', 'inject-query-params', 'inject-route-data'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency).',
      'Initializes synchronously with a synthetic NavigationEnd(0, router.url, router.url) when Router has an active URL.',
      'SSR safe: returns a stable Signal holding null when Router is not provided.',
    ],
    methods: [
      {
        name: 'injectNavigationEnd',
        signature:
          'injectNavigationEnd(options?: { injector?: Injector }): Signal<NavigationEnd | null>',
        description:
          'Returns a readonly Signal emitting the latest NavigationEnd event from Router.events.',
        returns: 'Signal<NavigationEnd | null>',
      },
    ],
    example: `import { Component, computed } from '@angular/core';
import { injectNavigationEnd } from '@angular-helpers/core/router';

@Component({
  selector: 'app-breadcrumb',
  template: \`<span>{{ currentUrl() }}</span>\`,
})
export class BreadcrumbComponent {
  readonly lastNav = injectNavigationEnd();
  readonly currentUrl = computed(() => this.lastNav()?.urlAfterRedirects ?? '/');
}`,
  },
  {
    id: 'linked-query-param',
    name: 'linkedQueryParam',
    symbolKind: 'function',
    description:
      'Creates a writable Angular `linkedSignal` synchronized two-way with a URL query parameter, with microtask write batching, `paramToNumber` / `paramToBoolean` parsers, and `provideLinkedQueryParamConfig`.',
    scope: 'provided',
    importPath: '@angular-helpers/core/router',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['inject-query-params', 'inject-params', 'debounced-signal'],
    notes: [
      'Imported from @angular-helpers/core/router (optional @angular/router peer dependency, zero RxJS imports).',
      'Synchronous writes to multiple linkedQueryParam signals in the same tick coalesce into one Router.navigate call.',
      'Configure default navigation extras (such as replaceUrl or queryParamsHandling) once via provideLinkedQueryParamConfig (backed by LINKED_QUERY_PARAM_CONFIG).',
      'SSR safe: falls back to a local writable signal when ActivatedRoute or Router is absent.',
    ],
    methods: [
      {
        name: 'linkedQueryParam',
        signature:
          'linkedQueryParam<T>(key: string, options?: LinkedQueryParamBaseOptions<T>): WritableSignal<T>',
        description:
          'Creates a writable signal linked to a query parameter with optional parse, stringify, defaultValue, source, equal, and navigation extras.',
        returns: 'WritableSignal<T>',
      },
      {
        name: 'paramToNumber',
        signature:
          'paramToNumber(options?: { defaultValue: number }): (value: string | null) => number | null',
        description:
          'Parses numeric query parameter strings with an optional defaultValue fallback.',
        returns: '(value: string | null) => number | null',
      },
      {
        name: 'paramToBoolean',
        signature:
          'paramToBoolean(options?: { defaultValue: boolean }): (value: string | null) => boolean | null',
        description:
          'Parses boolean query parameter strings ("true" / "false") with an optional defaultValue fallback.',
        returns: '(value: string | null) => boolean | null',
      },
      {
        name: 'provideLinkedQueryParamConfig',
        signature: 'provideLinkedQueryParamConfig(config: LinkedQueryParamConfig): Provider',
        description:
          'Provides default Router.navigate options for linkedQueryParam via LINKED_QUERY_PARAM_CONFIG.',
        returns: 'Provider',
      },
    ],
    example: `import { Component } from '@angular/core';
import {
  linkedQueryParam,
  paramToBoolean,
  paramToNumber,
} from '@angular-helpers/core/router';

@Component({
  selector: 'app-catalog',
  template: \`<button (click)="reset()">Reset</button>\`,
})
export class CatalogComponent {
  readonly query = linkedQueryParam('q', {
    defaultValue: '',
    stringify: (v) => v.trim() || null,
    replaceUrl: true,
  });
  readonly page = linkedQueryParam('page', {
    parse: paramToNumber({ defaultValue: 1 }),
  });
  readonly compact = linkedQueryParam('compact', {
    parse: paramToBoolean({ defaultValue: false }),
  });

  reset(): void {
    this.query.set('');
    this.page.set(1);
    this.compact.set(false);
  }
}`,
  },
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
    category: 'signals',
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
    category: 'signals',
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
    id: 'pausable',
    name: 'Pausable & createPausable',
    symbolKind: 'utility',
    apiName: 'createPausable',
    description:
      'Shared lifecycle control contract (`Pausable`) and factory (`createPausable`) for pausable observers, listeners, and timers with idempotent `pause()`/`resume()`/`stop()` transitions, SSR guardrails, and automatic `DestroyRef` cleanup.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: [
      'timer-signal',
      'browser-web-apis/inject-media-query',
      'browser-web-apis/inject-window-scroll',
    ],
    notes: [
      'Used across @angular-helpers/browser-web-apis primitives (such as injectMediaQuery, injectMousePosition, injectWindowScroll, injectDocumentTitle, and injectPermissionState) to provide a consistent Pausable contract.',
      'pause(), resume(), and stop() are idempotent; once stop() or DestroyRef teardown runs, subsequent resume() calls are safe no-ops.',
      'Set enabled: false on SSR or unsupported runtimes so isActive() remains false without registering listeners.',
      'Accepts an optional destroyRef override when invoked outside the active injection context.',
    ],
    methods: [
      {
        name: 'createPausable',
        signature: 'createPausable(config: PausableControllerConfig): Pausable',
        description:
          'Creates a reusable Pausable lifecycle controller with automatic DestroyRef disposal and optional immediate activation.',
        returns: 'Pausable',
      },
      {
        name: 'pause',
        signature: 'pause(): void',
        description:
          'Temporarily pauses the controller, invoking any teardown returned by onStart() and setting isActive() to false.',
        returns: 'void',
      },
      {
        name: 'resume',
        signature: 'resume(): void',
        description:
          'Starts or resumes the controller by invoking onStart() unless disabled, already active, or permanently stopped.',
        returns: 'void',
      },
      {
        name: 'stop',
        signature: 'stop(): void',
        description:
          'Permanently disposes the controller, runs cleanup and onDispose(), and turns future resume() calls into no-ops.',
        returns: 'void',
      },
    ],
    fnVersion: {
      name: 'createPausable',
      importPath: '@angular-helpers/core',
      returnType: 'Pausable',
      description:
        'Creates a Pausable lifecycle controller with reactive isActive signal and idempotent pause/resume/stop controls.',
      fields: [
        {
          name: 'isActive',
          type: 'Signal<boolean>',
          description: 'Readonly signal indicating whether the underlying subscription is active.',
        },
        {
          name: 'pause',
          type: '() => void',
          description: 'Temporarily suspends the active subscription and runs teardown.',
        },
        {
          name: 'resume',
          type: '() => void',
          description: 'Resumes a paused subscription unless permanently stopped.',
        },
        {
          name: 'stop',
          type: '() => void',
          description: 'Permanently stops and disposes the subscription.',
        },
      ],
      example: `import { Component, signal } from '@angular/core';
import { createPausable } from '@angular-helpers/core';

@Component({
  selector: 'app-pausable-fn-demo',
  template: \`
    <p>Ticks: {{ ticks() }} ({{ poller.isActive() ? 'active' : 'paused' }})</p>
    <button (click)="poller.isActive() ? poller.pause() : poller.resume()">
      {{ poller.isActive() ? 'Pause' : 'Resume' }}
    </button>
  \`,
})
export class PausableFnDemoComponent {
  protected readonly ticks = signal(0);
  protected readonly poller = createPausable({
    onStart: () => {
      const id = setInterval(() => this.ticks.update((n) => n + 1), 1000);
      return () => clearInterval(id);
    },
  });
}`,
    },
    example: `import { Component, signal } from '@angular/core';
import { createPausable, injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-heartbeat',
  template: \`
    <p>Ticks: {{ ticks() }} ({{ controller.isActive() ? 'active' : 'paused' }})</p>
    <button (click)="controller.pause()">Pause</button>
    <button (click)="controller.resume()">Resume</button>
    <button (click)="controller.stop()">Stop</button>
  \`,
})
export class HeartbeatComponent {
  private readonly platform = injectPlatform();
  readonly ticks = signal(0);

  readonly controller = createPausable({
    enabled: this.platform.isBrowser,
    onStart: () => {
      const id = setInterval(() => this.ticks.update((n) => n + 1), 1000);
      return () => clearInterval(id);
    },
  });
}`,
  },
  {
    id: 'derived-async',
    name: 'derivedAsync',
    symbolKind: 'function',
    description:
      'Derives reactive signal state (`value`, `status`, `isLoading`, `error`) from a synchronous or `Promise`-returning computation with automatic `AbortSignal` cancellation and `previousValue` access.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['rx-derived-async', 'mutation-signal', 'debounced-signal'],
    notes: [
      'Zero RxJS dependency — keeps the root @angular-helpers/core bundle tree-shakable for non-RxJS apps.',
      'Aborts in-flight AbortSignal instances automatically when tracked signals change or DestroyRef tears down, ignoring late settlements from stale runs.',
      'Supports initialValue, equal, keepPreviousValue (default true), and injector options.',
      'SSR safe: skips async execution on the server and returns initialValue cleanly.',
    ],
    methods: [
      {
        name: 'derivedAsync',
        signature:
          'derivedAsync<T, TError = unknown>(computation: (ctx: { signal: AbortSignal; previousValue: T | undefined }) => T | Promise<T>, options?: DerivedAsyncOptions<T, TError>): DerivedAsyncSignal<T | undefined, TError>',
        description:
          'Creates reactive value, status, isLoading, and error signals backed by a tracked synchronous or Promise computation.',
        returns: 'DerivedAsyncSignal<T | undefined, TError>',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { derivedAsync } from '@angular-helpers/core';

@Component({
  selector: 'app-search-results',
  template: \`
    @if (results.isLoading()) {
      <p>Searching...</p>
    }
    <p>{{ results.value().length }} results</p>
  \`,
})
export class SearchResultsComponent {
  readonly query = signal('angular');

  readonly results = derivedAsync(
    async ({ signal: abortSignal }) => {
      const res = await fetch(\`/api/search?q=\${encodeURIComponent(this.query())}\`, {
        signal: abortSignal,
      });
      return (await res.json()) as string[];
    },
    { initialValue: [] as string[] },
  );
}`,
  },
  {
    id: 'component-resource',
    name: 'componentResource',
    symbolKind: 'function',
    description:
      'Reactively lazy-loads and mounts components into a `ViewContainerRef` by key with `AbortSignal` cancellation, bounded LRU type caching, typed `inputBinding`/`outputBinding`/`twoWayBinding`, and `errorComponent` + `ERROR_BOUNDARY` integration.',
    scope: 'provided',
    importPath: '@angular-helpers/core',
    releaseChannel: 'unpublished',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['derived-async', 'inject-error-boundary-reporter'],
    notes: [
      'Upcoming API: not yet published in @angular-helpers/core@22.10.0 (latest) or @angular-helpers/core@22.11.0-next.1 (@next).',
      'Caches component Type<T> (never live ComponentRef instances) in a bounded LRU Map (default cacheSize: 16; 0 disables) for synchronous hits without flickering through loading. Note: evicting a Type<T> does not unload ESM module chunks cached by the browser.',
      'Supports two modes: homogeneous loader mode (key + loader + bindings) and heterogeneous typed registry mode (key + registry + per-key bindings).',
      'Uses native Angular inputBinding(), outputBinding(), and twoWayBinding() so input signal updates never destroy or recreate the mounted component.',
      'Accepts loadingComponent receiving the active key via the COMPONENT_RESOURCE_LOADING InjectionToken during async loads when keepPreviousComponent is false or no component is mounted yet.',
      'Exposes typed prefetch(key) on ComponentResourceRef to pre-warm the LRU cache with in-flight deduplication and promise sharing.',
      'Accepts errorComponent receiving error details and retry() via the COMPONENT_RESOURCE_ERROR InjectionToken, and provides ERROR_BOUNDARY to the mounted child component.',
      'For small, closed sets of compile-time-known components, prefer @defer + @switch for better tree-shaking and built-in SSR/hydration.',
      'SSR safe: skips loading and mounting on the server, returning idle signals and no-op methods.',
    ],
    methods: [
      {
        name: 'componentResource',
        signature:
          'componentResource<T, K extends string = string>(options: ComponentResourceLoaderOptions<T, K>): ComponentResourceRef<T, K> | componentResource<R extends ComponentRegistry>(options: ComponentResourceRegistryOptions<R>): ComponentResourceRef<ComponentTypeOf<R[keyof R]>, Extract<keyof R, string>>',
        description:
          'Mounts dynamic components into a ViewContainerRef based on a reactive key signal with AbortSignal cancellation, LRU Type caching, typed bindings, loadingComponent, prefetch(key), and errorComponent fallback.',
        returns: 'ComponentResourceRef<T, K>',
      },
    ],
    example: `import { Component, input, signal, viewChild, ViewContainerRef } from '@angular/core';
import { componentResource } from '@angular-helpers/core';

@Component({ selector: 'app-chart', template: '<p>Chart: {{ label() }}</p>' })
class ChartComponent {
  readonly label = input('');
}

@Component({ selector: 'app-table', template: '<p>Rows: {{ rows() }}</p>' })
class TableComponent {
  readonly rows = input(0);
}

@Component({
  selector: 'app-widget-host',
  template: \`<ng-container #slot></ng-container>\`,
})
export class WidgetHostComponent {
  readonly slot = viewChild('slot', { read: ViewContainerRef });
  readonly activeKey = signal<'chart' | 'table' | null>('chart');
  readonly label = signal('Revenue');

  readonly widget = componentResource({
    container: this.slot,
    key: this.activeKey,
    cacheSize: 8,
    registry: {
      chart: () => Promise.resolve(ChartComponent),
      table: () => Promise.resolve(TableComponent),
    },
    bindings: {
      chart: {
        inputs: { label: () => this.label() },
      },
      table: {
        inputs: { rows: () => 25 },
      },
    },
  });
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
    category: 'signals',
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
