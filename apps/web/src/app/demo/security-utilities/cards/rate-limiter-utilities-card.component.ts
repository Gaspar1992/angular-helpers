import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RateLimiterService } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../../security/security.snippets';

@Component({
  selector: 'app-security-rate-limiter-utilities-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card" data-testid="rate-limiter-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-info/30 text-info font-bold">token-bucket</span>
      </ng-container>

      <div class="flex items-center gap-4 mb-8">
        <button
          type="button"
          class="btn btn-primary font-black flex-1 shadow-lg shadow-primary/20"
          (click)="consumeRate()"
          data-testid="rate-consume"
        >
          Consume 1 Token
        </button>
        <button
          type="button"
          class="btn btn-ghost border border-base-content/10 font-bold px-6"
          (click)="resetRate()"
          data-testid="rate-reset"
        >
          Reset
        </button>
      </div>

      <div class="svc-result">
        <div class="flex justify-between items-center mb-6">
          <span class="kv-key">Bucket Capacity</span>
          <span
            class="text-info font-mono font-black text-2xl tracking-tighter"
            data-testid="rate-remaining"
            >{{ rateRemaining() }}</span
          >
        </div>

        @if (rateAttempts().length) {
          <ul class="list-none p-0 m-0 space-y-3" data-testid="rate-log">
            @for (a of rateAttempts(); track a.id) {
              <li
                class="text-xs flex items-center gap-3 p-3 rounded-xl bg-base-content/5 border border-base-content/5 animate-in slide-in-from-left-2 duration-300"
                [class.text-success]="a.ok"
                [class.text-error]="!a.ok"
              >
                <span class="text-[10px] text-text-muted font-mono tracking-tighter">{{
                  a.time
                }}</span>
                <span class="font-bold flex-1 tracking-tight">{{ a.message }}</span>
                @if (a.ok) {
                  <span class="text-lg">✅</span>
                } @else {
                  <span class="text-lg">❌</span>
                }
              </li>
            }
          </ul>
        }
      </div>
    </app-demo-card>
  `,
})
export class RateLimiterUtilitiesCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.rateLimiter;
  private readonly rateLimiter = inject(RateLimiterService);

  readonly rateRemaining = this.rateLimiter.remaining('demo');
  readonly rateAttempts = signal<{ id: number; time: string; ok: boolean; message: string }[]>([]);
  private rateCounter = 0;

  constructor() {
    this.rateLimiter.configure('demo', {
      type: 'token-bucket',
      capacity: 3,
      refillPerSecond: 0.05,
    });
  }

  async consumeRate(): Promise<void> {
    const entryId = ++this.rateCounter;
    try {
      await this.rateLimiter.consume('demo');
      this.rateAttempts.update((entries) => [
        { id: entryId, time: this.timestamp(), ok: true, message: 'consumed 1' },
        ...entries.slice(0, 9),
      ]);
    } catch (err) {
      this.rateAttempts.update((entries) => [
        {
          id: entryId,
          time: this.timestamp(),
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        },
        ...entries.slice(0, 9),
      ]);
    }
  }

  resetRate(): void {
    this.rateLimiter.reset('demo');
    this.rateAttempts.set([]);
  }

  private timestamp(): string {
    return new Date().toISOString().slice(11, 19);
  }
}
