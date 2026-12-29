import { ChangeDetectionStrategy, Component, type OnDestroy, signal } from '@angular/core';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-geolocation-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Geolocation"
        icon="📍"
        titleId="geo-title"
        description="Get the current location of the device with high precision."
        [supported]="supported"
        permissionName="geolocation"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API"
        [error]="error()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        <div apiControls class="svc-controls">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="getLocation()"
            [disabled]="loading() || !supported"
          >
            Get location
          </button>
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="watchLocation()"
            [disabled]="watchId() !== null || !supported"
          >
            Watch
          </button>
          <button
            type="button"
            class="btn btn-danger font-black"
            (click)="stopWatch()"
            [disabled]="watchId() === null"
          >
            Stop watch
          </button>
        </div>

        @if (position(); as pos) {
          <div class="svc-result animate-in fade-in slide-in-from-bottom-2 duration-500">
            <div class="kv-row">
              <span class="kv-key">Latitude</span>
              <span class="kv-val text-primary">{{ pos.coords.latitude.toFixed(6) }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Longitude</span>
              <span class="kv-val text-secondary">{{ pos.coords.longitude.toFixed(6) }}</span>
            </div>
            <div class="kv-row">
              <span class="kv-key">Accuracy</span>
              <span class="kv-val">±{{ pos.coords.accuracy.toFixed(0) }} m</span>
            </div>
            @if (pos.coords.altitude) {
              <div class="kv-row">
                <span class="kv-key">Altitude</span>
                <span class="kv-val">{{ pos.coords.altitude.toFixed(2) }} m</span>
              </div>
            }
            <div class="kv-row">
              <span class="kv-key">Timestamp</span>
              <span class="kv-val text-text-muted">{{ formatDate(pos.timestamp) }}</span>
            </div>
          </div>
        }
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class GeolocationDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['geolocation'];
  readonly supported = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  readonly loading = signal(false);
  readonly position = signal<GeolocationPosition | null>(null);
  readonly watchId = signal<number | null>(null);
  readonly error = signal<NormalizedApiError | null>(null);
  private lastAction: (() => void | Promise<void>) | null = null;

  async getLocation(): Promise<void> {
    if (!this.supported) return;
    this.lastAction = () => this.getLocation();
    this.error.set(null);
    this.loading.set(true);
    try {
      const pos = await new Promise<GeolocationPosition>((res, rej) =>
        navigator.geolocation.getCurrentPosition(res, rej, {
          enableHighAccuracy: true,
          timeout: 10000,
        }),
      );
      this.position.set(pos);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Location'));
    } finally {
      this.loading.set(false);
    }
  }

  watchLocation(): void {
    if (!this.supported) return;
    this.lastAction = () => this.watchLocation();
    this.error.set(null);
    try {
      let errored = false;
      const id = navigator.geolocation.watchPosition(
        (pos) => {
          this.error.set(null);
          this.position.set(pos);
        },
        (err) => {
          errored = true;
          this.error.set(normalizeApiError(err, 'Location'));
          this.stopWatch();
        },
      );
      if (errored) {
        if (typeof navigator !== 'undefined' && navigator.geolocation) {
          navigator.geolocation.clearWatch(id);
        }
      } else {
        this.watchId.set(id);
      }
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Location'));
    }
  }

  stopWatch(): void {
    const id = this.watchId();
    if (id !== null) {
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(id);
      }
      this.watchId.set(null);
    }
  }

  retry(): void {
    if (this.lastAction) {
      void this.lastAction();
    } else {
      void this.getLocation();
    }
  }

  resetError(): void {
    this.error.set(null);
  }

  formatDate(ts: number): string {
    return new Date(ts).toLocaleString();
  }

  ngOnDestroy(): void {
    this.stopWatch();
  }
}
