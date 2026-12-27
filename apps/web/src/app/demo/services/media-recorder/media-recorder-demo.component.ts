import { Component, type OnDestroy, signal } from '@angular/core';
import { MediaRecorderService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-media-recorder-demo',
  providers: [MediaRecorderService],
  imports: [DemoCardComponent, ApiSupportBannerComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Media Recorder"
        icon="⏺️"
        titleId="rec-title"
        description="Capture and record audio/video streams from the device or application elements."
        [supported]="supported"
        permissionName="microphone"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder"
        [error]="error()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        @if (recording()) {
          <span apiHeaderBadges class="badge badge-primary motion-safe:animate-pulse font-black"
            >REC</span
          >
        }

        <div apiControls class="svc-controls mb-8">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="start()"
            [disabled]="recording() || !supported"
          >
            Start Recording
          </button>
          <button
            type="button"
            class="btn btn-danger font-black"
            (click)="stop()"
            [disabled]="!recording()"
          >
            Stop & Save
          </button>
        </div>

        <div class="space-y-6">
          <app-demo-status-banner
            tone="info"
            [message]="recording() ? 'Recording in progress... chunks are being buffered.' : ''"
            testId="media-recorder-status-banner"
          />

          @if (videoUrl()) {
            <div class="svc-result space-y-4 animate-in zoom-in-95 duration-500">
              <span
                class="block text-xs font-bold uppercase tracking-wider text-base-content/70 m-0"
                >Recording Preview</span
              >
              <video
                [src]="videoUrl()"
                controls
                class="w-full rounded-2xl border border-base-content/10 shadow-2xl bg-base-100"
              ></video>
              <div class="flex justify-end">
                <a
                  [href]="videoUrl()"
                  download="recording.webm"
                  class="btn btn-secondary btn-sm font-black"
                  >Download File</a
                >
              </div>
            </div>
          }
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class MediaRecorderDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['media-recorder'];
  readonly supported =
    typeof window !== 'undefined' &&
    'MediaRecorder' in window &&
    typeof navigator !== 'undefined' &&
    'mediaDevices' in navigator;
  readonly recording = signal(false);
  readonly videoUrl = signal<string | null>(null);
  readonly error = signal<NormalizedApiError | null>(null);
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];

  async start(): Promise<void> {
    if (!this.supported) return;
    this.error.set(null);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      this.recorder = new MediaRecorder(this.stream);
      this.chunks = [];

      this.recorder.ondataavailable = (e) => this.chunks.push(e.data);
      this.recorder.onerror = (event) => {
        this.recording.set(false);
        this.stopTracks();
        const errObj = (event as Event & { error?: unknown }).error ?? event;
        this.error.set(normalizeApiError(errObj, 'Media Recorder'));
      };
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: 'video/webm' });
        this.videoUrl.set(URL.createObjectURL(blob));
      };

      this.recorder.start();
      this.recording.set(true);
    } catch (err) {
      this.recording.set(false);
      this.stopTracks();
      this.error.set(normalizeApiError(err, 'Media Recorder'));
    }
  }

  stop(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop();
    }
    this.stopTracks();
    this.recording.set(false);
  }

  retry(): void {
    void this.start();
  }

  resetError(): void {
    this.error.set(null);
  }

  private stopTracks(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  ngOnDestroy(): void {
    this.stop();
  }
}
