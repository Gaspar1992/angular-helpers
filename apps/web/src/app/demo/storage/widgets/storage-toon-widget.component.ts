import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  type OnDestroy,
  signal,
} from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { serializeData } from '@angular-helpers/storage/worker';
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
  readonly toonFallbackToJson = signal<boolean>(false);
  readonly toonBytes = signal<number>(0);
  readonly jsonBytes = signal<number>(0);
  readonly toonRatio = computed(() => {
    if (this.toonParseError() !== null) return 0;
    const json = this.jsonBytes();
    const toon = this.toonBytes();
    if (json === 0) return 0;
    return Math.round((toon / json) * 100);
  });
  readonly savingPercent = computed(() => {
    if (this.toonParseError() !== null || this.jsonBytes() === 0) return 0;
    return 100 - this.toonRatio();
  });
  readonly jsonBarPercent = computed(() => {
    if (this.toonParseError() !== null) return 0;
    const json = this.jsonBytes();
    const toon = this.toonBytes();
    const max = Math.max(json, toon);
    if (max === 0) return 0;
    return Math.round((json / max) * 100);
  });
  readonly toonBarPercent = computed(() => {
    if (this.toonParseError() !== null) return 0;
    const json = this.jsonBytes();
    const toon = this.toonBytes();
    const max = Math.max(json, toon);
    if (max === 0) return 0;
    return Math.round((toon / max) * 100);
  });

  private readonly textEncoder = new TextEncoder();
  private toonCalcSeq = 0;
  private isDestroyed = false;

  constructor(
    private readonly serializeToonFn: (data: unknown) => Promise<string> = (data) =>
      serializeData(data, true),
  ) {}

  async calculateSerializationWeights(value: string): Promise<void> {
    const requestSeq = ++this.toonCalcSeq;

    if (!value.trim()) {
      this.toonParseError.set('Enter valid JSON to calculate byte metrics.');
      this.toonFallbackToJson.set(false);
      this.jsonBytes.set(0);
      this.toonBytes.set(0);
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch (error: unknown) {
      this.toonParseError.set(extractErrorMessage(error, 'Invalid JSON syntax.'));
      this.toonFallbackToJson.set(false);
      this.jsonBytes.set(0);
      this.toonBytes.set(0);
      return;
    }

    const jsonStr = JSON.stringify(parsed);
    const jsonByteCount = this.textEncoder.encode(jsonStr).length;

    try {
      const toonStr = await this.serializeToonFn(parsed);
      if (this.isDestroyed || requestSeq !== this.toonCalcSeq) {
        return;
      }

      let fellBackToJson = false;
      if (toonStr === jsonStr) {
        if (parsed !== null && typeof parsed === 'object') {
          fellBackToJson = true;
        } else {
          const probe = await this.serializeToonFn({ _toonProbe: 1 });
          if (this.isDestroyed || requestSeq !== this.toonCalcSeq) {
            return;
          }
          fellBackToJson = probe === '{"_toonProbe":1}';
        }
      }

      this.jsonBytes.set(jsonByteCount);
      this.toonBytes.set(this.textEncoder.encode(toonStr).length);
      this.toonFallbackToJson.set(fellBackToJson);
      this.toonParseError.set(null);
    } catch {
      if (this.isDestroyed || requestSeq !== this.toonCalcSeq) {
        return;
      }
      this.jsonBytes.set(jsonByteCount);
      this.toonBytes.set(jsonByteCount);
      this.toonFallbackToJson.set(true);
      this.toonParseError.set(null);
    }
  }

  destroy(): void {
    this.isDestroyed = true;
    this.toonCalcSeq++;
  }
}

@Component({
  selector: 'app-storage-toon-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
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
            class="textarea textarea-bordered h-[260px] font-mono text-xs focus:border-border-control-primary"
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
          @if (current().toonFallbackToJson()) {
            <app-demo-status-banner
              class="mt-4"
              tone="warning"
              title="TOON encoder unavailable"
              message="@toon-format/toon could not be loaded; serializeData fell back to standard JSON output."
              testId="toon-fallback-banner"
            />
          } @else {
            <div
              class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/10 px-4 py-3 text-xs font-mono"
            >
              <span>JSON: {{ current().jsonBytes() }} bytes</span>
              <span class="text-primary font-black">
                @if (current().savingPercent() > 0) {
                  TOON: {{ current().toonBytes() }} bytes ({{ current().savingPercent() }}% saved)
                } @else if (current().savingPercent() < 0) {
                  TOON: {{ current().toonBytes() }} bytes (+{{ -current().savingPercent() }}%
                  overhead)
                } @else {
                  TOON: {{ current().toonBytes() }} bytes (equal)
                }
              </span>
            </div>
          }
        }
      </div>
    </app-demo-card>
  `,
})
export class StorageToonWidgetComponent implements OnDestroy {
  protected readonly demo = STORAGE_SNIPPETS.toon;
  readonly state = input<StorageToonState | undefined>(undefined);
  private readonly fallbackState = new StorageToonState();

  constructor() {
    effect(() => {
      if (!this.state()) {
        void this.fallbackState.calculateSerializationWeights(this.fallbackState.toonModel());
      }
    });
  }

  protected current(): StorageToonState {
    return this.state() ?? this.fallbackState;
  }

  ngOnDestroy(): void {
    this.fallbackState.destroy();
  }
}
