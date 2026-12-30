import {
  Component,
  DestroyRef,
  inject,
  input,
  model,
  output,
  PLATFORM_ID,
  signal,
  viewChild,
  ViewContainerRef,
  type Type,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  COMPONENT_RESOURCE_ERROR,
  COMPONENT_RESOURCE_LOADING,
  componentResource,
  type ComponentResourceRef,
  type ComponentResourceStatus,
} from './component-resource';
import {
  ERROR_BOUNDARY,
  injectErrorBoundaryReporter,
  type ErrorBoundaryHandler,
} from './inject-error-boundary-reporter';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('componentResource', () => {
  it('should throw when called outside an injection context without an injector', () => {
    const key = signal<string | null>('a');
    expect(() =>
      componentResource({
        key,
        loader: async () => {
          class Dummy {}
          return Dummy;
        },
      }),
    ).toThrow();
  });

  it('should mount lazy component into viewChild container with inputs, outputs, and models', async () => {
    const emitted: string[] = [];
    let createdCount = 0;
    let destroyedCount = 0;

    @Component({
      template: `<span class="title">{{ title() }}</span>
        <span class="count">{{ count() }}</span>
        <span class="value">{{ value() }}</span>`,
    })
    class WidgetComponent {
      readonly title = input.required<string>();
      readonly count = input(0, { transform: (v: string | number) => Number(v) });
      readonly value = model('initial');
      readonly action = output<string>();

      constructor() {
        createdCount++;
        inject(DestroyRef).onDestroy(() => {
          destroyedCount++;
        });
      }

      trigger(msg: string): void {
        this.action.emit(msg);
      }

      updateModel(next: string): void {
        this.value.set(next);
      }
    }

    const key = signal<string | null>('widget');
    const title = signal('Hello');
    const count = signal<string | number>('42');
    const value = signal('two-way-init');
    const deferred = createDeferred<Type<WidgetComponent>>();

    @Component({
      template: `<ng-container #slot></ng-container>`,
    })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource<WidgetComponent>({
        container: this.slot,
        key,
        loader: () => deferred.promise,
        inputs: {
          title: () => title(),
          count: () => count(),
        },
        outputs: {
          action: (msg) => emitted.push(msg),
        },
        models: {
          value,
        },
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('loading');
    expect(fixture.componentInstance.res.isLoading()).toBe(true);

    deferred.resolve(WidgetComponent);
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('resolved');
    expect(fixture.componentInstance.res.isLoading()).toBe(false);
    expect(fixture.nativeElement.querySelector('.title')?.textContent).toBe('Hello');
    expect(fixture.nativeElement.querySelector('.count')?.textContent).toBe('42');
    expect(fixture.nativeElement.querySelector('.value')?.textContent).toBe('two-way-init');
    expect(createdCount).toBe(1);
    expect(destroyedCount).toBe(0);

    // Updating inputs updates bindings without destroying or recreating the component.
    title.set('Updated');
    count.set('99');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.title')?.textContent).toBe('Updated');
    expect(fixture.nativeElement.querySelector('.count')?.textContent).toBe('99');
    expect(createdCount).toBe(1);
    expect(destroyedCount).toBe(0);

    // Output binding emits properly.
    const ref = fixture.componentInstance.res.componentRef();
    ref?.instance.trigger('ping');
    expect(emitted).toEqual(['ping']);

    // Two-way model binding syncs child -> parent and parent -> child.
    ref?.instance.updateModel('from-child');
    fixture.detectChanges();
    expect(value()).toBe('from-child');
    expect(fixture.nativeElement.querySelector('.value')?.textContent).toBe('from-child');

    value.set('from-parent');
    fixture.detectChanges();
    expect(ref?.instance.value()).toBe('from-parent');
  });

  it('should support heterogeneous typed registry mode with isolated bindings per key', async () => {
    const events: string[] = [];

    @Component({
      template: `<p class="chart">Chart: {{ label() }}</p>`,
    })
    class ChartComponent {
      readonly label = input.required<string>();
      readonly clicked = output<string>();
    }

    @Component({
      template: `<p class="table">Rows: {{ rows() }}</p>`,
    })
    class TableComponent {
      readonly rows = input.required<number>();
      readonly sorted = output<number>();
    }

    const activeKey = signal<'chart' | 'table' | null>('chart');
    const chartLabel = signal('Revenue');
    const tableRows = signal(25);

    @Component({
      template: `<ng-container #slot></ng-container>`,
    })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key: activeKey,
        registry: {
          chart: async () => ChartComponent,
          table: async () => TableComponent,
        },
        bindings: {
          chart: {
            inputs: { label: () => chartLabel() },
            outputs: { clicked: (v) => events.push(`chart:${v}`) },
          },
          table: {
            inputs: { rows: () => tableRows() },
            outputs: { sorted: (v) => events.push(`table:${v}`) },
          },
        },
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.chart')?.textContent).toBe('Chart: Revenue');
    const chartRef = fixture.componentInstance.res.componentRef();
    expect(chartRef).toBeDefined();
    if (chartRef) {
      (chartRef.instance as ChartComponent).clicked.emit('q1');
    }

    activeKey.set('table');
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.chart')).toBeNull();
    expect(fixture.nativeElement.querySelector('.table')?.textContent).toBe('Rows: 25');
    const tableRef = fixture.componentInstance.res.componentRef();
    expect(tableRef).toBeDefined();
    if (tableRef) {
      (tableRef.instance as TableComponent).sorted.emit(2);
    }

    expect(events).toEqual(['chart:q1', 'table:2']);
  });

  it('should hit LRU cache synchronously and evict least recently used entries', async () => {
    @Component({ template: `<span>A</span>` })
    class CompA {}
    @Component({ template: `<span>B</span>` })
    class CompB {}
    @Component({ template: `<span>C</span>` })
    class CompC {}

    const map: Record<string, Type<unknown>> = { a: CompA, b: CompB, c: CompC };
    const loader = vi.fn(async (k: string) => map[k]);
    const key = signal<string | null>('a');
    const statuses: ComponentResourceStatus[] = [];

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loader,
        cacheSize: 2,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(loader).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('A');

    // Load b -> cache is [a, b]
    key.set('b');
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('B');

    // Load a -> cache hit! No extra loader call, synchronous resolved (no 'loading').
    key.set('a');
    fixture.detectChanges();
    statuses.push(fixture.componentInstance.res.status());
    expect(statuses[0]).toBe('resolved');
    expect(loader).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('A');

    // Cache order is now [b, a]. Load c -> evicts b. Cache is [a, c].
    key.set('c');
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();
    expect(loader).toHaveBeenCalledTimes(3);
    expect(fixture.nativeElement.textContent).toContain('C');

    // Loading b again must miss cache and invoke loader.
    key.set('b');
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('loading');
    await flushMicrotasks();
    fixture.detectChanges();
    expect(loader).toHaveBeenCalledTimes(4);
    expect(fixture.nativeElement.textContent).toContain('B');

    // clearCache empties cache without destroying mounted component.
    fixture.componentInstance.res.clearCache();
    expect(fixture.nativeElement.textContent).toContain('B');
  });

  it('should abort superseded loads and discard stale resolutions or rejections', async () => {
    @Component({ template: `<span>A</span>` })
    class CompA {}
    @Component({ template: `<span>B</span>` })
    class CompB {}

    const first = createDeferred<Type<unknown>>();
    const second = createDeferred<Type<unknown>>();
    const signals = new Map<string, AbortSignal>();
    const key = signal<string | null>('a');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loader: (k, abortSignal) => {
          signals.set(k, abortSignal);
          return k === 'a' ? first.promise : second.promise;
        },
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    expect(signals.get('a')?.aborted).toBe(false);

    // Switch key before 'a' resolves.
    key.set('b');
    fixture.detectChanges();

    expect(signals.get('a')?.aborted).toBe(true);
    expect(signals.get('b')?.aborted).toBe(false);

    // Resolve 'b' first.
    second.resolve(CompB);
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('resolved');
    expect(fixture.nativeElement.textContent).toContain('B');

    // Late resolution of 'a' is ignored.
    first.resolve(CompA);
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('B');
    expect(fixture.componentInstance.res.status()).toBe('resolved');
  });

  it('should keep previous component while loading when keepPreviousComponent is true and destroy on error', async () => {
    @Component({ template: `<span class="v">A</span>` })
    class CompA {}
    @Component({ template: `<span class="v">B</span>` })
    class CompB {}

    const dB = createDeferred<Type<unknown>>();
    const dC = createDeferred<Type<unknown>>();
    const key = signal<string | null>('a');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        keepPreviousComponent: true,
        loader: (k) => {
          if (k === 'a') return Promise.resolve(CompA);
          if (k === 'b') return dB.promise;
          return dC.promise;
        },
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('A');

    // Start loading 'b': 'a' stays visible.
    key.set('b');
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('loading');
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('A');

    // Resolve 'b': swaps atomically to 'b'.
    dB.resolve(CompB);
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('B');

    // Start loading 'c' and fail: previous component 'b' is destroyed.
    key.set('c');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('B');

    dC.reject(new Error('boom'));
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.nativeElement.querySelector('.v')).toBeNull();
  });

  it('should reset to idle and destroy active component when key becomes null or undefined', async () => {
    @Component({ template: `<span class="alive">Alive</span>` })
    class AliveComponent {}

    const key = signal<string | null | undefined>('alive');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loader: async () => AliveComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.alive')).not.toBeNull();

    key.set(null);
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('idle');
    expect(fixture.componentInstance.res.componentRef()).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.alive')).toBeNull();
  });

  it('should mount errorComponent with COMPONENT_RESOURCE_ERROR and recover via retry()/reload()', async () => {
    @Component({ template: `<span class="ok">Recovered</span>` })
    class OkComponent {}

    @Component({
      template: `<div class="err">
        <span class="key">{{ ctx.key }}</span>
        <span class="msg">{{ message }}</span>
        <button class="retry" (click)="ctx.retry()">Retry</button>
      </div>`,
    })
    class ErrorFallbackComponent {
      readonly ctx = inject(COMPONENT_RESOURCE_ERROR);
      readonly message = this.ctx.error instanceof Error ? this.ctx.error.message : 'unknown';
    }

    let shouldFail = true;
    const loader = vi.fn(async () => {
      if (shouldFail) {
        throw new Error('chunk-failed');
      }
      return OkComponent;
    });

    const key = signal<string | null>('panel');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loader,
        errorComponent: ErrorFallbackComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.nativeElement.querySelector('.err .key')?.textContent).toBe('panel');
    expect(fixture.nativeElement.querySelector('.err .msg')?.textContent).toBe('chunk-failed');

    // Retry succeeds and replaces errorComponent with OkComponent.
    shouldFail = false;
    (fixture.nativeElement.querySelector('.retry') as HTMLButtonElement).click();
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(loader).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.res.status()).toBe('resolved');
    expect(fixture.nativeElement.querySelector('.err')).toBeNull();
    expect(fixture.nativeElement.querySelector('.ok')?.textContent).toBe('Recovered');
  });

  it('should catch child errors reported via ERROR_BOUNDARY and mount errorComponent', async () => {
    @Component({ template: `<span class="child">Child</span>` })
    class FailingChildComponent {
      private readonly reportError = injectErrorBoundaryReporter();

      fail(): void {
        this.reportError(new Error('runtime-child-error'));
      }
    }

    @Component({
      template: `<span class="boundary-fallback">{{ msg }}</span>`,
    })
    class FallbackComponent {
      readonly ctx = inject(COMPONENT_RESOURCE_ERROR);
      readonly msg = this.ctx.error instanceof Error ? this.ctx.error.message : '';
    }

    const key = signal<string | null>('child');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource<FailingChildComponent>({
        container: this.slot,
        key,
        loader: async () => FailingChildComponent,
        errorComponent: FallbackComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    fixture.componentInstance.res.componentRef()?.instance.fail();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.nativeElement.querySelector('.child')).toBeNull();
    expect(fixture.nativeElement.querySelector('.boundary-fallback')?.textContent).toBe(
      'runtime-child-error',
    );
  });

  it('should forward child ERROR_BOUNDARY errors to parent boundary when no errorComponent is provided', async () => {
    const parentHandle = vi.fn();
    const parentBoundary: ErrorBoundaryHandler = { handleError: parentHandle };

    @Component({ template: `<span class="child">Child</span>` })
    class FailingChildComponent {
      private readonly reportError = injectErrorBoundaryReporter();

      fail(): void {
        this.reportError(new Error('forwarded'));
      }
    }

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource<FailingChildComponent>({
        container: this.slot,
        key: signal('child'),
        loader: async () => FailingChildComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ERROR_BOUNDARY, useValue: parentBoundary },
      ],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    fixture.componentInstance.res.componentRef()?.instance.fail();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(parentHandle).toHaveBeenCalledTimes(1);
    const firstCallArg = parentHandle.mock.calls[0]?.[0];
    expect(firstCallArg).toBeInstanceOf(Error);
    expect((firstCallArg as Error).message).toBe('forwarded');
  });

  it('should destroy child and mount only errorComponent when child reports an error in constructor', async () => {
    const ctorError = new Error('ctor-reported-error');
    let childDestroyed = false;

    @Component({ template: `<span class="ctor-child">Child</span>` })
    class ConstructorFailingChildComponent {
      private readonly reportError = injectErrorBoundaryReporter();

      constructor() {
        inject(DestroyRef).onDestroy(() => {
          childDestroyed = true;
        });
        this.reportError(ctorError);
      }
    }

    @Component({ template: `<span class="ctor-fallback">{{ msg }}</span>` })
    class FallbackComponent {
      readonly ctx = inject(COMPONENT_RESOURCE_ERROR);
      readonly msg = this.ctx.error instanceof Error ? this.ctx.error.message : '';
    }

    const parentHandle = vi.fn();
    const parentBoundary: ErrorBoundaryHandler = { handleError: parentHandle };

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource<ConstructorFailingChildComponent>({
        container: this.slot,
        key: signal('ctor-child'),
        loader: async () => ConstructorFailingChildComponent,
        errorComponent: FallbackComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ERROR_BOUNDARY, useValue: parentBoundary },
      ],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(childDestroyed).toBe(true);
    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.componentInstance.res.componentRef()).toBeUndefined();
    expect(fixture.componentInstance.res.error()).toBe(ctorError);
    expect(fixture.nativeElement.querySelector('.ctor-child')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.ctor-fallback').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.ctor-fallback')?.textContent).toBe(
      'ctor-reported-error',
    );
    expect(parentHandle).not.toHaveBeenCalled();
  });

  it('should destroy child and forward once to parent boundary when child reports an error in constructor without errorComponent', async () => {
    const ctorError = new Error('ctor-forwarded-error');
    let childDestroyed = false;

    @Component({ template: `<span class="ctor-child">Child</span>` })
    class ConstructorFailingChildComponent {
      private readonly reportError = injectErrorBoundaryReporter();

      constructor() {
        inject(DestroyRef).onDestroy(() => {
          childDestroyed = true;
        });
        this.reportError(ctorError);
      }
    }

    const parentHandle = vi.fn();
    const parentBoundary: ErrorBoundaryHandler = { handleError: parentHandle };

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource<ConstructorFailingChildComponent>({
        container: this.slot,
        key: signal('ctor-child'),
        loader: async () => ConstructorFailingChildComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ERROR_BOUNDARY, useValue: parentBoundary },
      ],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(childDestroyed).toBe(true);
    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.componentInstance.res.componentRef()).toBeUndefined();
    expect(fixture.componentInstance.res.error()).toBe(ctorError);
    expect(fixture.nativeElement.querySelector('.ctor-child')).toBeNull();
    expect(parentHandle).toHaveBeenCalledTimes(1);
    expect(parentHandle).toHaveBeenCalledWith(ctorError);
  });

  it('should escalate throwing errorComponent on async load failure without unhandled rejection', async () => {
    const fallbackError = new Error('broken-fallback-async');
    const loadError = new Error('async-load-failed');
    const parentHandle = vi.fn();
    const parentBoundary: ErrorBoundaryHandler = { handleError: parentHandle };

    @Component({ template: `<span class="broken-fallback">Broken</span>` })
    class BrokenFallbackComponent {
      constructor() {
        throw fallbackError;
      }
    }

    const deferred = createDeferred<Type<unknown>>();

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key: signal('broken-async'),
        loader: () => deferred.promise,
        errorComponent: BrokenFallbackComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ERROR_BOUNDARY, useValue: parentBoundary },
      ],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      deferred.reject(loadError);
      await flushMicrotasks();
      fixture.detectChanges();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }

    expect(unhandled).toEqual([]);
    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.componentInstance.res.componentRef()).toBeUndefined();
    expect(fixture.componentInstance.res.error()).toBe(loadError);
    expect(fixture.nativeElement.querySelector('.broken-fallback')).toBeNull();
    expect(parentHandle).toHaveBeenCalledTimes(1);
    expect(parentHandle).toHaveBeenCalledWith(fallbackError);
  });

  it('should escalate throwing errorComponent on synchronous failure without crashing effect()', () => {
    const fallbackError = new Error('broken-fallback-sync');
    const syncLoaderError = new Error('sync-loader-throw');
    const parentHandle = vi.fn();
    const parentBoundary: ErrorBoundaryHandler = { handleError: parentHandle };

    @Component({ template: `<span class="broken-fallback">Broken</span>` })
    class BrokenFallbackComponent {
      constructor() {
        throw fallbackError;
      }
    }

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key: signal('broken-sync'),
        loader: () => {
          throw syncLoaderError;
        },
        errorComponent: BrokenFallbackComponent,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: ERROR_BOUNDARY, useValue: parentBoundary },
      ],
    });

    const fixture = TestBed.createComponent(HostComponent);
    expect(() => fixture.detectChanges()).not.toThrow();

    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.componentInstance.res.componentRef()).toBeUndefined();
    expect(fixture.componentInstance.res.error()).toBe(syncLoaderError);
    expect(fixture.nativeElement.querySelector('.broken-fallback')).toBeNull();
    expect(parentHandle).toHaveBeenCalledTimes(1);
    expect(parentHandle).toHaveBeenCalledWith(fallbackError);
  });

  it('should evict the new key when updating key and calling reload() in the same tick', async () => {
    @Component({ template: `<span class="comp">A</span>` })
    class CompA {}
    @Component({ template: `<span class="comp">B</span>` })
    class CompB {}
    @Component({ template: `<span class="comp">A-reloaded</span>` })
    class CompAReloaded {}

    let aLoadCount = 0;
    const loader = vi.fn(async (k: string) => {
      if (k === 'a') {
        aLoadCount++;
        return aLoadCount === 1 ? CompA : CompAReloaded;
      }
      return CompB;
    });

    const key = signal<string | null>('a');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loader,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.comp')?.textContent).toBe('A');
    expect(loader).toHaveBeenCalledTimes(1);

    // Switch to 'b' so both 'a' and 'b' are cached and last active key was 'b'.
    key.set('b');
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.comp')?.textContent).toBe('B');
    expect(loader).toHaveBeenCalledTimes(2);

    // Switch back to already-cached 'a' and call reload() in the same tick.
    key.set('a');
    fixture.componentInstance.res.reload();
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('loading');

    await flushMicrotasks();
    fixture.detectChanges();

    expect(loader).toHaveBeenCalledTimes(3);
    expect(loader).toHaveBeenLastCalledWith('a', expect.any(AbortSignal));
    expect(fixture.componentInstance.res.status()).toBe('resolved');
    expect(fixture.nativeElement.querySelector('.comp')?.textContent).toBe('A-reloaded');
  });

  it('should abort in-flight loads, destroy active component, and be idempotent on destroy()', async () => {
    let abortSignal: AbortSignal | undefined;
    const deferred = createDeferred<Type<unknown>>();
    let res!: ComponentResourceRef<unknown>;

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      constructor() {
        res = componentResource({
          container: this.slot,
          key: signal('pending'),
          loader: (_k, s) => {
            abortSignal = s;
            return deferred.promise;
          },
        });
      }
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    expect(abortSignal?.aborted).toBe(false);
    res.destroy();
    expect(abortSignal?.aborted).toBe(true);
    expect(res.status()).toBe('idle');

    // Calling destroy again is safe and idempotent.
    expect(() => res.destroy()).not.toThrow();
  });

  it('should stay idle and skip loader execution in SSR environments', () => {
    const loader = vi.fn(async () => {
      class SsrDummy {}
      return SsrDummy;
    });

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const res = TestBed.runInInjectionContext(() =>
      componentResource({
        key: signal('hero'),
        loader,
      }),
    );

    TestBed.tick();
    expect(res.status()).toBe('idle');
    expect(res.isLoading()).toBe(false);
    expect(res.error()).toBeUndefined();
    expect(res.componentRef()).toBeUndefined();
    expect(loader).not.toHaveBeenCalled();

    expect(() => res.reload()).not.toThrow();
    expect(() => res.clearCache()).not.toThrow();
    expect(() => res.destroy()).not.toThrow();
  });

  it('should mount loadingComponent with COMPONENT_RESOURCE_LOADING during async loads and destroy it on resolve, error, idle, and destroy', async () => {
    let loadingCreated = 0;
    let loadingDestroyed = 0;

    @Component({ template: `<span class="loading">Loading {{ ctx.key }}</span>` })
    class LoadingFallbackComponent {
      readonly ctx = inject(COMPONENT_RESOURCE_LOADING);

      constructor() {
        loadingCreated++;
        inject(DestroyRef).onDestroy(() => {
          loadingDestroyed++;
        });
      }
    }

    @Component({ template: `<span class="loaded">Loaded</span>` })
    class LoadedComponent {}

    @Component({ template: `<span class="err">Failed {{ ctx.key }}</span>` })
    class ErrorFallbackComponent {
      readonly ctx = inject(COMPONENT_RESOURCE_ERROR);
    }

    const d1 = createDeferred<Type<unknown>>();
    const d2 = createDeferred<Type<unknown>>();
    const d3 = createDeferred<Type<unknown>>();
    const d4 = createDeferred<Type<unknown>>();
    const key = signal<string | null>('first');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loadingComponent: LoadingFallbackComponent,
        errorComponent: ErrorFallbackComponent,
        loader: (k) => {
          if (k === 'first') return d1.promise;
          if (k === 'second') return d2.promise;
          if (k === 'third') return d3.promise;
          return d4.promise;
        },
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    // 1. Initial load mounts loadingComponent with active key.
    expect(fixture.componentInstance.res.status()).toBe('loading');
    expect(fixture.nativeElement.querySelector('.loading')?.textContent).toBe('Loading first');
    expect(loadingCreated).toBe(1);
    expect(loadingDestroyed).toBe(0);

    // Resolve -> loadingComponent is destroyed and resolved component mounts.
    d1.resolve(LoadedComponent);
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('resolved');
    expect(fixture.nativeElement.querySelector('.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.loaded')?.textContent).toBe('Loaded');
    expect(loadingDestroyed).toBe(1);

    // 2. Switch to failing key -> loadingComponent mounts, then is destroyed before errorComponent mounts.
    key.set('second');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.loaded')).toBeNull();
    expect(fixture.nativeElement.querySelector('.loading')?.textContent).toBe('Loading second');
    expect(loadingCreated).toBe(2);

    d2.reject(new Error('load-failed'));
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('error');
    expect(fixture.nativeElement.querySelector('.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.err')?.textContent).toBe('Failed second');
    expect(loadingDestroyed).toBe(2);

    // 3. Switch to third key then to null (idle) -> loadingComponent is destroyed on idle.
    key.set('third');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.loading')?.textContent).toBe('Loading third');
    expect(loadingCreated).toBe(3);

    key.set(null);
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('idle');
    expect(fixture.nativeElement.querySelector('.loading')).toBeNull();
    expect(loadingDestroyed).toBe(3);

    // 4. Switch to fourth key then call destroy() -> loadingComponent is destroyed.
    key.set('fourth');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.loading')?.textContent).toBe('Loading fourth');
    expect(loadingCreated).toBe(4);

    fixture.componentInstance.res.destroy();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.loading')).toBeNull();
    expect(loadingDestroyed).toBe(4);
  });

  it('should mount loadingComponent on initial load when keepPreviousComponent is true, but not during subsequent switches', async () => {
    let loadingCreated = 0;

    @Component({
      selector: 'test-loading-keep',
      template: `<span class="loading">{{ ctx.key }}</span>`,
    })
    class LoadingComponent {
      readonly ctx = inject(COMPONENT_RESOURCE_LOADING);

      constructor() {
        loadingCreated++;
      }
    }

    @Component({ selector: 'test-keep-a', template: `<span class="v">A</span>` })
    class CompA {}
    @Component({ selector: 'test-keep-b', template: `<span class="v">B</span>` })
    class CompB {}

    const dA = createDeferred<Type<unknown>>();
    const dB = createDeferred<Type<unknown>>();
    const key = signal<string | null>('a');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        keepPreviousComponent: true,
        loadingComponent: LoadingComponent,
        loader: (k) => (k === 'a' ? dA.promise : dB.promise),
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    // Initial load has no activeRef -> loadingComponent mounts.
    expect(fixture.componentInstance.res.status()).toBe('loading');
    expect(fixture.nativeElement.querySelector('.loading')?.textContent).toBe('a');
    expect(loadingCreated).toBe(1);

    dA.resolve(CompA);
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('A');

    // Subsequent switch has activeRef -> keep CompA visible, do NOT mount loadingComponent.
    key.set('b');
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('loading');
    expect(fixture.nativeElement.querySelector('.loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('A');
    expect(loadingCreated).toBe(1);

    dB.resolve(CompB);
    await flushMicrotasks();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('B');
    expect(loadingCreated).toBe(1);
  });

  it('should pre-warm LRU cache with typed prefetch(key) for synchronous hits in loader and registry modes', async () => {
    @Component({ selector: 'test-pref-overview', template: `<span class="view">Overview</span>` })
    class OverviewComponent {}
    @Component({ selector: 'test-pref-settings', template: `<span class="view">Settings</span>` })
    class SettingsComponent {}

    type TabKey = 'overview' | 'settings';
    const loader = vi.fn(async (k: TabKey) =>
      k === 'overview' ? OverviewComponent : SettingsComponent,
    );
    const registryOverview = vi.fn(async () => OverviewComponent);
    const registrySettings = vi.fn(async () => SettingsComponent);
    const activeTab = signal<TabKey | null>('overview');
    const activeRegKey = signal<'overview' | 'settings' | null>('overview');

    @Component({
      template: `<ng-container #slotA></ng-container><ng-container #slotB></ng-container>`,
    })
    class HostComponent {
      readonly slotA = viewChild('slotA', { read: ViewContainerRef });
      readonly slotB = viewChild('slotB', { read: ViewContainerRef });

      readonly loaderRes = componentResource<OverviewComponent | SettingsComponent, TabKey>({
        container: this.slotA,
        key: activeTab,
        loader,
      });

      readonly registryRes = componentResource({
        container: this.slotB,
        key: activeRegKey,
        registry: {
          overview: registryOverview,
          settings: registrySettings,
        },
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(loader).toHaveBeenCalledTimes(1);
    expect(registryOverview).toHaveBeenCalledTimes(1);

    // Prefetch 'settings' in both loader and registry modes.
    await fixture.componentInstance.loaderRes.prefetch('settings');
    await fixture.componentInstance.registryRes.prefetch('settings');

    expect(loader).toHaveBeenCalledTimes(2);
    expect(registrySettings).toHaveBeenCalledTimes(1);

    // Prefetching an already-cached key resolves immediately without calling loader again.
    await fixture.componentInstance.loaderRes.prefetch('settings');
    await fixture.componentInstance.registryRes.prefetch('settings');
    expect(loader).toHaveBeenCalledTimes(2);
    expect(registrySettings).toHaveBeenCalledTimes(1);

    // Switching key hits LRU cache synchronously without entering 'loading'.
    activeTab.set('settings');
    activeRegKey.set('settings');
    fixture.detectChanges();

    expect(fixture.componentInstance.loaderRes.status()).toBe('resolved');
    expect(fixture.componentInstance.loaderRes.isLoading()).toBe(false);
    expect(fixture.componentInstance.registryRes.status()).toBe('resolved');
    expect(fixture.componentInstance.registryRes.isLoading()).toBe(false);
    expect(loader).toHaveBeenCalledTimes(2);
    expect(registrySettings).toHaveBeenCalledTimes(1);
  });

  it('should deduplicate concurrent prefetch(key) calls and share in-flight prefetch when key activates', async () => {
    @Component({ selector: 'test-dedup-a', template: `<span class="v">A</span>` })
    class CompA {}
    @Component({ selector: 'test-dedup-b', template: `<span class="v">B</span>` })
    class CompB {}

    const deferredB = createDeferred<Type<unknown>>();
    const loader = vi.fn((k: string) => (k === 'a' ? Promise.resolve(CompA) : deferredB.promise));
    const key = signal<string | null>('a');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loader,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(loader).toHaveBeenCalledTimes(1);

    // Call prefetch('b') twice concurrently -> only one loader call.
    const p1 = fixture.componentInstance.res.prefetch('b');
    const p2 = fixture.componentInstance.res.prefetch('b');
    expect(p1).toBe(p2);
    expect(loader).toHaveBeenCalledTimes(2);

    // Activate 'b' while prefetch is still in flight -> reuses the in-flight promise.
    key.set('b');
    fixture.detectChanges();
    expect(fixture.componentInstance.res.status()).toBe('loading');
    expect(loader).toHaveBeenCalledTimes(2);

    // Resolve the shared promise -> mounts cleanly and caches 'b'.
    deferredB.resolve(CompB);
    await p1;
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('resolved');
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('B');
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('should swallow prefetch errors without mutating status, error, or mounted component', async () => {
    @Component({ selector: 'test-pref-ok', template: `<span class="v">OK</span>` })
    class OkComponent {}

    const loader = vi.fn((k: string) => {
      if (k === 'ok') return Promise.resolve(OkComponent);
      if (k === 'sync-throw') {
        throw new Error('sync-prefetch-boom');
      }
      return Promise.reject(new Error('async-prefetch-boom'));
    });
    const key = signal<string | null>('ok');

    @Component({ template: `<ng-container #slot></ng-container>` })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key,
        loader,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    await flushMicrotasks();
    fixture.detectChanges();

    const activeRefBefore = fixture.componentInstance.res.componentRef();
    expect(fixture.componentInstance.res.status()).toBe('resolved');

    await expect(fixture.componentInstance.res.prefetch('async-fail')).resolves.toBeUndefined();
    await expect(fixture.componentInstance.res.prefetch('sync-throw')).resolves.toBeUndefined();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(fixture.componentInstance.res.status()).toBe('resolved');
    expect(fixture.componentInstance.res.error()).toBeUndefined();
    expect(fixture.componentInstance.res.componentRef()).toBe(activeRefBefore);
    expect(fixture.nativeElement.querySelector('.v')?.textContent).toBe('OK');
  });

  it('should abort all in-flight prefetches on clearCache() and destroy(), and no-op when cacheSize is 0 or destroyed', async () => {
    const signals = new Map<string, AbortSignal>();
    const deferreds = new Map<string, ReturnType<typeof createDeferred<Type<unknown>>>>();
    const loader = vi.fn((k: string, abortSignal: AbortSignal) => {
      signals.set(k, abortSignal);
      const d = createDeferred<Type<unknown>>();
      deferreds.set(k, d);
      return d.promise;
    });

    @Component({
      template: `<ng-container #slot></ng-container><ng-container #slotZero></ng-container>`,
    })
    class HostComponent {
      readonly slot = viewChild('slot', { read: ViewContainerRef });
      readonly slotZero = viewChild('slotZero', { read: ViewContainerRef });
      readonly res = componentResource({
        container: this.slot,
        key: signal<string | null>(null),
        loader,
      });
      readonly noCacheRes = componentResource({
        container: this.slotZero,
        key: signal<string | null>(null),
        cacheSize: 0,
        loader,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    // cacheSize: 0 -> prefetch resolves immediately without invoking loader.
    await fixture.componentInstance.noCacheRes.prefetch('zero');
    expect(loader).not.toHaveBeenCalled();

    // Start two prefetches and call clearCache() -> both AbortControllers are aborted.
    void fixture.componentInstance.res.prefetch('p1');
    void fixture.componentInstance.res.prefetch('p2');
    expect(signals.get('p1')?.aborted).toBe(false);
    expect(signals.get('p2')?.aborted).toBe(false);

    fixture.componentInstance.res.clearCache();
    expect(signals.get('p1')?.aborted).toBe(true);
    expect(signals.get('p2')?.aborted).toBe(true);

    // Start another prefetch and call destroy() -> AbortController is aborted.
    void fixture.componentInstance.res.prefetch('p3');
    expect(signals.get('p3')?.aborted).toBe(false);

    fixture.componentInstance.res.destroy();
    expect(signals.get('p3')?.aborted).toBe(true);

    // Calling prefetch after destroy() is a no-op.
    const callsBefore = loader.mock.calls.length;
    await fixture.componentInstance.res.prefetch('p4');
    expect(loader).toHaveBeenCalledTimes(callsBefore);
  });

  it('should return a resolved no-op promise for prefetch(key) in SSR environments', async () => {
    const loader = vi.fn(async () => {
      class SsrPrefetchDummy {}
      return SsrPrefetchDummy;
    });

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const res = TestBed.runInInjectionContext(() =>
      componentResource({
        key: signal<'hero' | 'footer'>('hero'),
        loader,
      }),
    );

    await expect(res.prefetch('footer')).resolves.toBeUndefined();
    expect(loader).not.toHaveBeenCalled();
  });
});
