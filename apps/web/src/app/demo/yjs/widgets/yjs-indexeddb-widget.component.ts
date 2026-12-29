import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  signal,
} from '@angular/core';
import { YjsDocService } from '@angular-helpers/yjs';
import { injectYjsIndexeddb } from '@angular-helpers/yjs/indexeddb';
import { createAsyncAction } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { YJS_SNIPPETS } from '../yjs.snippets';

export const YJS_HYDRATION_TIMEOUT_MS = new InjectionToken<number>('YJS_HYDRATION_TIMEOUT_MS', {
  factory: () => 4000,
});

type HydrationStatus = 'hydrated' | 'hydrating' | 'unsupported' | 'timeout' | 'cleared';

@Component({
  selector: 'app-yjs-indexeddb-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo">
      <div class="space-y-3">
        <div class="flex items-center justify-between text-xs pt-2">
          <span class="text-base-content/70">Hydration Status:</span>
          <span
            class="badge badge-sm gap-1"
            data-testid="yjs-hydration-badge"
            [class.badge-success]="hydrationStatus() === 'hydrated'"
            [class.badge-warning]="
              hydrationStatus() === 'hydrating' || hydrationStatus() === 'timeout'
            "
            [class.badge-ghost]="hydrationStatus() === 'unsupported'"
            [class.badge-info]="hydrationStatus() === 'cleared'"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-current"></span>
            {{ hydrationBadgeLabel() }}
          </span>
        </div>

        @if (hydrationStatus() === 'unsupported') {
          <app-demo-status-banner
            tone="warning"
            title="Offline storage unavailable"
            message="IndexedDB is not supported in this environment. Document edits stay in memory for this session."
            testId="yjs-hydration-banner"
          />
        } @else if (hydrationStatus() === 'timeout') {
          <app-demo-status-banner
            tone="warning"
            title="Hydration timed out"
            message="IndexedDB did not respond in time (storage may be blocked or restricted). Continuing with in-memory state."
            testId="yjs-hydration-banner"
          />
        }

        <button
          type="button"
          class="btn btn-xs btn-outline btn-error w-full font-mono mt-1"
          data-testid="yjs-clear-cache-btn"
          [disabled]="clearCacheAction.isPending() || !dbRef.isSupported"
          (click)="clearIndexeddbCache()"
        >
          @if (clearCacheAction.isPending()) {
            <span
              class="loading loading-spinner loading-xs motion-reduce:animate-none"
              aria-hidden="true"
            ></span>
            Clearing Cache...
          } @else {
            Clear IndexedDB Cache
          }
        </button>

        @if (clearCacheAction.isError() && clearCacheAction.error(); as clearErr) {
          <app-demo-status-banner
            tone="error"
            title="Cache clear failed"
            [message]="clearErr"
            [dismissible]="true"
            retryLabel="Retry"
            [retryDisabled]="clearCacheAction.isPending()"
            testId="yjs-clear-error-banner"
            (retry)="clearIndexeddbCache()"
            (dismiss)="clearCacheAction.reset()"
          />
        } @else if (clearCacheAction.isSuccess()) {
          <app-demo-status-banner
            tone="success"
            message="IndexedDB cache cleared."
            [dismissible]="true"
            testId="yjs-clear-success-banner"
            (dismiss)="clearCacheAction.reset()"
          />
        }
      </div>
    </app-demo-card>
  `,
})
export class YjsIndexeddbWidgetComponent {
  protected readonly demo = YJS_SNIPPETS.indexeddbPersistence;

  private readonly yjs = inject(YjsDocService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hydrationTimeoutMs = inject(YJS_HYDRATION_TIMEOUT_MS);

  readonly dbRef = injectYjsIndexeddb('angular_helpers_yjs_demo', this.yjs.doc);
  readonly clearCacheAction = createAsyncAction<void>();
  readonly hydrationTimedOut = signal(false);

  readonly hydrationStatus = computed<HydrationStatus>(() => {
    if (!this.dbRef.isSupported) {
      return 'unsupported';
    }
    if (this.dbRef.isHydrated()) {
      return 'hydrated';
    }
    if (this.clearCacheAction.isSuccess()) {
      return 'cleared';
    }
    if (this.hydrationTimedOut()) {
      return 'timeout';
    }
    return 'hydrating';
  });

  readonly hydrationBadgeLabel = computed(() => {
    switch (this.hydrationStatus()) {
      case 'hydrated':
        return 'Hydrated from IDB';
      case 'unsupported':
        return 'IndexedDB Unavailable';
      case 'timeout':
        return 'Hydration Timed Out';
      case 'cleared':
        return 'Cache Cleared';
      case 'hydrating':
        return 'Hydrating...';
    }
  });

  readonly hydrationSettled = computed(() => this.hydrationStatus() !== 'hydrating');

  constructor() {
    let hydrationTimer: ReturnType<typeof setTimeout> | null = null;

    if (this.dbRef.isSupported && !this.dbRef.isHydrated()) {
      hydrationTimer = setTimeout(() => {
        if (!this.dbRef.isHydrated()) {
          this.hydrationTimedOut.set(true);
        }
      }, this.hydrationTimeoutMs);
    }

    effect(() => {
      if (this.dbRef.isHydrated() && hydrationTimer !== null) {
        clearTimeout(hydrationTimer);
        hydrationTimer = null;
      }
    });

    this.destroyRef.onDestroy(() => {
      if (hydrationTimer !== null) {
        clearTimeout(hydrationTimer);
        hydrationTimer = null;
      }
    });
  }

  protected async clearIndexeddbCache(): Promise<void> {
    if (!this.dbRef.isSupported || this.clearCacheAction.isPending()) {
      return;
    }
    await this.clearCacheAction.run(async () => {
      await this.dbRef.clearData();
    });
  }
}
