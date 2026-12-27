import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { InputSanitizerService, SafeHtmlDirective } from '@angular-helpers/security';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SECURITY_SNIPPETS } from '../security.snippets';
import { SecurityDemoLogService } from '../shared/security-demo-log.service';

@Component({
  selector: 'app-security-input-sanitizer-card',
  imports: [FormsModule, SafeHtmlDirective, DemoCardComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        <span class="badge badge-outline border-info/30 text-info font-bold">XSS Protection</span>
      </ng-container>

      <div class="space-y-6">
        <div class="space-y-2">
          <label for="sec-html-input">Unsafe HTML Input</label>
          <input
            id="sec-html-input"
            type="text"
            [(ngModel)]="htmlInput"
            placeholder="<b>Bold</b><script>alert(1)</script>"
            class="demo-input w-full font-mono"
          />
        </div>
        <div class="flex gap-4">
          <button type="button" (click)="sanitizeHtml()" class="btn btn-primary flex-1">
            Sanitize
          </button>
          <button type="button" (click)="escapeHtml()" class="btn btn-secondary flex-1">
            Escape HTML
          </button>
        </div>

        <div class="space-y-2 pt-4">
          <label for="sec-url-input">URL to Validate</label>
          <input
            id="sec-url-input"
            type="text"
            [(ngModel)]="urlInput"
            placeholder="https://example.com"
            class="demo-input w-full font-mono"
          />
        </div>
        <button type="button" (click)="sanitizeUrl()" class="btn btn-secondary w-full">
          Validate &amp; Clean URL
        </button>

        @if (sanitizedHtml()) {
          <div class="svc-result animate-in slide-in-from-bottom-2 duration-300">
            <span class="kv-key block mb-2">Sanitization Result</span>
            <code
              class="text-xs font-mono text-info break-all leading-relaxed font-bold tracking-tight"
              >{{ sanitizedHtml() }}</code
            >
          </div>
        }
        @if (sanitizedUrl() !== null) {
          <div
            class="svc-result animate-in fade-in duration-300 flex items-center justify-between font-black text-sm"
            [class.text-success]="sanitizedUrl()"
            [class.text-error]="!sanitizedUrl()"
          >
            <span>{{ sanitizedUrl() ?? 'URL rejected by policy' }}</span>
            @if (sanitizedUrl()) {
              <span>✅</span>
            } @else {
              <span>❌</span>
            }
          </div>
        }

        <div class="mt-4 p-4 bg-base-content/5 rounded-2xl border border-base-content/5">
          <span class="kv-key block mb-2">Live Sanitized Render</span>
          <div [safeHtml]="htmlInput()"></div>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class InputSanitizerCardComponent {
  protected readonly demo = SECURITY_SNIPPETS.inputSanitizer;
  private readonly sanitizerService = inject(InputSanitizerService);
  private readonly logService = inject(SecurityDemoLogService, { optional: true });

  readonly htmlInput = signal(
    '<b>Hello</b><script>alert("XSS")</script><img src=x onerror=alert(1)>',
  );
  readonly urlInput = signal('https://angular.dev');
  readonly sanitizedHtml = signal<string | null>(null);
  readonly sanitizedUrl = signal<string | null>(null);

  sanitizeHtml(): void {
    const clean = this.sanitizerService.sanitizeHtml(this.htmlInput());
    this.sanitizedHtml.set(clean);
    this.logService?.log(
      'Sanitizer',
      'HTML input sanitized (scripts/unsafe tags removed).',
      'success',
    );
  }

  escapeHtml(): void {
    const escaped = this.sanitizerService.escapeHtml(this.htmlInput());
    this.sanitizedHtml.set(escaped);
    this.logService?.log('Sanitizer', 'HTML input escaped for safe text rendering.', 'info');
  }

  sanitizeUrl(): void {
    const clean = this.sanitizerService.sanitizeUrl(this.urlInput());
    this.sanitizedUrl.set(clean);
    if (clean) {
      this.logService?.log('Sanitizer', `URL validated as safe: ${clean}`, 'success');
    } else {
      this.logService?.log('Sanitizer', 'URL rejected by security policy.', 'error');
    }
  }
}
