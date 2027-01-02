import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { type Subscription, take } from 'rxjs';
import { createWorkerTransport } from '@angular-helpers/worker-http/transport';
import type { WorkerTransport } from '@angular-helpers/worker-http/transport';
import type { SerializableResponse } from '@angular-helpers/worker-http/backend';
import { CPU_BURN_DURATION_MS, FETCH_COMPARE_URL, HTTP_API_WORKER_URL } from '../shared/samples';
import type { FetchTimingResult } from '../shared/models';
import {
  type CpuBurnHandle,
  type DroppedFrameMonitor,
  startCpuBurn,
  startDroppedFrameMonitor,
} from '../shared/utils';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-vs-httpclient-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective, DemoCardComponent, DemoStatusBannerComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card col-span-full animate-in fade-in duration-300">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <button
          type="button"
          (click)="fetch('http-client')"
          [disabled]="status() === 'running'"
          class="btn btn-secondary border border-border-control-primary text-primary hover:bg-primary/10"
        >
          @if (status() === 'running') {
            <span class="spinner w-4 h-4 mr-2"></span>
          }
          Fetch with HttpClient
        </button>
        <button
          type="button"
          (click)="fetch('worker-http')"
          [disabled]="status() === 'running'"
          class="btn btn-primary"
        >
          @if (status() === 'running') {
            <span class="spinner w-4 h-4 mr-2"></span>
          }
          Fetch with WorkerHttpClient
        </button>
      </div>

      @if (error(); as errorMessage) {
        <app-demo-status-banner
          class="mb-6"
          tone="error"
          title="Request failed"
          [message]="errorMessage"
          retryLabel="Retry"
          [retryDisabled]="status() === 'running'"
          [dismissible]="true"
          testId="worker-vs-httpclient-error-banner"
          (retry)="retry()"
          (dismiss)="dismissError()"
        />
      }

      @if (results().length > 0) {
        <div
          appScrollableRegion="Worker vs HttpClient timing results table"
          class="overflow-x-auto bg-base-100/55 rounded-2xl border border-border-subtle shadow-inner"
        >
          <table class="table w-full border-collapse text-left">
            <caption class="sr-only">
              Worker vs HttpClient timing results
            </caption>
            <thead>
              <tr
                class="border-b border-border text-base-content/60 text-xs font-black uppercase tracking-wider bg-base-100/70"
              >
                <th scope="col" class="p-4">Transport</th>
                <th scope="col" class="p-4 text-right">Status</th>
                <th scope="col" class="p-4 text-right">Items</th>
                <th scope="col" class="p-4 text-right">Wall time (ms)</th>
                <th scope="col" class="p-4 text-right">Dropped frames</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border-subtle font-semibold text-sm">
              @for (row of results(); track $index) {
                <tr class="hover:bg-base-content/5 transition-colors">
                  <th scope="row" class="p-4 text-left">
                    <span
                      class="badge badge-sm font-black tracking-wide"
                      [class.badge-secondary]="row.transport === 'http-client'"
                      [class.badge-success]="row.transport === 'worker-http'"
                    >
                      {{ row.transport }}
                    </span>
                  </th>
                  <td class="p-4 text-right font-mono text-xs text-base-content/80">
                    {{ row.status }}
                  </td>
                  <td class="p-4 text-right font-mono text-xs text-base-content/80">
                    {{ row.itemCount }}
                  </td>
                  <td class="p-4 text-right font-mono text-xs text-accent">{{ row.elapsedMs }}</td>
                  <td
                    class="p-4 text-right font-mono text-xs font-black"
                    [class.text-error]="row.droppedFrames > 5"
                    [class.text-warning]="row.droppedFrames > 0 && row.droppedFrames <= 5"
                    [class.text-success]="row.droppedFrames === 0"
                  >
                    {{ row.droppedFrames }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class WorkerVsHttpClientCardComponent implements OnDestroy {
  protected readonly demo = WORKER_HTTP_SNIPPETS.workerVsHttpClient;
  private readonly http = inject(HttpClient);
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly url = FETCH_COMPARE_URL;
  protected readonly status = signal<'idle' | 'running' | 'done'>('idle');
  protected readonly results = signal<readonly FetchTimingResult[]>([]);
  protected readonly error = signal<string | null>(null);

  private transport: WorkerTransport<unknown, SerializableResponse> | null = null;
  private activeSub: Subscription | null = null;
  private activeDropMonitor: DroppedFrameMonitor | null = null;
  private activeBurnHandle: CpuBurnHandle | null = null;
  private activeResolve: (() => void) | null = null;
  private lastTransport: 'http-client' | 'worker-http' | null = null;
  private destroyed = false;

  fetch(transport: 'http-client' | 'worker-http'): Promise<void> {
    if (this.destroyed) {
      return Promise.resolve();
    }

    this.teardownActiveRun();
    this.lastTransport = transport;
    this.status.set('running');
    this.error.set(null);

    const dropMonitor = startDroppedFrameMonitor();
    const burnHandle = startCpuBurn(CPU_BURN_DURATION_MS);
    this.activeDropMonitor = dropMonitor;
    this.activeBurnHandle = burnHandle;
    const start = performance.now();

    return new Promise<void>((resolve) => {
      let settled = false;
      let sub: Subscription | null = null;

      const resolveOnce = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        resolve();
      };

      const finish = (
        status: number | 'error',
        itemCount: number,
        errorMessage: string | null,
      ): void => {
        if (settled) {
          return;
        }
        settled = true;

        if (this.activeResolve === resolveOnce) {
          this.activeResolve = null;
        }
        if (this.activeSub === sub) {
          this.activeSub = null;
        }
        if (this.activeBurnHandle === burnHandle) {
          this.activeBurnHandle = null;
        }
        if (this.activeDropMonitor === dropMonitor) {
          this.activeDropMonitor = null;
        }

        burnHandle.stop();
        const droppedFrames = dropMonitor.stop();

        if (this.destroyed) {
          resolve();
          return;
        }

        const elapsedMs = Math.round(performance.now() - start);
        const result: FetchTimingResult = {
          transport,
          status,
          elapsedMs,
          droppedFrames,
          itemCount,
        };

        this.results.update((prev) => [result, ...prev].slice(0, 6));
        this.status.set('done');

        if (errorMessage !== null) {
          this.error.set(errorMessage);
          this.log.log('Compare', `${transport} error: ${errorMessage}`, 'error');
        } else {
          this.error.set(null);
        }

        this.log.log(
          'Compare',
          `${transport} → ${status} in ${elapsedMs}ms, ${droppedFrames} dropped frame(s)`,
          status === 'error' ? 'error' : 'success',
        );
        resolve();
      };

      this.activeResolve = resolveOnce;

      try {
        if (transport === 'http-client') {
          sub = this.http
            .get<unknown[]>(FETCH_COMPARE_URL)
            .pipe(take(1))
            .subscribe({
              next: (data) => {
                const itemCount = Array.isArray(data) ? data.length : 0;
                finish(200, itemCount, null);
              },
              error: (err: unknown) => {
                const message = extractErrorMessage(err, `${transport} request failed.`);
                finish('error', 0, message);
              },
              complete: () => {
                if (!settled) {
                  finish('error', 0, `${transport} request completed without a response.`);
                }
              },
            });
        } else {
          if (!this.transport) {
            this.transport = createWorkerTransport({
              workerUrl: HTTP_API_WORKER_URL,
              maxInstances: 1,
              initMessage: { type: 'init-interceptors', specs: [] },
            });
          }
          sub = this.transport
            .execute({
              method: 'GET',
              url: FETCH_COMPARE_URL,
              headers: {},
              params: {},
              body: null,
              responseType: 'json',
              withCredentials: false,
              context: {},
            })
            .pipe(take(1))
            .subscribe({
              next: (response) => {
                const body = response.body;
                const itemCount = Array.isArray(body) ? body.length : 0;
                finish(response.status, itemCount, null);
              },
              error: (err: unknown) => {
                const message = extractErrorMessage(err, `${transport} request failed.`);
                finish('error', 0, message);
              },
              complete: () => {
                if (!settled) {
                  finish('error', 0, `${transport} request completed without a response.`);
                }
              },
            });
        }

        if (!settled) {
          this.activeSub = sub;
        }
      } catch (err: unknown) {
        const message = extractErrorMessage(err, `${transport} request failed.`);
        finish('error', 0, message);
      }
    });
  }

  retry(): Promise<void> {
    if (!this.lastTransport) {
      return Promise.resolve();
    }
    return this.fetch(this.lastTransport);
  }

  dismissError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.teardownActiveRun();
    this.transport?.terminate();
  }

  private teardownActiveRun(): void {
    this.activeBurnHandle?.stop();
    this.activeBurnHandle = null;

    this.activeDropMonitor?.stop();
    this.activeDropMonitor = null;

    this.activeSub?.unsubscribe();
    this.activeSub = null;

    const resolve = this.activeResolve;
    this.activeResolve = null;
    resolve?.();
  }
}
