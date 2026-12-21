import { Component, signal } from '@angular/core';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';

@Component({
  selector: 'app-clipboard-demo',
  imports: [ApiSupportBannerComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <section class="svc-card" aria-labelledby="clip-title">
      <app-api-support-banner
        apiName="Clipboard API"
        icon="📋"
        titleId="clip-title"
        description="Securely interact with the system clipboard using asynchronous operations."
        [supported]="supported"
        permissionName="clipboard-read"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API"
        [error]="error()"
        (retry)="retry()"
        (resetError)="resetError()"
      >
        <div apiControls class="svc-controls">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="copy()"
            [disabled]="!supported"
          >
            Copy Timestamp
          </button>
          <button
            type="button"
            class="btn btn-secondary font-black"
            (click)="paste()"
            [disabled]="!supported"
          >
            Read Clipboard
          </button>
        </div>

        @if (clipboardText()) {
          <div class="svc-result animate-in slide-in-from-bottom-2 duration-300">
            <span
              class="text-[10px] font-black uppercase tracking-[0.2em] text-text-muted mb-3 block"
            >
              Buffer Content
            </span>
            <div class="mono-block font-black text-primary italic" aria-live="polite">
              "{{ clipboardText() }}"
            </div>
          </div>
        }
      </app-api-support-banner>
    </section>
  `,
})
export class ClipboardDemoComponent {
  readonly supported = typeof navigator !== 'undefined' && 'clipboard' in navigator;
  readonly clipboardText = signal('');
  readonly error = signal<NormalizedApiError | null>(null);
  private lastAction: (() => void | Promise<void>) | null = null;

  async copy(): Promise<void> {
    if (!this.supported) return;
    this.lastAction = () => this.copy();
    this.error.set(null);
    const text = `Angular Helpers — Copied at ${new Date().toLocaleTimeString()}`;
    try {
      await navigator.clipboard.writeText(text);
      this.clipboardText.set(text);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Clipboard'));
    }
  }

  async paste(): Promise<void> {
    if (!this.supported) return;
    this.lastAction = () => this.paste();
    this.error.set(null);
    try {
      this.clipboardText.set(await navigator.clipboard.readText());
    } catch (err) {
      this.error.set(normalizeApiError(err, 'Clipboard'));
    }
  }

  retry(): void {
    if (this.lastAction) {
      void this.lastAction();
    } else {
      void this.paste();
    }
  }

  resetError(): void {
    this.error.set(null);
  }
}
