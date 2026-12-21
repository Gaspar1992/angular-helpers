import { Component, type OnDestroy, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { FullscreenService } from '@angular-helpers/browser-web-apis';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-fullscreen-demo',
  providers: [FullscreenService],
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
        <span class="badge font-black" [class.badge-primary]="isFullscreen()">
          {{ isFullscreen() ? 'FULLSCREEN' : 'WINDOWED' }}
        </span>
      </ng-container>
      <p class="svc-desc">Request or exit immersive fullscreen mode for the entire application.</p>

      <div class="svc-controls">
        <button
          type="button"
          class="btn btn-primary font-black"
          (click)="toggle()"
          [disabled]="!supported"
        >
          {{ isFullscreen() ? '↙ Exit Fullscreen' : '↗ Enter Fullscreen' }}
        </button>
      </div>
    </app-demo-card>
  `,
})
export class FullscreenDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['fullscreen'];
  private readonly svc = inject(FullscreenService);
  private readonly subs: Subscription[] = [];

  readonly supported = this.svc.isSupported();
  readonly isFullscreen = signal(false);

  constructor() {
    if (this.supported) {
      this.subs.push(this.svc.watch().subscribe((f) => this.isFullscreen.set(f)));
    }
  }

  async toggle(): Promise<void> {
    try {
      await this.svc.toggle();
    } catch {
      // ignore
    }
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
