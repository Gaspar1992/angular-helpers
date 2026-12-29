import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { createContentHasher } from '@angular-helpers/worker-http/crypto';
import type { ContentHasher } from '@angular-helpers/worker-http/crypto';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { createAsyncAction } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-hash-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, DemoStatusBannerComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <ng-container demo-badges>
        <span class="badge badge-accent font-black">SHA-256</span>
      </ng-container>

      <button
        type="button"
        (click)="hash()"
        [disabled]="hashAction.isPending()"
        class="btn btn-primary px-8 w-full sm:w-auto mb-8"
      >
        Hash Content
      </button>

      <div class="space-y-4 mt-auto">
        @if (hashAction.error(); as errorMessage) {
          <app-demo-status-banner
            tone="error"
            title="Hashing failed"
            [message]="errorMessage"
            [dismissible]="true"
            testId="hash-error-banner"
            (dismiss)="dismissError()"
          />
        } @else if (result()) {
          <div class="mono-block break-all">
            <div class="text-accent font-black mb-2 uppercase tracking-widest text-[9px]">
              SHA-256 Hash
            </div>
            {{ result() }}
          </div>
        }
      </div>
    </app-demo-card>
  `,
  host: { class: 'demo-surface' },
})
export class HashCardComponent {
  protected readonly demo = WORKER_HTTP_SNIPPETS.hash;
  private readonly log = inject(WorkerHttpDemoLogService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly result = signal<string>('');
  protected readonly hashAction = createAsyncAction<string>();
  private hasher: ContentHasher | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.hashAction.cancel();
    });
  }

  dismissError(): void {
    this.hashAction.reset();
  }

  async hash(): Promise<void> {
    this.result.set('');
    const hex = await this.hashAction.run(async () => {
      this.hasher ??= createContentHasher('SHA-256');
      const data = `Response body content to verify integrity — ${Date.now()}`;
      return this.hasher.hashHex(data);
    });

    if (hex) {
      this.result.set(hex);
      this.log.log('Hash', `SHA-256: ${hex.substring(0, 20)}...`, 'success');
    } else if (this.hashAction.isError()) {
      this.log.log('Hash', `Error: ${this.hashAction.error()}`, 'error');
    }
  }
}
