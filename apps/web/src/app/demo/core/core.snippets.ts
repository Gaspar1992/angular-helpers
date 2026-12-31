import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/core';

export const CORE_SNIPPETS = {
  signalOperators: {
    id: 'core-signal-operators',
    title: 'debouncedSignal() & previousSignal()',
    icon: '⚡',
    description:
      'Type rapidly or click presets to compare raw signal updates against debounced output and the previous emitted value.',
    packageName: PKG,
    docsRoute: '/docs/core/debounced-signal',
    sourcePath: 'libs/core/src/fns/debounced-signal.ts',
    tsCode: `import { Component, signal } from '@angular/core';
import { debouncedSignal, previousSignal } from '@angular-helpers/core';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly query = signal('signals');
  readonly delayMs = signal(300);
  readonly debouncedQuery = debouncedSignal(this.query, this.delayMs);
  readonly previousQuery = previousSignal(this.query, { initialValue: '(initial)' });

  onInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }
}`,
    htmlCode: `<input [value]="query()" (input)="onInput($event)" placeholder="Type a search term..." />
<p>Raw: {{ query() || '(empty)' }}</p>
<p>Debounced: {{ debouncedQuery() || '(empty)' }}</p>
<p>Previous: {{ previousQuery() || '(initial)' }}</p>`,
  },
  platformDetection: {
    id: 'core-platform-detection',
    title: 'injectPlatform() & DI Tokens',
    icon: '🧭',
    description:
      'Resolves browser globals safely across SSR prerendering and client hydration without touching bare globals.',
    packageName: PKG,
    docsRoute: '/docs/core/inject-platform',
    sourcePath: 'libs/core/src/utils/platform.ts',
    tsCode: `import { Component, computed } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly platform = injectPlatform();

  readonly viewportSummary = computed(() => {
    const win = this.platform.window;
    return win ? \`\${win.innerWidth} x \${win.innerHeight}px\` : 'SSR (no viewport)';
  });
}`,
    htmlCode: `<p>Environment: {{ platform.isBrowser ? 'Browser' : 'Server (SSR)' }}</p>
<p>WINDOW token: {{ platform.window ? 'Resolved' : 'null (SSR safe)' }}</p>
<p>DOCUMENT token: {{ platform.document ? 'Resolved' : 'null (SSR safe)' }}</p>
<p>Viewport: {{ viewportSummary() }}</p>`,
  },
  workerPool: {
    id: 'core-worker-pool',
    title: 'WorkerPool Task Queue & Concurrency',
    icon: '⚙️',
    description:
      'Dispatch queued tasks through WorkerPool.execute() with automatic SSR / fallback execution and deterministic completion tracking.',
    packageName: PKG,
    docsRoute: '/docs/core/worker-pool',
    sourcePath: 'libs/core/src/workers/worker-pool.ts',
    tsCode: `import { Component, DestroyRef, inject, signal } from '@angular/core';
import { WorkerPool } from '@angular-helpers/core';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly destroyRef = inject(DestroyRef);
  readonly result = signal<string>('Idle');

  private readonly pool = new WorkerPool({
    lazy: true,
    workerFactory: () => {
      throw new Error('Fallback executor demo');
    },
    fallbackExecutor: async (_type: string, data: unknown) => {
      const limit = Number(data) || 1000;
      let count = 0;
      for (let n = 2; n <= limit; n++) {
        let prime = true;
        for (let d = 2; d * d <= n; d++) {
          if (n % d === 0) {
            prime = false;
            break;
          }
        }
        if (prime) count++;
      }
      return count;
    },
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.pool.terminate());
  }

  async runBatch(): Promise<void> {
    this.result.set('Running...');
    const counts = await Promise.all([
      this.pool.execute<number>('prime-count', 1000),
      this.pool.execute<number>('prime-count', 2000),
    ]);
    this.result.set(\`Completed: \${counts.join(', ')} primes\`);
  }
}`,
    htmlCode: `<button (click)="runBatch()">Run Concurrent Tasks</button>
<p>{{ result() }}</p>`,
  },
  componentResource: {
    id: 'core-component-resource',
    title: 'componentResource() Dynamic Widget Dashboard',
    icon: '🧩',
    description:
      'Lazy-loads heterogeneous dashboard widgets with typed registry bindings, LRU Type<T> caching, AbortSignal cancellation, and errorComponent fallback via COMPONENT_RESOURCE_ERROR.',
    packageName: PKG,
    releaseChannel: 'unpublished',
    docsRoute: '/docs/core/component-resource',
    sourcePath: 'libs/core/src/fns/component-resource.ts',
    tsCode: `import { Component, input, signal, viewChild, ViewContainerRef } from '@angular/core';
import { componentResource } from '@angular-helpers/core';

@Component({ selector: 'app-metrics', template: '<p>Metrics: {{ title() }}</p>' })
class MetricsComponent {
  readonly title = input('');
}

@Component({ selector: 'app-alerts', template: '<p>Alerts: {{ title() }}</p>' })
class AlertsComponent {
  readonly title = input('');
}

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  readonly slot = viewChild('slot', { read: ViewContainerRef });
  readonly activeKey = signal<'metrics' | 'alerts' | null>('metrics');
  readonly title = signal('Live Overview');

  readonly widget = componentResource({
    container: this.slot,
    key: this.activeKey,
    cacheSize: 2,
    registry: {
      metrics: () => Promise.resolve(MetricsComponent),
      alerts: () => Promise.resolve(AlertsComponent),
    },
    bindings: {
      metrics: { inputs: { title: () => this.title() } },
      alerts: { inputs: { title: () => this.title() } },
    },
  });
}`,
    htmlCode: `<button (click)="activeKey.set('metrics')">Metrics</button>
<button (click)="activeKey.set('alerts')">Alerts</button>
<span>{{ widget.status() }}</span>
<ng-container #slot></ng-container>`,
  },
} satisfies Record<string, DemoCardConfig>;
