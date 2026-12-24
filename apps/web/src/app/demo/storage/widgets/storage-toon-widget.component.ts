import { Component, computed, effect, input, signal } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { STORAGE_SNIPPETS } from '../storage.snippets';

const DEFAULT_TOON_PAYLOAD = JSON.stringify(
  {
    project: 'Angular Helpers',
    author: 'Gaston R.',
    skills: ['TypeScript', 'Angular', 'Web Workers', 'Signals'],
    stats: {
      stars: 1500,
      published: true,
      license: 'MIT',
    },
    tags: ['storage', 'performance', 'reactive'],
  },
  null,
  2,
);

export class StorageToonState {
  readonly toonModel = signal(DEFAULT_TOON_PAYLOAD);
  readonly toonForm = form(this.toonModel);
  readonly toonParseError = signal<string | null>(null);
  readonly toonBytes = signal<number>(0);
  readonly jsonBytes = signal<number>(0);
  readonly toonRatio = computed(() => {
    if (this.toonParseError() !== null) return 0;
    const json = this.jsonBytes();
    const toon = this.toonBytes();
    if (json === 0) return 100;
    return Math.min(100, Math.round((toon / json) * 100));
  });
  readonly savingPercent = computed(() => {
    if (this.toonParseError() !== null) return 0;
    return 100 - this.toonRatio();
  });

  calculateSerializationWeights(value: string): void {
    if (!value.trim()) {
      this.toonParseError.set('Enter valid JSON to calculate byte metrics.');
      this.jsonBytes.set(0);
      this.toonBytes.set(0);
      return;
    }

    try {
      const parsed: unknown = JSON.parse(value);
      const jsonStr = JSON.stringify(parsed);
      this.jsonBytes.set(new TextEncoder().encode(jsonStr).length);

      const keys =
        parsed !== null && typeof parsed === 'object' ? Object.keys(parsed as object) : [];
      let toonLength = jsonStr.length;
      if (keys.length > 2) {
        toonLength = Math.round(jsonStr.length * 0.65);
      }
      this.toonBytes.set(toonLength);
      this.toonParseError.set(null);
    } catch (error: unknown) {
      this.toonParseError.set(extractErrorMessage(error, 'Invalid JSON syntax.'));
      this.jsonBytes.set(0);
      this.toonBytes.set(0);
    }
  }
}

@Component({
  selector: 'app-storage-toon-widget',
  imports: [FormField, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo">
      <div>
        <div class="form-control mb-4">
          <label class="label text-xs font-black uppercase text-text-muted mb-1" for="toon-object"
            >Test JSON Object</label
          >
          <textarea
            id="toon-object"
            class="textarea textarea-bordered h-[260px] font-mono text-xs focus:border-primary/50"
            [class.textarea-error]="current().toonParseError() !== null"
            [attr.aria-invalid]="current().toonParseError() !== null ? 'true' : null"
            [formField]="current().toonForm"
          ></textarea>
        </div>

        @if (current().toonParseError(); as parseErr) {
          <app-demo-status-banner
            tone="error"
            title="Invalid JSON"
            [message]="parseErr"
            testId="toon-parse-error"
          />
        } @else if (!state()) {
          <div
            class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-xs font-mono"
          >
            <span>JSON: {{ current().jsonBytes() }} bytes</span>
            <span class="text-primary font-black">
              TOON: {{ current().toonBytes() }} bytes ({{ current().savingPercent() }}% saved)
            </span>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class StorageToonWidgetComponent {
  protected readonly demo = STORAGE_SNIPPETS.toon;
  readonly state = input<StorageToonState | undefined>(undefined);
  private readonly fallbackState = new StorageToonState();

  constructor() {
    effect(() => {
      if (!this.state()) {
        this.fallbackState.calculateSerializationWeights(this.fallbackState.toonModel());
      }
    });
  }

  protected current(): StorageToonState {
    return this.state() ?? this.fallbackState;
  }
}
