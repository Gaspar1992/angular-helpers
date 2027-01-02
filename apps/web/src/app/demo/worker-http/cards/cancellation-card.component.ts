import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import {
  createWorkerTransport,
  WorkerHttpAbortError,
  WorkerHttpTimeoutError,
} from '@angular-helpers/worker-http/transport';
import type { WorkerTransport } from '@angular-helpers/worker-http/transport';
import { ECHO_WORKER_URL } from '../shared/samples';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-cancellation-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <button
          type="button"
          (click)="startSlowRequest()"
          [disabled]="status() === 'running'"
          class="btn btn-primary"
        >
          @if (status() === 'running') {
            <span class="spinner w-4 h-4 mr-2"></span>
          }
          Start 5s request
        </button>
        <button
          type="button"
          (click)="abortCurrent()"
          [disabled]="status() !== 'running' || !currentAbortController()"
          class="btn btn-secondary border border-error/30 text-error hover:bg-error/10"
        >
          Abort (signal)
        </button>
        <button
          type="button"
          (click)="startWithTimeout(500)"
          [disabled]="status() === 'running'"
          class="btn btn-secondary"
        >
          500ms timeout
        </button>
        <button
          type="button"
          (click)="failFastAlreadyAborted()"
          [disabled]="status() === 'running'"
          class="btn btn-secondary"
        >
          Pre-aborted
        </button>
      </div>

      <div class="mt-auto">
        @if (result()) {
          <div class="font-mono text-[11px] break-all" [class]="resultClass()">
            <div class="font-black mb-2 uppercase tracking-widest text-[9px] opacity-70">
              Status
            </div>
            {{ result() }}
          </div>
        }
      </div>
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class CancellationCardComponent implements OnDestroy {
  protected readonly demo = WORKER_HTTP_SNIPPETS.cancellation;
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly status = signal<'idle' | 'running' | 'done' | 'error'>('idle');
  protected readonly result = signal<string>('');
  protected readonly resultClass = signal<string>('mono-block');
  protected readonly currentAbortController = signal<AbortController | null>(null);

  private transport: WorkerTransport<unknown, unknown> | null = null;
  private activeSub: Subscription | null = null;
  private destroyed = false;

  private getTransport(): WorkerTransport<unknown, unknown> {
    if (!this.transport) {
      this.transport = createWorkerTransport({
        workerUrl: ECHO_WORKER_URL,
        maxInstances: 1,
      });
    }
    return this.transport;
  }

  private cancelActiveRun(): void {
    const sub = this.activeSub;
    this.activeSub = null;
    sub?.unsubscribe();

    const controller = this.currentAbortController();
    this.currentAbortController.set(null);
    if (controller && !controller.signal.aborted) {
      controller.abort('cancelled');
    }
  }

  startSlowRequest(): void {
    this.cancelActiveRun();
    this.status.set('running');
    this.result.set('');
    const ac = new AbortController();
    this.currentAbortController.set(ac);
    const start = performance.now();

    const sub = this.getTransport()
      .execute({ message: 'slow', delay: 5000 }, { signal: ac.signal })
      .subscribe({
        next: () => {
          this.activeSub = null;
          if (this.destroyed) return;
          const elapsed = Math.round(performance.now() - start);
          this.status.set('done');
          this.resultClass.set('feedback feedback-success');
          this.result.set(`Completed in ${elapsed}ms (no abort)`);
          this.currentAbortController.set(null);
          this.log.log('Cancel', `Slow request completed in ${elapsed}ms`, 'success');
        },
        error: (err) => this.handleError(err, start),
      });
    if (!sub.closed) {
      this.activeSub = sub;
    }
    this.log.log('Cancel', 'Started 5s request — click "Abort" to cancel', 'info');
  }

  abortCurrent(): void {
    const controller = this.currentAbortController();
    if (!controller) return;
    controller.abort('user clicked abort');
  }

  startWithTimeout(timeoutMs: number): void {
    this.cancelActiveRun();
    this.status.set('running');
    this.result.set('');
    this.currentAbortController.set(null);
    const start = performance.now();

    const sub = this.getTransport()
      .execute({ message: 'slow', delay: 5000 }, { timeout: timeoutMs })
      .subscribe({
        next: () => {
          this.activeSub = null;
          if (this.destroyed) return;
          this.status.set('done');
          this.resultClass.set('feedback feedback-success');
          this.result.set('Completed before timeout');
        },
        error: (err) => this.handleError(err, start),
      });
    if (!sub.closed) {
      this.activeSub = sub;
    }
    this.log.log('Cancel', `Started request with ${timeoutMs}ms timeout`, 'info');
  }

  failFastAlreadyAborted(): void {
    this.cancelActiveRun();
    this.status.set('running');
    this.result.set('');
    const ac = new AbortController();
    ac.abort('preempted');
    this.currentAbortController.set(null);
    const start = performance.now();

    const sub = this.getTransport()
      .execute({ message: 'never', delay: 5000 }, { signal: ac.signal })
      .subscribe({
        next: () => {
          this.activeSub = null;
          /* unreachable */
        },
        error: (err) => this.handleError(err, start),
      });
    if (!sub.closed) {
      this.activeSub = sub;
    }
  }

  private handleError(err: unknown, start: number): void {
    this.activeSub = null;
    if (this.destroyed) return;
    const elapsed = Math.round(performance.now() - start);
    this.currentAbortController.set(null);
    this.status.set('error');

    if (err instanceof WorkerHttpAbortError) {
      this.resultClass.set('feedback feedback-warning');
      this.result.set(`WorkerHttpAbortError after ${elapsed}ms — reason: ${String(err.reason)}`);
      this.log.log('Cancel', `Aborted via signal in ${elapsed}ms (${String(err.reason)})`, 'info');
      return;
    }
    if (err instanceof WorkerHttpTimeoutError) {
      this.resultClass.set('feedback feedback-error');
      this.result.set(`WorkerHttpTimeoutError after ${elapsed}ms (timeoutMs=${err.timeoutMs})`);
      this.log.log('Cancel', `Timed out after ${err.timeoutMs}ms`, 'error');
      return;
    }
    this.resultClass.set('feedback feedback-error');
    this.result.set(`Error: ${String(err)}`);
    this.log.log('Cancel', `Unexpected error: ${String(err)}`, 'error');
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.cancelActiveRun();
    this.transport?.terminate();
  }
}
