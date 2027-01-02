import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import { createWorkerTransport } from '@angular-helpers/worker-http/transport';
import type { WorkerTransport } from '@angular-helpers/worker-http/transport';
import { matchWorkerRoute } from '@angular-helpers/worker-http/backend';
import type { SerializableResponse } from '@angular-helpers/worker-http/backend';
import { DEMO_ROUTES, HTTP_API_WORKER_URL, ROUTING_TEST_URLS } from '../shared/samples';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';
import { ScrollableRegionDirective } from '../../../shared/directives/scrollable-region.directive';

@Component({
  selector: 'app-worker-http-backend-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent, ScrollableRegionDirective],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card col-span-full">
      <ng-container demo-badges>
        <span class="badge badge-success font-black">v0.3.0+</span>
      </ng-container>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-4">
        <div class="flex flex-col">
          <p class="text-[9px] font-black uppercase tracking-widest text-primary mb-4">
            Live HTTP Call via Worker
          </p>
          <div class="flex flex-wrap gap-3 mb-6">
            <button
              type="button"
              (click)="fetch('https://jsonplaceholder.typicode.com/todos/1')"
              [disabled]="status() === 'running'"
              class="btn btn-primary"
            >
              @if (status() === 'running') {
                <span class="spinner w-4 h-4 mr-2"></span>
              }
              GET /todos/1
            </button>
            <button
              type="button"
              (click)="fetch('https://jsonplaceholder.typicode.com/users/1')"
              [disabled]="status() === 'running'"
              class="btn btn-secondary border border-border-control-success text-success hover:bg-success/10"
            >
              GET /users/1
            </button>
          </div>
          @if (error(); as errorMessage) {
            <app-demo-status-banner
              class="mt-auto"
              tone="error"
              title="Request failed"
              [message]="errorMessage"
              retryLabel="Retry"
              [retryDisabled]="status() === 'running'"
              [dismissible]="true"
              testId="backend-error-banner"
              (retry)="retry()"
              (dismiss)="dismissError()"
            />
          } @else if (result()) {
            <div
              class="mono-block overflow-auto max-h-60 mt-auto"
              [appScrollableRegion]="'Worker HTTP response payload'"
            >
              <div
                class="text-success font-black mb-2 flex justify-between items-center text-[9px] uppercase tracking-widest"
              >
                <span>RESPONSE</span>
                <span class="text-[10px] font-mono">{{ elapsedMs() }}ms</span>
              </div>
              <pre class="text-success whitespace-pre-wrap font-mono text-[11px] leading-relaxed">{{
                result()
              }}</pre>
            </div>
          }
        </div>

        <div>
          <p class="text-[9px] font-black uppercase tracking-widest text-primary mb-4">
            URL Routing Simulation
          </p>
          <p class="text-xs text-base-content/70 mb-4">
            <code class="font-mono text-primary font-bold">matchWorkerRoute()</code> resolves which
            worker handles each URL based on configuration.
          </p>
          <div class="space-y-2">
            @for (entry of routingResults; track entry.url) {
              <div
                class="flex items-center gap-3 text-xs font-mono p-3 bg-base-100/55 border border-border-subtle rounded-xl hover:bg-base-content/5 transition-colors"
              >
                <span class="text-base-content/80 flex-1 truncate font-semibold">{{
                  entry.url
                }}</span>
                <span class="text-text-muted">→</span>
                @if (entry.worker) {
                  <span class="badge badge-primary badge-sm font-black">{{ entry.worker }}</span>
                } @else {
                  <span class="badge badge-ghost badge-sm font-black">main-thread</span>
                }
              </div>
            }
          </div>
        </div>
      </div>
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class BackendCardComponent implements OnDestroy {
  protected readonly demo = WORKER_HTTP_SNIPPETS.backend;
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly status = signal<'idle' | 'running' | 'done' | 'error'>('idle');
  protected readonly result = signal<string>('');
  protected readonly error = signal<string | null>(null);
  protected readonly elapsedMs = signal<number>(0);
  protected readonly routingResults = ROUTING_TEST_URLS.map((url) => ({
    url,
    worker: matchWorkerRoute(url, [...DEMO_ROUTES]),
  }));

  private transport: WorkerTransport<unknown, SerializableResponse> | null = null;
  private activeSub: Subscription | null = null;
  private lastUrl: string | null = null;

  fetch(url: string): void {
    this.activeSub?.unsubscribe();
    this.activeSub = null;
    this.lastUrl = url;
    this.status.set('running');
    this.result.set('');
    this.error.set(null);
    this.elapsedMs.set(0);
    const start = performance.now();

    try {
      if (!this.transport) {
        this.transport = createWorkerTransport({
          workerUrl: HTTP_API_WORKER_URL,
          maxInstances: 1,
          initMessage: {
            type: 'init-interceptors',
            specs: [
              { kind: 'logging' },
              { kind: 'retry', config: { maxRetries: 2, initialDelay: 500 } },
              { kind: 'cache', config: { ttl: 30000, maxEntries: 50 } },
            ],
          },
        });
      }

      const request = {
        method: 'GET',
        url,
        headers: {},
        params: {},
        body: null,
        responseType: 'json',
        withCredentials: false,
        context: {},
      };

      this.activeSub = this.transport.execute(request).subscribe({
        next: (res) => {
          const elapsed = Math.round(performance.now() - start);
          this.elapsedMs.set(elapsed);
          this.result.set(JSON.stringify(res.body, null, 2));
          this.error.set(null);
          this.status.set('done');
          this.log.log('Backend', `GET ${url} → ${res.status} in ${elapsed}ms`, 'success');
        },
        error: (err: unknown) => {
          this.handleFetchError(url, err);
        },
      });
    } catch (err: unknown) {
      this.handleFetchError(url, err);
    }
  }

  retry(): void {
    if (this.lastUrl) {
      this.fetch(this.lastUrl);
    }
  }

  dismissError(): void {
    this.error.set(null);
    if (this.status() === 'error') {
      this.status.set('idle');
    }
  }

  ngOnDestroy(): void {
    this.activeSub?.unsubscribe();
    this.transport?.terminate();
  }

  private handleFetchError(url: string, err: unknown): void {
    const message = extractErrorMessage(err, 'Worker HTTP request failed.');
    this.status.set('error');
    this.result.set('');
    this.error.set(message);
    this.log.log('Backend', `Error fetching ${url}: ${message}`, 'error');
  }
}
