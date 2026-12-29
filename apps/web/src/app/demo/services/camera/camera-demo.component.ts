import { ChangeDetectionStrategy, Component, type OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-camera-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, FormsModule, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Camera"
        icon="📸"
        titleId="cam-title"
        description="High-performance media stream integration with device selection and instant snapshots."
        [supported]="supported"
        permissionName="camera"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia"
        [error]="error()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        @if (videoStream()) {
          <span apiHeaderBadges class="badge badge-primary animate-pulse font-black text-[9px]"
            >LIVE</span
          >
        }

        <div apiControls class="svc-controls mb-8">
          <div class="flex-1 min-w-[200px]">
            <label for="camera-device-select">Select Device</label>
            <select
              id="camera-device-select"
              [ngModel]="selectedCamera()"
              (ngModelChange)="selectedCamera.set($event)"
              class="demo-select w-full"
              [disabled]="!supported || loading() || !!videoStream()"
              aria-label="Select camera"
            >
              @for (cam of availableCameras(); track cam.deviceId) {
                <option [value]="cam.deviceId">{{ cam.label || 'Camera ' + $index }}</option>
              }
              @if (availableCameras().length === 0) {
                <option value="">No cameras detected</option>
              }
            </select>
          </div>

          <div class="flex items-end gap-3 flex-wrap sm:flex-nowrap">
            <button
              type="button"
              class="btn btn-primary font-black"
              (click)="start()"
              [disabled]="!supported || loading() || !!videoStream()"
            >
              Start Feed
            </button>
            <button
              type="button"
              class="btn btn-danger font-black"
              (click)="stop()"
              [disabled]="!videoStream()"
            >
              Stop
            </button>
            <button
              type="button"
              class="btn btn-secondary font-black"
              (click)="takePhoto()"
              [disabled]="!videoStream()"
            >
              Snapshot
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-8 mt-4">
          <!-- Live Feed -->
          <div
            class="relative bg-base-content/5 rounded-[2.5rem] border border-base-content/5 overflow-hidden shadow-inner aspect-video flex items-center justify-center"
          >
            @if (videoStream()) {
              <video
                class="w-full h-full object-cover animate-in fade-in duration-700"
                [srcObject]="videoStream()"
                autoplay
                muted
                playsinline
                aria-label="Camera preview"
              ></video>
            } @else {
              <div class="text-text-muted flex flex-col items-center gap-4">
                <span class="text-6xl" aria-hidden="true">📷</span>
                <span class="text-[10px] font-black uppercase tracking-[0.3em]">No Signal</span>
              </div>
            }
          </div>

          <!-- Snapshot -->
          <div
            class="relative bg-base-content/5 rounded-[2.5rem] border border-base-content/5 overflow-hidden shadow-inner aspect-video flex items-center justify-center"
          >
            @if (photoUrl()) {
              <img
                [src]="photoUrl()"
                alt="Captured snapshot"
                class="w-full h-full object-cover animate-in zoom-in-95 duration-300"
              />
              <button
                type="button"
                class="absolute top-4 right-4 w-10 h-10 rounded-full bg-error text-base-content flex items-center justify-center hover:scale-110 active:scale-95 transition-all shadow-xl font-black z-10"
                (click)="clearPhoto()"
                aria-label="Dismiss photo"
              >
                ✕
              </button>
            } @else {
              <div class="text-text-muted flex flex-col items-center gap-4">
                <span class="text-6xl" aria-hidden="true">🖼️</span>
                <span class="text-[10px] font-black uppercase tracking-[0.3em]">Ready</span>
              </div>
            }
          </div>
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class CameraDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['camera'];
  readonly supported = typeof navigator !== 'undefined' && 'mediaDevices' in navigator;

  readonly selectedCamera = signal('');
  readonly loading = signal(false);
  readonly videoStream = signal<MediaStream | null>(null);
  readonly availableCameras = signal<MediaDeviceInfo[]>([]);
  readonly photoUrl = signal('');
  readonly error = signal<NormalizedApiError | null>(null);
  private lastAction: (() => void | Promise<void>) | null = null;
  private destroyed = false;

  constructor() {
    void this.loadDevices();
  }

  private async loadDevices(reportError = false): Promise<void> {
    if (!this.supported) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter((d) => d.kind === 'videoinput');
      this.availableCameras.set(cameras);
      if (cameras.length > 0 && !this.selectedCamera()) {
        this.selectedCamera.set(cameras[0].deviceId);
      }
    } catch (err) {
      if (reportError) {
        this.error.set(normalizeApiError(err, 'Camera'));
      }
    }
  }

  async start(): Promise<void> {
    if (!this.supported) return;
    this.lastAction = () => this.start();
    this.error.set(null);
    this.loading.set(true);
    try {
      const selectedId = this.selectedCamera();
      const constraints = selectedId
        ? { video: { deviceId: { exact: selectedId } } }
        : { video: true };
      this.videoStream.set(await navigator.mediaDevices.getUserMedia(constraints));
      void this.loadDevices();
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Camera'));
    } finally {
      this.loading.set(false);
    }
  }

  stop(): void {
    this.videoStream()
      ?.getTracks()
      .forEach((t) => t.stop());
    this.videoStream.set(null);
    this.setPhotoUrl('');
  }

  clearPhoto(): void {
    this.setPhotoUrl('');
  }

  async takePhoto(): Promise<void> {
    const stream = this.videoStream();
    if (!stream) return;
    this.lastAction = () => this.takePhoto();
    this.error.set(null);
    const video = document.createElement('video');
    try {
      video.srcObject = stream;
      await video.play();
      if (this.destroyed || this.videoStream() !== stream) return;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      canvas.getContext('2d')?.drawImage(video, 0, 0);
      canvas.toBlob((b) => {
        if (!b) return;
        const nextUrl = URL.createObjectURL(b);
        if (this.destroyed || this.videoStream() !== stream) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        this.setPhotoUrl(nextUrl);
      });
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Camera'));
    } finally {
      video.pause();
      video.srcObject = null;
    }
  }

  private setPhotoUrl(nextUrl: string): void {
    const prev = this.photoUrl();
    if (prev) {
      URL.revokeObjectURL(prev);
    }
    this.photoUrl.set(nextUrl);
  }

  retry(): void {
    if (this.lastAction) {
      void this.lastAction();
    } else {
      void this.loadDevices(true);
    }
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stop();
  }
}
