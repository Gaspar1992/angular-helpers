import { Component, type OnDestroy, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import {
  ScreenOrientationService,
  injectScreenOrientation,
} from '@angular-helpers/browser-web-apis';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-screen-orientation-demo',
  providers: [ScreenOrientationService],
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
        <span class="badge badge-info font-black">{{ apiMode() }}</span>
      </ng-container>

      <p class="svc-desc">
        Track device orientation changes and programmatically lock the screen to specific modes.
      </p>

      <div class="svc-controls mb-8">
        <div class="segmented" role="group" aria-label="API mode">
          <button
            type="button"
            class="btn btn-sm font-black"
            [class.active]="apiMode() === 'Service'"
            [attr.aria-pressed]="apiMode() === 'Service'"
            (click)="setMode('Service')"
          >
            Service
          </button>
          <button
            type="button"
            class="btn btn-sm font-black"
            [class.active]="apiMode() === 'Signal Fn'"
            [attr.aria-pressed]="apiMode() === 'Signal Fn'"
            (click)="setMode('Signal Fn')"
          >
            Signal Fn
          </button>
        </div>

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="btn btn-primary btn-sm font-black"
            (click)="lock('landscape')"
            [disabled]="!supported"
          >
            Lock Landscape
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm font-black"
            (click)="lock('portrait')"
            [disabled]="!supported"
          >
            Lock Portrait
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm font-black"
            (click)="unlock()"
            [disabled]="!supported"
          >
            Unlock
          </button>
        </div>
      </div>

      <div class="svc-result">
        @if (apiMode() === 'Service') {
          <div class="kv-row">
            <span class="kv-key">Orientation Type</span>
            <span class="kv-val text-primary uppercase">{{ orientation() }}</span>
          </div>
          <div class="kv-row">
            <span class="kv-key">Angle</span>
            <span class="kv-val text-secondary">{{ angle() }}°</span>
          </div>
        } @else {
          <div class="kv-row">
            <span class="kv-key">type() signal</span>
            <span class="kv-val text-primary uppercase">{{ fnRef.type() }}</span>
          </div>
          <div class="kv-row">
            <span class="kv-key">angle() signal</span>
            <span class="kv-val text-secondary">{{ fnRef.angle() }}°</span>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class ScreenOrientationDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['screen-orientation'];
  private readonly svc = inject(ScreenOrientationService);
  private readonly subs: Subscription[] = [];

  readonly supported = this.svc.isSupported();
  readonly orientation = signal<string>('unknown');
  readonly angle = signal<number>(0);
  readonly apiMode = signal<'Service' | 'Signal Fn'>('Service');

  readonly fnRef = injectScreenOrientation();

  constructor() {
    if (this.supported) {
      const snapshot = this.svc.getSnapshot();
      this.orientation.set(snapshot.type);
      this.angle.set(snapshot.angle);
      this.subs.push(
        this.svc.watch().subscribe((info) => {
          this.orientation.set(info.type);
          this.angle.set(info.angle);
        }),
      );
    }
  }

  setMode(mode: 'Service' | 'Signal Fn'): void {
    this.apiMode.set(mode);
  }

  async lock(mode: any): Promise<void> {
    try {
      await this.svc.lock(mode);
    } catch {
      // Orientation lock may fail when unsupported or not in fullscreen
    }
  }

  unlock(): void {
    this.svc.unlock();
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
