import {
  ChangeDetectionStrategy,
  Component,
  type ComponentRef,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import {
  COMPONENT_RESOURCE_ERROR,
  componentResource,
  debouncedSignal,
} from '@angular-helpers/core';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { CORE_SNIPPETS } from '../core.snippets';

type DashboardWidgetKey = 'metrics' | 'activity' | 'alerts';

@Component({
  selector: 'app-demo-metrics-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-2">
      <div class="flex items-center justify-between">
        <span class="font-bold text-primary text-sm">{{ title() }}</span>
        <span class="badge badge-primary badge-sm">Metrics</span>
      </div>
      <div class="grid grid-cols-3 gap-2 text-center">
        <div class="rounded-lg bg-base-100 p-2 border border-base-content/10">
          <div class="text-lg font-black text-base-content">99.9%</div>
          <div class="text-[10px] text-text-muted uppercase font-bold">Uptime</div>
        </div>
        <div class="rounded-lg bg-base-100 p-2 border border-base-content/10">
          <div class="text-lg font-black text-base-content">42ms</div>
          <div class="text-[10px] text-text-muted uppercase font-bold">Latency</div>
        </div>
        <div class="rounded-lg bg-base-100 p-2 border border-base-content/10">
          <div class="text-lg font-black text-base-content">{{ threshold() }}%</div>
          <div class="text-[10px] text-text-muted uppercase font-bold">Target</div>
        </div>
      </div>
    </div>
  `,
})
class MetricsPanelWidget {
  readonly title = input.required<string>();
  readonly threshold = input<number>(85);
}

@Component({
  selector: 'app-demo-activity-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rounded-xl border border-secondary/20 bg-secondary/5 p-4 space-y-2">
      <div class="flex items-center justify-between">
        <span class="font-bold text-secondary text-sm">{{ title() }}</span>
        <span class="badge badge-secondary badge-sm">Activity</span>
      </div>
      <ul class="space-y-1 text-xs text-base-content/80">
        <li>• Cache hit on route <code>/metrics</code> (sync mount)</li>
        <li>
          • Bound query: <strong>{{ query() || '(empty)' }}</strong>
        </li>
        <li>• Reactive inputs updated without remounting</li>
      </ul>
    </div>
  `,
})
class ActivityPanelWidget {
  readonly title = input.required<string>();
  readonly query = input<string>('');
}

@Component({
  selector: 'app-demo-alerts-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rounded-xl border border-accent/20 bg-accent/5 p-4 space-y-2">
      <div class="flex items-center justify-between">
        <span class="font-bold text-accent text-sm">{{ title() }}</span>
        <span class="badge badge-accent badge-sm">Alerts</span>
      </div>
      <p class="text-xs text-base-content/80">
        Monitoring severity level <strong>{{ severity() }}</strong> across active nodes.
      </p>
    </div>
  `,
})
class AlertsPanelWidget {
  readonly title = input.required<string>();
  readonly severity = input<'low' | 'high'>('low');
}

@Component({
  selector: 'app-demo-widget-load-error',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      role="alert"
      class="rounded-xl border border-error/30 bg-error/10 p-4 flex items-center justify-between gap-3"
    >
      <div class="space-y-0.5">
        <div class="text-sm font-bold text-error">Failed to load "{{ ctx.key }}"</div>
        <div class="text-xs text-base-content/80">{{ message }}</div>
      </div>
      <button
        type="button"
        class="btn btn-xs btn-error btn-outline"
        data-testid="core-component-resource-retry"
        (click)="ctx.retry()"
      >
        Retry
      </button>
    </div>
  `,
})
class WidgetLoadErrorComponent {
  readonly ctx = inject(COMPONENT_RESOURCE_ERROR);
  readonly message = this.ctx.error instanceof Error ? this.ctx.error.message : 'Unexpected error';
}

@Component({
  selector: 'app-core-component-resource-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  template: `
    <app-demo-card [demo]="snippet" data-testid="core-component-resource-card">
      <ng-container demo-badges>
        <span class="badge badge-sm badge-warning font-mono">NEXT</span>
      </ng-container>
      <div class="space-y-4">
        <div class="flex flex-wrap items-center gap-2">
          @for (item of widgetKeys; track item.key) {
            <button
              type="button"
              class="btn btn-xs"
              [class.btn-primary]="activeKey() === item.key"
              [class.btn-outline]="activeKey() !== item.key"
              [attr.data-testid]="'core-widget-btn-' + item.key"
              (click)="selectKey(item.key)"
            >
              {{ item.label }}
            </button>
          }
          <button
            type="button"
            class="btn btn-xs"
            [class.btn-neutral]="activeKey() === null"
            [class.btn-outline]="activeKey() !== null"
            (click)="selectKey(null)"
          >
            None
          </button>

          <div class="divider divider-horizontal mx-1 hidden sm:flex"></div>

          <label class="label cursor-pointer gap-2 py-0">
            <input
              type="checkbox"
              class="checkbox checkbox-xs checkbox-error"
              [checked]="simulateFailure()"
              (change)="toggleSimulateFailure($event)"
            />
            <span class="label-text text-xs font-semibold">Simulate Error</span>
          </label>

          <button
            type="button"
            class="btn btn-xs btn-ghost ml-auto"
            (click)="resource.clearCache()"
          >
            Clear Cache
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="flex flex-col gap-1">
            <span class="text-xs font-semibold text-text-muted">Reactive Input (title)</span>
            <input
              type="text"
              class="input input-bordered input-sm w-full"
              data-testid="core-widget-title-input"
              [value]="widgetTitle()"
              (input)="onTitleInput($event)"
            />
          </label>

          <div class="flex flex-wrap items-end gap-2 pb-1">
            <span
              class="badge badge-sm font-mono"
              [class.badge-success]="resource.status() === 'resolved'"
              [class.badge-warning]="resource.status() === 'loading'"
              [class.badge-error]="resource.status() === 'error'"
              [class.badge-ghost]="resource.status() === 'idle'"
              data-testid="core-component-resource-status"
            >
              status: {{ resource.status() }}
            </span>
            <span
              class="badge badge-sm badge-outline font-mono"
              data-testid="core-component-resource-mounts"
            >
              mounts: {{ mountCount() }}
            </span>
            <span class="badge badge-sm badge-outline font-mono">LRU: 2</span>
          </div>
        </div>

        <div class="min-h-[104px] rounded-xl border border-dashed border-base-content/15 p-3">
          @if (activeKey() === null) {
            <p class="text-xs text-text-muted text-center py-6">
              Select a widget key above to lazy-load it via <code>componentResource()</code>.
            </p>
          }
          <ng-container #slot></ng-container>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class CoreComponentResourceWidgetComponent {
  protected readonly snippet = CORE_SNIPPETS.componentResource;
  protected readonly widgetKeys: Array<{ key: DashboardWidgetKey; label: string }> = [
    { key: 'metrics', label: 'Metrics' },
    { key: 'activity', label: 'Activity' },
    { key: 'alerts', label: 'Alerts' },
  ];

  readonly slot = viewChild('slot', { read: ViewContainerRef });
  readonly activeKey = signal<DashboardWidgetKey | null>('metrics');
  readonly widgetTitle = signal('Live Service Overview');
  readonly debouncedTitle = debouncedSignal(this.widgetTitle, 120);
  readonly simulateFailure = signal(false);
  readonly mountCount = signal(0);
  private lastTrackedRef: ComponentRef<unknown> | undefined;

  readonly resource = componentResource({
    container: this.slot,
    key: this.activeKey,
    cacheSize: 2,
    errorComponent: WidgetLoadErrorComponent,
    registry: {
      metrics: async () => {
        if (this.simulateFailure()) {
          throw new Error('Simulated chunk load error (toggle off and click Retry)');
        }
        return MetricsPanelWidget;
      },
      activity: async () => {
        if (this.simulateFailure()) {
          throw new Error('Simulated chunk load error (toggle off and click Retry)');
        }
        return ActivityPanelWidget;
      },
      alerts: async () => {
        if (this.simulateFailure()) {
          throw new Error('Simulated chunk load error (toggle off and click Retry)');
        }
        return AlertsPanelWidget;
      },
    },
    bindings: {
      metrics: {
        inputs: {
          title: () => this.widgetTitle(),
          threshold: () => 92,
        },
      },
      activity: {
        inputs: {
          title: () => this.widgetTitle(),
          query: () => this.debouncedTitle(),
        },
      },
      alerts: {
        inputs: {
          title: () => this.widgetTitle(),
          severity: () => 'high',
        },
      },
    },
  });

  constructor() {
    effect(() => {
      const ref = this.resource.componentRef();
      if (!ref) {
        this.lastTrackedRef = undefined;
        return;
      }
      if (ref !== this.lastTrackedRef) {
        this.lastTrackedRef = ref;
        untracked(() => this.mountCount.update((count) => count + 1));
      }
    });
  }

  selectKey(key: DashboardWidgetKey | null): void {
    this.activeKey.set(key);
  }

  toggleSimulateFailure(event: Event): void {
    this.simulateFailure.set((event.target as HTMLInputElement).checked);
  }

  onTitleInput(event: Event): void {
    this.widgetTitle.set((event.target as HTMLInputElement).value);
  }
}
