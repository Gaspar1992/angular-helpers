import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FileSystemAccessService, PermissionsService } from '@angular-helpers/browser-web-apis';
import { ApiSupportBannerComponent } from '../../shared/api-support-banner.component';
import { type NormalizedApiError, normalizeApiError } from '../../shared/api-error-normalizer';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-file-system-access-demo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [PermissionsService, FileSystemAccessService],
  imports: [DemoCardComponent, DecimalPipe, ApiSupportBannerComponent],
  host: { class: 'demo-surface' },
  template: `
    <app-demo-card [demo]="demo">
      <app-api-support-banner
        [embedded]="true"
        apiName="File System Access"
        icon="📁"
        titleId="fs-acc-title"
        description="Interact with the local file system using native system dialogs for a high-performance, OS-integrated experience."
        [supported]="supported"
        mdnUrl="https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API"
        unsupportedMessage="Available in Chromium-based browsers on desktop platforms over a secure context."
        [error]="error()"
        (retry)="openFiles()"
        (resetError)="resetError()"
      >
        <div apiControls class="svc-controls mb-8">
          <button
            type="button"
            class="btn btn-primary font-black"
            (click)="openFiles()"
            [disabled]="!supported"
          >
            Select Local Files
          </button>
        </div>

        <div class="space-y-6">
          @for (file of openedFiles(); track file.name) {
            <div class="svc-result animate-in zoom-in-95 duration-500 shadow-xl">
              <div class="kv-row">
                <span class="kv-key">Resource Name</span>
                <span class="kv-val text-primary">{{ file.name }}</span>
              </div>
              <div class="kv-row">
                <span class="kv-key">Binary Size</span>
                <span class="kv-val text-secondary">{{ file.size | number }} bytes</span>
              </div>

              <span
                class="block mt-6 text-xs font-bold uppercase tracking-wider text-base-content/70"
                >Content Buffer Preview</span
              >
              <div
                class="mono-block font-black text-xs text-base-content/70 italic bg-base-content/5 p-5 rounded-xl border border-base-content/5 shadow-inner"
              >
                "{{ file.preview }}{{ file.preview.length >= 300 ? '...' : '' }}"
              </div>
            </div>
          }

          @if (supported && openedFiles().length === 0) {
            <div
              class="py-12 text-center bg-base-content/5 rounded-3xl border border-dashed border-base-content/10 shadow-inner"
            >
              <p class="text-[10px] font-black uppercase tracking-widest text-text-muted italic">
                Awaiting file input
              </p>
            </div>
          }
        </div>
      </app-api-support-banner>
    </app-demo-card>
  `,
})
export class FileSystemAccessDemoComponent {
  protected readonly demo = BROWSER_API_SNIPPETS['file-system-access'];
  private readonly svc = inject(FileSystemAccessService);

  readonly supported = this.svc.isSupported();
  readonly openedFiles = signal<Array<{ name: string; size: number; preview: string }>>([]);
  readonly error = signal<NormalizedApiError | null>(null);

  async openFiles(): Promise<void> {
    if (!this.supported) return;
    this.error.set(null);
    try {
      const files = await this.svc.openFile({ multiple: true });
      const result = await Promise.all(
        files.map(async (f) => ({
          name: f.name,
          size: f.size,
          preview: (await f.text()).substring(0, 300),
        })),
      );
      this.openedFiles.set(result);
    } catch (err) {
      this.error.set(normalizeApiError(err, 'File System Access'));
    }
  }

  resetError(): void {
    this.error.set(null);
  }
}
