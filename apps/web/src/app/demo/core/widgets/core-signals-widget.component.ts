import { Component, effect, signal } from '@angular/core';
import { debouncedSignal, previousSignal } from '@angular-helpers/core';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { CORE_SNIPPETS } from '../core.snippets';

@Component({
  selector: 'app-core-signals-widget',
  imports: [DemoCardComponent],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo" data-testid="core-signals-card">
      <div class="flex flex-col gap-4">
        <div class="flex flex-col gap-2">
          <label for="core-signal-query" class="text-xs font-semibold text-base-content/85">
            Source Signal Value
          </label>
          <input
            id="core-signal-query"
            type="text"
            class="input input-bordered w-full bg-base-100 text-sm text-base-content"
            [value]="query()"
            placeholder="Type a search term..."
            (input)="onQueryInput($event)"
          />
        </div>

        <div
          class="flex flex-wrap items-center gap-2"
          role="group"
          aria-labelledby="core-debounce-delay-label"
        >
          <span id="core-debounce-delay-label" class="text-xs font-semibold text-base-content/75"
            >Debounce delay:</span
          >
          @for (ms of delayOptions; track ms) {
            <button
              type="button"
              [attr.aria-pressed]="delayMs() === ms"
              class="px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
              [class.bg-primary]="delayMs() === ms"
              [class.text-primary-content]="delayMs() === ms"
              [class.border-primary]="delayMs() === ms"
              [class.bg-base-200]="delayMs() !== ms"
              [class.text-base-content]="delayMs() !== ms"
              [class.border-base-content/15]="delayMs() !== ms"
              (click)="delayMs.set(ms)"
            >
              {{ ms }}ms
            </button>
          }
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs font-semibold text-base-content/75">Presets:</span>
          @for (preset of queryPresets; track preset) {
            <button
              type="button"
              class="px-2.5 py-1 rounded-lg text-xs font-medium bg-base-200 hover:bg-base-300 border border-base-content/15 text-base-content transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
              (click)="applyPreset(preset)"
            >
              {{ preset }}
            </button>
          }
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
            <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1">
              Raw Signal
            </div>
            <code
              class="text-sm font-mono font-bold text-base-content break-all"
              data-testid="core-raw-value"
            >
              {{ query() || '(empty)' }}
            </code>
            <div class="text-[11px] text-text-muted mt-1">Updates: {{ rawUpdates() }}</div>
          </div>

          <div class="rounded-xl bg-base-100/90 border border-primary/25 p-3">
            <div class="text-[11px] font-semibold text-primary uppercase tracking-wider mb-1">
              Debounced
            </div>
            <code
              class="text-sm font-mono font-bold text-primary break-all"
              data-testid="core-debounced-value"
            >
              {{ debouncedQuery() || '(empty)' }}
            </code>
            <div class="text-[11px] text-text-muted mt-1">Emissions: {{ debouncedUpdates() }}</div>
          </div>

          <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
            <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1">
              Previous
            </div>
            <code
              class="text-sm font-mono font-bold text-secondary break-all"
              data-testid="core-previous-value"
            >
              {{ previousQuery() || '(initial)' }}
            </code>
            <div class="text-[11px] text-text-muted mt-1">Zero effect() overhead</div>
          </div>
        </div>
      </div>
    </app-demo-card>
  `,
})
export class CoreSignalsWidgetComponent {
  protected readonly demo = CORE_SNIPPETS.signalOperators;

  protected readonly delayOptions = [150, 300, 600] as const;
  protected readonly queryPresets = ['angular', 'signals', 'worker-pool', 'zoneless'] as const;

  protected readonly query = signal('signals');
  protected readonly delayMs = signal<number>(300);
  protected readonly debouncedQuery = debouncedSignal(this.query, this.delayMs);
  protected readonly previousQuery = previousSignal(this.query, { initialValue: '(initial)' });

  protected readonly rawUpdates = signal(1);
  protected readonly debouncedUpdates = signal(0);

  constructor() {
    effect(() => {
      this.debouncedQuery();
      this.debouncedUpdates.update((n) => n + 1);
    });
  }

  protected onQueryInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.query.set(value);
    this.rawUpdates.update((n) => n + 1);
  }

  protected applyPreset(value: string): void {
    this.query.set(value);
    this.rawUpdates.update((n) => n + 1);
  }
}
