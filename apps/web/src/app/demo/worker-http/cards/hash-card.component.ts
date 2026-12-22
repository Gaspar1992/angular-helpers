import { Component, inject, signal } from '@angular/core';
import { createContentHasher } from '@angular-helpers/worker-http/crypto';
import type { ContentHasher } from '@angular-helpers/worker-http/crypto';
import { WorkerHttpDemoLogService } from '../shared/log.service';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { WORKER_HTTP_SNIPPETS } from '../worker-http.snippets';

@Component({
  selector: 'app-worker-http-hash-card',
  imports: [DemoCardComponent],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card h-full">
      <ng-container demo-badges>
        <span class="badge badge-accent font-black">SHA-256</span>
      </ng-container>

      <button type="button" (click)="hash()" class="btn btn-primary px-8 w-full sm:w-auto mb-8">
        Hash Content
      </button>

      <div class="mt-auto">
        @if (result()) {
          <div class="mono-block break-all">
            <div
              class="text-accent font-black mb-2 uppercase tracking-widest text-[9px] opacity-70"
            >
              SHA-256 Hash
            </div>
            {{ result() }}
          </div>
        }
      </div>
    </app-demo-card>
  `,
  styleUrl: '../../services/demo.styles.css',
})
export class HashCardComponent {
  protected readonly demo = WORKER_HTTP_SNIPPETS.hash;
  private readonly log = inject(WorkerHttpDemoLogService);

  protected readonly result = signal<string>('');
  private hasher: ContentHasher | null = null;

  async hash(): Promise<void> {
    try {
      this.hasher ??= createContentHasher('SHA-256');
      const data = `Response body content to verify integrity — ${Date.now()}`;
      const hex = await this.hasher.hashHex(data);
      this.result.set(hex);
      this.log.log('Hash', `SHA-256: ${hex.substring(0, 20)}...`, 'success');
    } catch (err) {
      this.log.log('Hash', `Error: ${err}`, 'error');
    }
  }
}
