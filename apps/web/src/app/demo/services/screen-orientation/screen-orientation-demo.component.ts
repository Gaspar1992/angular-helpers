import { Component, type OnDestroy, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import {
  ScreenOrientationService,
  injectScreenOrientation,
} from '@angular-helpers/browser-web-apis';
import { CodeBlockComponent } from '../../../docs/shared/code-block/code-block.component';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

type LockMode = Parameters<ScreenOrientationService['lock']>[0];

@Component({
  selector: 'app-screen-orientation-demo',
  providers: [ScreenOrientationService],
  imports: [DemoCardComponent, CodeBlockComponent, ApiSupportBannerComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Screen Orientation"
        icon="📱"
        titleId="orient-title"
        description="Track device orientation changes and programmatically lock the screen to specific modes."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Screen_Orientation_API"
        [error]="error()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        <span apiHeaderBadges class="badge badge-info font-black">{{ apiMode() }}</span>

        <div apiControls class="svc-controls mb-8">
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

        <div class="mt-8 animate-in fade-in slide-in-from-bottom-2 duration-500">
          @if (apiMode() === 'Signal Fn') {
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Composition API
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { injectScreenOrientation } from '@angular-helpers/browser-web-apis';

readonly orient = injectScreenOrientation();

// Signals:
// orient.type(), orient.angle()"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          } @else {
            <p class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3">
              Service Subscription
            </p>
            @defer (on viewport) {
              <app-code-block
                code="import { ScreenOrientationService } from '@angular-helpers/browser-web-apis';

readonly svc = inject(ScreenOrientationService);

this.svc.watch().subscribe(info => {
  const { type, angle } = info;
  // handle change
});"
              />
            } @placeholder {
              <div
                class="rounded-2xl border border-base-content/10 bg-base-200/40 p-6 text-xs text-base-content/60 font-mono"
              >
                Loading code example…
              </div>
            }
          }
        </div>
      </app-api-support-banner>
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
  readonly error = signal<NormalizedApiError | null>(null);
  private lastAction: (() => void | Promise<void>) | null = null;

  readonly fnRef = injectScreenOrientation();

  constructor() {
    if (this.supported) {
      const snapshot = this.svc.getSnapshot();
      this.orientation.set(snapshot.type);
      this.angle.set(snapshot.angle);
      this.subs.push(
        this.svc.watch().subscribe({
          next: (info) => {
            this.orientation.set(info.type);
            this.angle.set(info.angle);
          },
          error: (err: unknown) => this.error.set(normalizeApiError(err, 'Screen Orientation')),
        }),
      );
    }
  }

  setMode(mode: 'Service' | 'Signal Fn'): void {
    this.apiMode.set(mode);
  }

  async lock(mode: LockMode): Promise<void> {
    if (!this.supported) return;
    this.lastAction = () => this.lock(mode);
    this.error.set(null);
    try {
      await this.svc.lock(mode);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Screen Orientation'));
    }
  }

  unlock(): void {
    if (!this.supported) return;
    this.lastAction = () => this.unlock();
    this.error.set(null);
    try {
      this.svc.unlock();
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Screen Orientation'));
    }
  }

  retry(): void {
    if (this.lastAction) {
      void this.lastAction();
    }
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.subs.forEach((s) => s.unsubscribe());
  }
}
