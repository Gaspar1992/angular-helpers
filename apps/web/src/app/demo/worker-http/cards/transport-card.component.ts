import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import { createWorkerTransport } from '@angular-helpers/worker-http/transport';
import type { WorkerTransport } from '@angular-helpers/worker-http/transport';
import { ECHO_WORKER_URL } from '../shared/samples';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-transport-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <ng-container demo-badges>
        <span class="badge badge-primary font-black">Typed RPC</span>
      </ng-container>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <button
          type="button"
          (click)="sendEcho()"
          [disabled]="status() === 'running'"
          class="btn btn-primary"
        >
          @if (status() === 'running') {
            <span class="spinner w-4 h-4 mr-2"></span>
          }
          Send Echo
        </button>
        <button
          type="button"
          (click)="sendPoolBurst()"
          [disabled]="status() === 'running'"
          class="btn btn-secondary"
        >
          Pool Burst (4 workers)
        </button>
      </div>

      <div class="mt-auto">
        @if (error(); as errorMessage) {
          <app-demo-status-banner
            tone="error"
            title="Worker transport error"
            [message]="errorMessage"
            retryLabel="Retry"
            [retryDisabled]="status() === 'running'"
            [dismissible]="true"
            testId="transport-error-banner"
            (retry)="retry()"
            (dismiss)="dismissError()"
          />
        } @else if (result()) {
          <div class="mono-block break-all">
            <div class="flex justify-between items-center mb-4">
              <span class="text-primary font-black uppercase tracking-widest text-[9px]">
                Result
              </span>
              <span class="text-[10px] text-text-muted font-mono">{{ elapsedMs() }}ms</span>
            </div>
            <pre
              class="text-base-content/80 whitespace-pre-wrap font-mono text-[11px] leading-relaxed"
              >{{ result() }}</pre>
          </div>
        }
      </div>
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class TransportCardComponent implements OnDestroy {
  protected readonly demo = WORKER_HTTP_SNIPPETS.transport;
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly status = signal<'idle' | 'running' | 'done' | 'error'>('idle');
  protected readonly result = signal<string>('');
  protected readonly error = signal<string | null>(null);
  protected readonly elapsedMs = signal<number>(0);

  private transport: WorkerTransport<unknown, unknown> | null = null;
  private activeSubs: Subscription[] = [];
  private lastAction: 'echo' | 'pool' | null = null;

  sendEcho(): void {
    this.clearSubscriptions();
    this.lastAction = 'echo';
    this.status.set('running');
    this.result.set('');
    this.error.set(null);
    this.elapsedMs.set(0);
    const start = performance.now();

    try {
      if (!this.transport) {
        this.transport = createWorkerTransport({
          workerUrl: ECHO_WORKER_URL,
          maxInstances: 1,
        });
      }

      const sub = this.transport
        .execute({ message: 'Hello from main thread', delay: 200 })
        .subscribe({
          next: (value) => {
            const elapsed = Math.round(performance.now() - start);
            this.elapsedMs.set(elapsed);
            this.result.set(JSON.stringify(value, null, 2));
            this.error.set(null);
            this.status.set('done');
            this.log.log('Transport', `Echo response received in ${elapsed}ms`, 'success');
          },
          error: (err: unknown) => {
            this.handleTransportError('Error', err, 'Worker echo request failed.');
          },
        });
      this.activeSubs.push(sub);
    } catch (err: unknown) {
      this.handleTransportError('Error', err, 'Worker echo request failed.');
    }
  }

  sendPoolBurst(): void {
    this.clearSubscriptions();
    this.lastAction = 'pool';
    this.status.set('running');
    this.result.set('');
    this.error.set(null);
    this.elapsedMs.set(0);

    try {
      if (this.transport) {
        this.transport.terminate();
      }
      this.transport = createWorkerTransport({
        workerUrl: ECHO_WORKER_URL,
        maxInstances: 4,
      });

      const start = performance.now();
      let completed = 0;
      let failed = false;
      const total = 8;

      for (let i = 0; i < total; i++) {
        const sub = this.transport
          .execute({ index: i, delay: 100 + Math.random() * 200 })
          .subscribe({
            next: () => {
              if (failed) {
                return;
              }
              completed++;
              if (completed === total) {
                const elapsed = Math.round(performance.now() - start);
                this.elapsedMs.set(elapsed);
                this.result.set(`${total} requests completed via 4-worker pool`);
                this.error.set(null);
                this.status.set('done');
                this.log.log(
                  'Transport',
                  `Pool burst: ${total} requests in ${elapsed}ms (4 workers)`,
                  'success',
                );
              }
            },
            error: (err: unknown) => {
              if (failed) {
                return;
              }
              failed = true;
              this.handleTransportError('Pool error', err, 'Worker pool burst failed.');
            },
          });
        this.activeSubs.push(sub);
      }
    } catch (err: unknown) {
      this.handleTransportError('Pool error', err, 'Worker pool burst failed.');
    }
  }

  retry(): void {
    if (this.lastAction === 'echo') {
      this.sendEcho();
    } else if (this.lastAction === 'pool') {
      this.sendPoolBurst();
    }
  }

  dismissError(): void {
    this.error.set(null);
    if (this.status() === 'error') {
      this.status.set('idle');
    }
  }

  ngOnDestroy(): void {
    this.clearSubscriptions();
    this.transport?.terminate();
  }

  private clearSubscriptions(): void {
    for (const sub of this.activeSubs) {
      sub.unsubscribe();
    }
    this.activeSubs = [];
  }

  private handleTransportError(prefix: string, err: unknown, fallback: string): void {
    const message = extractErrorMessage(err, fallback);
    this.status.set('error');
    this.result.set('');
    this.error.set(message);
    this.log.log('Transport', `${prefix}: ${message}`, 'error');
  }
}
