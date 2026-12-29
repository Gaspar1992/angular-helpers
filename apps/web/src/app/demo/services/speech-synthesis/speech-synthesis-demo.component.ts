import { ChangeDetectionStrategy, Component, type OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SpeechSynthesisService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-speech-synthesis-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [SpeechSynthesisService],
  imports: [DemoCardComponent, FormsModule, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="Speech Synthesis"
        icon="🗣️"
        titleId="speech-title"
        description="Convert text into high-quality synthesized speech using the browser's native engine."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API"
        [error]="error()"
        (retry)="speak()"
        (resetError)="resetError()"
      >
        @if (speaking()) {
          <span apiHeaderBadges class="badge badge-primary animate-pulse font-black">SPEAKING</span>
        }

        <div apiControls class="space-y-6 mb-4">
          <div class="space-y-2">
            <label for="speech-text-input">Text to Synthesize</label>
            <textarea
              id="speech-text-input"
              [(ngModel)]="text"
              placeholder="What should I say?"
              class="demo-input w-full min-h-[120px] leading-relaxed font-bold"
              [disabled]="!supported"
            ></textarea>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
            <div class="space-y-2">
              <label for="speech-voice-select">Select Voice</label>
              <select
                id="speech-voice-select"
                [(ngModel)]="selectedVoiceIndex"
                class="demo-select w-full"
                [disabled]="!supported"
              >
                @for (v of voices(); track v.name) {
                  <option [value]="$index">{{ v.name }} ({{ v.lang }})</option>
                }
              </select>
            </div>
            <div class="flex items-end gap-3">
              <button
                type="button"
                class="btn btn-primary font-black flex-1"
                (click)="speak()"
                [disabled]="!text().trim() || !supported"
              >
                {{ speaking() ? 'Synthesizing…' : 'Speak Text' }}
              </button>
              <button
                type="button"
                class="btn btn-danger font-black"
                (click)="stop()"
                [disabled]="!speaking()"
              >
                Stop
              </button>
            </div>
          </div>
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class SpeechSynthesisDemoComponent implements OnDestroy {
  protected readonly demo = BROWSER_API_SNIPPETS['speech-synthesis'];
  private readonly svc = inject(SpeechSynthesisService);

  readonly supported = this.svc.isSupported();
  readonly text = signal('Welcome to Angular Helpers. The ultimate technical toolkit.');
  readonly voices = signal<SpeechSynthesisVoice[]>([]);
  readonly speaking = signal(false);
  readonly error = signal<NormalizedApiError | null>(null);
  readonly selectedVoiceIndex = signal(0);

  constructor() {
    if (this.supported) {
      void this.loadVoices();
    }
  }

  private async loadVoices(): Promise<void> {
    try {
      const list = await this.svc.getVoices();
      this.voices.set(list);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Speech Synthesis'));
    }
  }

  speak(): void {
    if (!this.supported || !this.text().trim()) return;
    this.error.set(null);
    const voice = this.voices()[this.selectedVoiceIndex()];
    this.speaking.set(true);
    try {
      this.svc.speak(this.text(), { voice }).subscribe({
        complete: () => this.speaking.set(false),
        error: (err: unknown) => {
          this.speaking.set(false);
          this.error.set(normalizeApiError(err, 'Speech Synthesis'));
        },
      });
    } catch (err) {
      this.speaking.set(false);
      this.error.set(normalizeApiError(err, 'Speech Synthesis'));
    }
  }

  stop(): void {
    this.svc.cancel();
    this.speaking.set(false);
  }

  resetError(): void {
    this.error.set(null);
  }

  ngOnDestroy(): void {
    this.stop();
  }
}
