import { Component, type OnDestroy, inject, signal } from '@angular/core';
import { createWorkerTransport } from '@angular-helpers/worker-http/transport';
import type { WorkerTransport } from '@angular-helpers/worker-http/transport';
import { ECHO_WORKER_URL } from '../shared/samples';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-transport-card',
  imports: [DemoCardComponent],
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
        @if (result()) {
          <div class="mono-block break-all">
            <div class="flex justify-between items-center mb-4">
              <span class="text-primary font-black uppercase tracking-widest text-[9px] opacity-70">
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
  styleUrl: '../../services/demo.styles.css',
})
export class TransportCardComponent implements OnDestroy {
  protected readonly demo = WORKER_HTTP_SNIPPETS.transport;
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly status = signal<'idle' | 'running' | 'done' | 'error'>('idle');
  protected readonly result = signal<string>('');
  protected readonly elapsedMs = signal<number>(0);

  private transport: WorkerTransport<unknown, unknown> | null = null;

  sendEcho(): void {
    this.status.set('running');
    this.result.set('');
    const start = performance.now();

    if (!this.transport) {
      this.transport = createWorkerTransport({
        workerUrl: ECHO_WORKER_URL,
        maxInstances: 1,
      });
    }

    this.transport.execute({ message: 'Hello from main thread', delay: 200 }).subscribe({
      next: (value) => {
        const elapsed = Math.round(performance.now() - start);
        this.elapsedMs.set(elapsed);
        this.result.set(JSON.stringify(value, null, 2));
        this.status.set('done');
        this.log.log('Transport', `Echo response received in ${elapsed}ms`, 'success');
      },
      error: (err) => {
        this.status.set('error');
        this.result.set(String(err));
        this.log.log('Transport', `Error: ${err}`, 'error');
      },
    });
  }

  sendPoolBurst(): void {
    if (this.transport) {
      this.transport.terminate();
    }
    this.transport = createWorkerTransport({
      workerUrl: ECHO_WORKER_URL,
      maxInstances: 4,
    });

    this.status.set('running');
    const start = performance.now();
    let completed = 0;
    const total = 8;

    for (let i = 0; i < total; i++) {
      this.transport.execute({ index: i, delay: 100 + Math.random() * 200 }).subscribe({
        next: () => {
          completed++;
          if (completed === total) {
            const elapsed = Math.round(performance.now() - start);
            this.elapsedMs.set(elapsed);
            this.result.set(`${total} requests completed via 4-worker pool`);
            this.status.set('done');
            this.log.log(
              'Transport',
              `Pool burst: ${total} requests in ${elapsed}ms (4 workers)`,
              'success',
            );
          }
        },
        error: (err) => {
          this.status.set('error');
          this.log.log('Transport', `Pool error: ${err}`, 'error');
        },
      });
    }
  }

  ngOnDestroy(): void {
    this.transport?.terminate();
  }
}
