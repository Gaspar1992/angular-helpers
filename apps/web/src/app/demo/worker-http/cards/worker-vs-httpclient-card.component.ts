import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { createWorkerTransport } from '@angular-helpers/worker-http/transport';
import type { WorkerTransport } from '@angular-helpers/worker-http/transport';
import type { SerializableResponse } from '@angular-helpers/worker-http/backend';
import { CPU_BURN_DURATION_MS, FETCH_COMPARE_URL, HTTP_API_WORKER_URL } from '../shared/samples';
import type { FetchTimingResult } from '../shared/models';
import { startCpuBurn, startDroppedFrameMonitor } from '../shared/utils';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-vs-httpclient-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ScrollableRegionDirective, DemoCardComponent],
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
  private transport: WorkerTransport<unknown, SerializableResponse> | null = null;

  async fetch(transport: 'http-client' | 'worker-http'): Promise<void> {
    this.status.set('running');

    const dropMonitor = startDroppedFrameMonitor();
    const burnHandle = startCpuBurn(CPU_BURN_DURATION_MS);
    const start = performance.now();
    let status: number | 'error' = 'error';
    let itemCount = 0;

    try {
      if (transport === 'http-client') {
        const data = await firstValueFrom(this.http.get<unknown[]>(FETCH_COMPARE_URL));
        status = 200;
        itemCount = Array.isArray(data) ? data.length : 0;
      } else {
        if (!this.transport) {
          this.transport = createWorkerTransport({
            workerUrl: HTTP_API_WORKER_URL,
            maxInstances: 1,
            initMessage: { type: 'init-interceptors', specs: [] },
          });
        }
        const response = await firstValueFrom(
          this.transport.execute({
            method: 'GET',
            url: FETCH_COMPARE_URL,
            headers: {},
            params: {},
            body: null,
            responseType: 'json',
            withCredentials: false,
            context: {},
          }),
        );
        status = response.status;
        const body = response.body;
        itemCount = Array.isArray(body) ? body.length : 0;
      }
    } catch (err) {
      this.log.log('Compare', `${transport} error: ${err}`, 'error');
    } finally {
      burnHandle.stop();
    }

    const elapsedMs = Math.round(performance.now() - start);
    const droppedFrames = dropMonitor.stop();
    const result: FetchTimingResult = { transport, status, elapsedMs, droppedFrames, itemCount };

    this.results.update((prev) => [result, ...prev].slice(0, 6));
    this.status.set('done');
    this.log.log(
      'Compare',
      `${transport} → ${status} in ${elapsedMs}ms, ${droppedFrames} dropped frame(s)`,
      status === 'error' ? 'error' : 'success',
    );
  }

  ngOnDestroy(): void {
    this.transport?.terminate();
  }
}
