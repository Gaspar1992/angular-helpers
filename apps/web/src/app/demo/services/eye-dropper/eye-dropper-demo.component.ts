import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { EyeDropperService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-eye-dropper-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="EyeDropper API"
        icon="🧪"
        titleId="eye-title"
        description="Pick any color from your screen using the system color picker. Sample colors from the browser window or even outside of it."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/EyeDropper_API"
        unsupportedMessage="This browser does not support the EyeDropper API. Try Chrome or Edge on desktop."
        [error]="error()"
        (retry)="pickColor()"
        (resetError)="resetError()"
      >
        <div apiControls class="svc-controls mb-8">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="pickColor()"
            [disabled]="!supported"
          >
            Open EyeDropper
          </button>
        </div>

        @if (selectedColor()) {
          <div class="svc-result animate-in zoom-in-95 duration-500 shadow-2xl">
            <div class="flex items-center gap-8">
              <div
                class="w-24 h-24 rounded-[2rem] shadow-2xl border-4 border-base-content/10 ring-8 ring-white/5"
                [style.backgroundColor]="selectedColor()"
              ></div>
              <div class="flex-1">
                <div class="kv-row">
                  <span class="kv-key">Hex Value</span>
                  <span class="kv-val text-2xl font-black tracking-tighter text-primary">{{
                    selectedColor()
                  }}</span>
                </div>
                <div class="kv-row border-none">
                  <span class="kv-key">Status</span>
                  <span class="badge badge-success font-black">Captured</span>
                </div>
              </div>
            </div>
          </div>
        }
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class EyeDropperDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['eye-dropper'];
  readonly eyeDropper = inject(EyeDropperService);
  readonly supported = this.eyeDropper.isSupported();
  readonly selectedColor = signal('');
  readonly error = signal<NormalizedApiError | null>(null);

  async pickColor(): Promise<void> {
    if (!this.supported) return;
    this.error.set(null);
    try {
      const result = await this.eyeDropper.open();
      this.selectedColor.set(result.sRGBHex);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'EyeDropper'));
    }
  }

  resetError(): void {
    this.error.set(null);
  }
}
