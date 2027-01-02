import type { ServiceDoc } from '../../models/doc-meta.model';

export const CORE_ROOT_SERVICES: ServiceDoc[] = [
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
        name: 'warmUp',
        signature: 'warmUp(): void',
        description: `Initializes the worker once if it has not been initialized yet.
Safe to call multiple times — subsequent calls are no-ops once initialization
has started, succeeded, or failed.`,
        returns: 'void',
      },
      {
        name: 'execute',
        signature:
          'execute(type: string, data: unknown, timeoutMsOrOptions?: number | { timeoutMs?: number; transfer?: Transferable[] }): Promise<T>',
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
    description: `Asserts that an Angular injection context is available — either via an explicit \`Injector\` or the active injection context — and optionally executes a runner callback inside \`runInInjectionContext\`.`,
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
    description: `Creates a strongly typed Angular \`InjectionToken\` together with matching \`inject\` and \`provide\` helper functions, returning a readonly \`[injectFn, provideFn, token]\` tuple.`,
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
    description: `Creates a readonly \`Signal<T>\` that delays propagating updates from a source signal until no new changes occur for \`timeMs\` milliseconds. Supports reactive delay signals, custom equality, and automatic \`DestroyRef\` cleanup.`,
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
    description: `Creates a readonly \`Signal<T>\` that rate-limits emissions from a source signal to at most once per \`timeMs\` cooldown window, with configurable \`leading\` and \`trailing\` edges.`,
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
    description: `Creates a readonly \`Signal<number>\` that emits \`0\` initially, increments to \`1\` after \`delay\` milliseconds, and optionally continues incrementing every \`interval\` milliseconds with automatic \`DestroyRef\` cleanup.`,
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
    description: `Tracks the previous emitted value of a source \`Signal<T>\` purely with \`linkedSignal\` and \`computed\` — no \`effect()\` or injection context required.`,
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
    description: `Creates a typed side-effect runner that accepts a plain value, a reactive \`Signal<Input>\`, or a computation getter function \`() => Input\`. When invoked with a signal or getter, an Angular \`effect()\` automatically tracks updates and cleans up on \`DestroyRef\` teardown.`,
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
    id: 'explicit-effect',
    name: 'explicitEffect',
    symbolKind: 'function',
    description: `Creates an Angular \`effect()\` that explicitly tracks a typed tuple of signals or getter functions and executes the callback inside \`untracked()\` with \`onCleanup\`, \`defer\`, and \`browserOnly\` support.`,
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['signal-method', 'select-signal', 'watch-state'],
    notes: [
      'Only dependencies listed in the tuple are tracked; signal reads inside the callback run inside untracked() and never re-trigger the effect.',
      'Pass { defer: true } to skip the initial callback invocation while still registering reactive tracking for all dependencies.',
      'Pass { browserOnly: true } to skip effect creation and return a no-op EffectRef on non-browser (SSR) platforms.',
      'Forwards Angular CreateEffectOptions (injector, manualCleanup, etc.) and provides onCleanup for teardown before re-runs or destroy.',
    ],
    methods: [
      {
        name: 'explicitEffect',
        signature:
          'explicitEffect<const Deps extends readonly (() => unknown)[]>(deps: Deps, fn: (values: ExplicitEffectValues<Deps>, onCleanup: EffectCleanupRegisterFn) => void, options?: ExplicitEffectOptions): EffectRef',
        description:
          'Tracks an explicit tuple of signals or getter functions and runs fn inside untracked() with cleanup and option forwarding.',
        returns: 'EffectRef',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { explicitEffect } from '@angular-helpers/core';

@Component({
  selector: 'app-search-logger',
  template: '<button (click)="page.set(page() + 1)">Next Page</button>',
})
export class SearchLoggerComponent {
  readonly query = signal('angular');
  readonly page = signal(1);
  readonly debugLabel = signal('v1');

  constructor() {
    explicitEffect(
      [this.query, this.page],
      ([q, p], onCleanup) => {
        // debugLabel() is read inside untracked() and will not re-trigger this effect
        console.log(\`[\${this.debugLabel()}] Search "\${q}" page \${p}\`);
        onCleanup(() => console.log('Cleaning up previous search'));
      },
      { defer: true },
    );
  }
}`,
  },
  {
    id: 'mutation-signal',
    name: 'mutationSignal',
    symbolKind: 'function',
    description: `Wraps an imperative async \`Promise\` workflow with reactive Angular signals (\`status\`, \`isPending\`, \`value\`, \`error\`) and automatic race-condition protection so stale requests never overwrite newer state.`,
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
    description: `Wraps a \`WritableSignal<T>\` with bounded local undo and redo history stacks without external CRDT dependencies. Supports snapshot cloning, pause/resume tracking, manual commits, and nested atomic batches.`,
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['previous-signal', 'signal-state', 'yjs/inject-yjs-undo-manager'],
    notes: [
      'Default maxSize is 100 entries for both undo and redo stacks.',
      'Exposes readonly value, canUndo, canRedo, undoSize, redoSize, and isTracking signals.',
      'Tracks direct set()/update() calls everywhere and also tracks external writes to source via effect() in browser environments.',
      'Supports pause(), resume(commit?), commit(), and nestable batch((cancel) => void) to coalesce multi-step mutations into a single undo entry.',
      'Supports { maxSize, equal, clone, injector } via HistorySignalOptions (clone: true uses structuredClone or pass a custom clone function).',
    ],
    methods: [
      {
        name: 'historySignal',
        signature:
          'historySignal<T>(source: WritableSignal<T>, options?: { maxSize?: number; equal?: ValueEqualityFn<T>; clone?: boolean | ((value: T) => T); injector?: Injector }): HistorySignal<T>',
        description:
          'Wraps a WritableSignal<T> with bounded undo/redo history stacks and returns a HistorySignal<T> handle.',
        returns: 'HistorySignal<T>',
      },
      {
        name: 'value',
        signature: 'readonly value: Signal<T>',
        description: 'Readonly view of the underlying signal value.',
        returns: 'Signal<T>',
      },
      {
        name: 'canUndo',
        signature: 'readonly canUndo: Signal<boolean>',
        description: 'Whether at least one undo step is available.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'canRedo',
        signature: 'readonly canRedo: Signal<boolean>',
        description: 'Whether at least one redo step is available.',
        returns: 'Signal<boolean>',
      },
      {
        name: 'undoSize',
        signature: 'readonly undoSize: Signal<number>',
        description: 'Current number of entries in the undo stack.',
        returns: 'Signal<number>',
      },
      {
        name: 'redoSize',
        signature: 'readonly redoSize: Signal<number>',
        description: 'Current number of entries in the redo stack.',
        returns: 'Signal<number>',
      },
      {
        name: 'isTracking',
        signature: 'readonly isTracking: Signal<boolean>',
        description:
          'Whether history changes are currently being tracked (false while paused or inside batch).',
        returns: 'Signal<boolean>',
      },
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
      {
        name: 'pause',
        signature: 'pause(): void',
        description:
          'Pauses history tracking while still allowing writes to update the underlying signal.',
        returns: 'void',
      },
      {
        name: 'resume',
        signature: 'resume(commit?: boolean): void',
        description:
          'Resumes history tracking. When commit is true, records accumulated changes since pausing as a single undo entry; otherwise syncs the tracked baseline without recording.',
        returns: 'void',
      },
      {
        name: 'commit',
        signature: 'commit(): void',
        description:
          'Manually records a single history transition if the current value differs from the last tracked value.',
        returns: 'void',
      },
      {
        name: 'batch',
        signature: 'batch(fn: (cancel: () => void) => void): void',
        description:
          'Pauses tracking while executing fn, then commits all mutations as a single history entry on outer exit unless cancel() is called or fn throws. Supports nesting.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { historySignal } from '@angular-helpers/core';

@Component({
  selector: 'app-draft-editor',
  template: \`
    <input [value]="history.value().title" (input)="setTitle($any($event.target).value)" />
    <button type="button" [disabled]="!history.canUndo()" (click)="history.undo()">Undo</button>
    <button type="button" [disabled]="!history.canRedo()" (click)="history.redo()">Redo</button>
    <button type="button" (click)="applyTemplate()">Apply Template</button>
    <span>Tracking: {{ history.isTracking() }}</span>
  \`,
})
export class DraftEditorComponent {
  private readonly draft = signal({ title: 'Initial draft', body: '' });
  readonly history = historySignal(this.draft, { maxSize: 50, clone: true });

  setTitle(title: string): void {
    this.history.update((doc) => ({ ...doc, title }));
  }

  applyTemplate(): void {
    this.history.batch(() => {
      this.history.update((doc) => ({ ...doc, title: 'Release Notes' }));
      this.history.update((doc) => ({ ...doc, body: 'Summary of changes...' }));
    });
  }
}`,
  },
  {
    id: 'select-signal',
    name: 'selectSignal',
    symbolKind: 'function',
    description: `Derives a memoized readonly slice from a single \`Signal<T>\` or a tuple of signals with an optional custom \`ValueEqualityFn<R>\` comparator.`,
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
    id: 'pausable',
    name: 'Pausable & createPausable',
    symbolKind: 'utility',
    apiName: 'createPausable',
    description: `Shared lifecycle control contract (\`Pausable\`) and factory (\`createPausable\`) for pausable observers, listeners, and timers with idempotent \`pause()\`/\`resume()\`/\`stop()\` transitions, SSR guardrails, and automatic \`DestroyRef\` cleanup.`,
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
    description: `Derives reactive signal state (\`value\`, \`status\`, \`isLoading\`, \`error\`) from a synchronous or \`Promise\`-returning computation with automatic \`AbortSignal\` cancellation and \`previousValue\` access.`,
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
    description: `Reactively lazy-loads and mounts components into a \`ViewContainerRef\` by key with \`AbortSignal\` cancellation, bounded LRU type caching, typed \`inputBinding\`/\`outputBinding\`/\`twoWayBinding\`, and \`errorComponent\` + \`ERROR_BOUNDARY\` integration.`,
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
    id: 'transfer-state-signal',
    name: 'transferStateSignal',
    symbolKind: 'function',
    description: `Creates a \`WritableSignal<T>\` that serializes its value into Angular \`TransferState\` during SSR and hydrates it synchronously in the browser without re-running the initial factory.`,
    scope: 'provided',
    importPath: '@angular-helpers/core',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers + SSR (Node)',
    category: 'signals',
    ssrSupport: 'ssr-safe',
    related: ['with-transfer-state', 'derived-async', 'inject-platform'],
    notes: [
      'On the server, evaluates initialValue (or invokes the factory), writes the JSON-safe payload into TransferState, and keeps TransferState synchronized on subsequent .set() / .update() calls.',
      'In the browser, reads the transferred payload synchronously, removes the consumed key by default (removeOnRead: true) to free memory, and skips invoking the factory when a transferred value is present.',
      'Supports custom serialize and deserialize hooks for non-JSON types such as Date, Map, or Set.',
      'Falls back safely to initialValue when TransferState is absent, the key is missing, or deserialization throws.',
    ],
    methods: [
      {
        name: 'transferStateSignal',
        signature:
          'transferStateSignal<T, TSerialized = T>(key: string, initialValue: T | (() => T), options?: TransferStateSignalOptions<T, TSerialized>): WritableSignal<T>',
        description:
          'Creates a WritableSignal backed by Angular TransferState for zero-flicker SSR-to-browser hydration.',
        returns: 'WritableSignal<T>',
      },
    ],
    example: `import { Component } from '@angular/core';
import { transferStateSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-feature-banner',
  template: '<p>Environment: {{ config().env }}</p>',
})
export class FeatureBannerComponent {
  readonly config = transferStateSignal('app:config', () => ({
    env: 'production',
    region: 'us-east',
  }));
}`,
  },
];
