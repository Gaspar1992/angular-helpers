import { Component, signal } from '@angular/core';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-clipboard-demo',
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
        <span class="badge badge-info font-black">secure context</span>
      </ng-container>
      <p class="svc-desc">
        Securely interact with the system clipboard using asynchronous operations.
      </p>

      <div class="svc-controls">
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
    </app-demo-card>
  `,
})
export class ClipboardDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['clipboard'];
  readonly supported = typeof navigator !== 'undefined' && 'clipboard' in navigator;
  readonly clipboardText = signal('');

  async copy(): Promise<void> {
    const text = `Angular Helpers — Copied at ${new Date().toLocaleTimeString()}`;
    try {
      await navigator.clipboard.writeText(text);
      this.clipboardText.set(text);
    } catch {
      // permission denied
    }
  }

  async paste(): Promise<void> {
    try {
      this.clipboardText.set(await navigator.clipboard.readText());
    } catch {
      // permission denied
    }
  }
}
