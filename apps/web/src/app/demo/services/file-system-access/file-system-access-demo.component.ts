import { Component, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FileSystemAccessService, PermissionsService } from '@angular-helpers/browser-web-apis';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { BROWSER_API_SNIPPETS } from '../../browser-apis/browser-apis.snippets';

@Component({
  selector: 'app-file-system-access-demo',
  providers: [PermissionsService, FileSystemAccessService],
  imports: [DecimalPipe, DemoCardComponent],
  styleUrls: ['../demo.styles.css'],
  template: `
    <app-demo-card [demo]="demo" cardClass="svc-card">
      <ng-container demo-badges>
        @if (supported) {
          <span class="badge badge-success font-black">supported</span>
        } @else {
          <span class="badge badge-warning font-black">Chrome/Edge only</span>
        }
        <span class="badge badge-info font-black">secure context</span>
      </ng-container>

      <div class="svc-controls mb-8">
        <button class="btn btn-primary font-black" (click)="openFiles()" [disabled]="!supported">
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

            <span class="block mt-6 text-xs font-bold uppercase tracking-wider text-base-content/70"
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

      @if (!supported) {
        <div class="feedback feedback-info mt-8">
          <span class="text-2xl">ℹ️</span>
          <span>Available in Chromium-based browsers on desktop platforms.</span>
        </div>
      }
    </app-demo-card>
  `,
})
export class FileSystemAccessDemoComponent {
  readonly demo = BROWSER_API_SNIPPETS['file-system-access'];
  private readonly svc = inject(FileSystemAccessService);

  readonly supported = this.svc.isSupported();
  readonly openedFiles = signal<Array<{ name: string; size: number; preview: string }>>([]);

  async openFiles(): Promise<void> {
    if (!this.supported) return;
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
    } catch {
      // user cancelled or unsupported
    }
  }
}
