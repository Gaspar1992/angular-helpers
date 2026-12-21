import { Component, type OnDestroy, inject, signal } from '@angular/core';
import { ScreenWakeLockService } from '@angular-helpers/browser-web-apis';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-screen-wake-lock-demo',
  providers: [ScreenWakeLockService],
  imports: [DemoCardComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <ng-container demo-badges>
        @if (supported) {
          <span class="badge badge-success font-black">supported</span>
        } @else {
          <span class="badge badge-error font-black">unsupported</span>
        }
        @if (locked()) {
          <span class="badge badge-primary animate-pulse font-black">ACTIVE</span>
        }
      </ng-container>
      <p class="svc-desc">
        Prevent the screen from dimming or locking during important application tasks.
      </p>

      <div class="svc-controls">
        <button
          type="button"
          class="btn btn-primary font-black"
          (click)="request()"
          [disabled]="locked() || !supported"
        >
          Request Lock
        </button>
        <button
          type="button"
          class="btn btn-secondary font-black"
          (click)="release()"
          [disabled]="!locked()"
        >
          Release Lock
        </button>
      </div>

      <div class="mt-8">
        <div class="svc-result flex items-center justify-between">
          <span class="kv-key">Status</span>
          <span class="font-black text-sm" [class.text-primary]="locked()">
            {{ locked() ? 'WAKE LOCK ACTIVE' : 'INACTIVE' }}
          </span>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class ScreenWakeLockDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['screen-wake-lock'];
  private readonly svc = inject(ScreenWakeLockService);

  readonly supported = this.svc.isSupported();
  readonly locked = signal(false);

  async request(): Promise<void> {
    try {
      await this.svc.request();
      this.locked.set(true);
    } catch {
      // denied
    }
  }

  async release(): Promise<void> {
    await this.svc.release();
    this.locked.set(false);
  }

  ngOnDestroy(): void {
    void this.release();
  }
}
