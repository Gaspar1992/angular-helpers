import { Component, computed, inject, signal } from '@angular/core';
import { createUniversalLocation, createUniversalNavigator } from '@angular-helpers/core';
import { CodeBlockComponent } from '../../docs/shared/code-block/code-block.component';
import { DemoCardComponent } from '../shared/demo-card.component';
import { DemoDeepLinkService } from '../shared/demo-deep-link.service';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { TESTING_SNIPPETS } from './testing.snippets';

interface SignalAssertionResult {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

@Component({
  selector: 'app-testing-demo',
  imports: [DemoHeroComponent, DemoCardComponent, CodeBlockComponent],
  template: `
    <div class="demo-page flex flex-col gap-6">
      <app-demo-hero
        icon="🧪"
        eyebrow="@angular-helpers/testing"
        title="Testing Utilities Playground"
        subtitle="Trigger deterministic browser API mocks and verify Angular Signal state streams without mutating globalThis."
        [tags]="[
          { label: 'provideBrowserApiMocks()', tone: 'primary' },
          { label: 'createMockStorage()', tone: 'secondary' },
          { label: 'createMockSignal()', tone: 'accent' },
          { label: 'withFlushedEffects()', tone: 'success' },
        ]"
      />

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <!-- 1. Mock Browser APIs Workbench -->
        <app-demo-card [demo]="snippets.browserApiMocks" data-testid="testing-mocks-card">
          <div class="flex flex-col gap-4">
            <!-- Navigator & Location toggles -->
            <div class="flex flex-wrap items-center gap-3">
              <button
                type="button"
                class="px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                [class.bg-success/15]="mockOnline()"
                [class.text-success]="mockOnline()"
                [class.border-success/35]="mockOnline()"
                [class.bg-error/15]="!mockOnline()"
                [class.text-error]="!mockOnline()"
                [class.border-error/35]="!mockOnline()"
                data-testid="testing-toggle-online"
                (click)="toggleOnline()"
              >
                navigator.onLine: {{ mockOnline() ? 'true (Online)' : 'false (Offline)' }}
              </button>

              <div class="flex items-center gap-2 flex-1 min-w-[180px]">
                <label
                  for="testing-pathname-select"
                  class="text-xs font-semibold text-base-content/80 shrink-0"
                >
                  location.pathname
                </label>
                <select
                  id="testing-pathname-select"
                  class="select select-bordered select-sm bg-base-100 text-xs flex-1"
                  [value]="mockPathname()"
                  (change)="onPathnameChange($event)"
                >
                  <option value="/dashboard">/dashboard</option>
                  <option value="/settings/profile">/settings/profile</option>
                  <option value="/checkout">/checkout</option>
                </select>
              </div>
            </div>

            <!-- In-Memory Mock Storage -->
            <div
              class="rounded-xl bg-base-100/90 border border-base-content/10 p-4 flex flex-col gap-3"
            >
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-bold uppercase tracking-wider text-text-muted m-0">
                  In-Memory Mock localStorage ({{ storageEntries().length }} keys)
                </h3>
                <button
                  type="button"
                  class="text-xs font-semibold text-error hover:underline bg-transparent border-0 cursor-pointer"
                  [disabled]="storageEntries().length === 0"
                  (click)="clearStorage()"
                >
                  Clear all
                </button>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                <input
                  type="text"
                  aria-label="Mock storage key"
                  class="input input-bordered input-sm bg-base-200 text-xs"
                  placeholder="Key (e.g. theme)"
                  [value]="storageKeyInput()"
                  (input)="storageKeyInput.set($any($event.target).value)"
                />
                <input
                  type="text"
                  aria-label="Mock storage value"
                  class="input input-bordered input-sm bg-base-200 text-xs"
                  placeholder="Value (e.g. dark)"
                  [value]="storageValueInput()"
                  (input)="storageValueInput.set($any($event.target).value)"
                />
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  data-testid="testing-add-storage"
                  (click)="setStorageItem()"
                >
                  setItem()
                </button>
              </div>

              @if (storageEntries().length === 0) {
                <p class="text-xs text-text-muted m-0">Mock storage is empty.</p>
              } @else {
                <ul class="list-none p-0 m-0 flex flex-col gap-1.5">
                  @for (entry of storageEntries(); track entry.key) {
                    <li
                      class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-base-200/70 text-xs font-mono"
                    >
                      <span class="truncate">
                        <span class="text-primary">{{ entry.key }}</span> = "{{ entry.value }}"
                      </span>
                      <button
                        type="button"
                        class="text-[11px] font-sans font-semibold text-text-muted hover:text-error bg-transparent border-0 cursor-pointer"
                        [attr.aria-label]="'Remove ' + entry.key"
                        (click)="removeStorageItem(entry.key)"
                      >
                        Remove
                      </button>
                    </li>
                  }
                </ul>
              }
            </div>

            <!-- Simulated Consumer Output -->
            <div class="rounded-xl bg-base-200/60 border border-base-content/10 p-3 text-xs">
              <div class="font-bold text-base-content mb-1">Simulated Service Output</div>
              <div class="font-mono text-base-content/80" data-testid="testing-mock-summary">
                {{ simulatedServiceSummary() }}
              </div>
            </div>
          </div>
        </app-demo-card>

        <!-- 2. Signal Stream Assertions -->
        <app-demo-card [demo]="snippets.signalAssertions" data-testid="testing-signals-card">
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                data-testid="testing-emit-increment"
                (click)="emitDelta(1)"
              >
                Emit +1
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm border border-base-content/15"
                (click)="emitDelta(-1)"
              >
                Emit -1
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm border border-base-content/15"
                data-testid="testing-emit-batch"
                (click)="emitSequence([5, 10, 15])"
              >
                Emit [5, 10, 15]
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm text-base-content border border-base-content/15"
                (click)="resetSignalStream()"
              >
                Reset
              </button>
            </div>

            <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
              <div
                class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1.5"
              >
                Recorded Emissions
              </div>
              <div class="flex flex-wrap gap-1.5" data-testid="testing-emissions-list">
                @for (val of emissions(); track $index) {
                  <span
                    class="px-2 py-0.5 rounded-md text-xs font-mono font-bold bg-primary/10 text-primary border border-primary/25"
                  >
                    {{ val }}
                  </span>
                }
              </div>
            </div>

            <div
              class="flex flex-col gap-2"
              aria-live="polite"
              data-testid="testing-assertions-list"
            >
              @for (check of assertionResults(); track check.name) {
                <div
                  class="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-base-100/90 border border-base-content/10 text-xs"
                >
                  <div class="min-w-0">
                    <div class="font-mono font-semibold text-base-content truncate">
                      {{ check.name }}
                    </div>
                    <div class="text-[11px] text-text-muted">{{ check.detail }}</div>
                  </div>
                  <span
                    class="shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold"
                    [class.bg-success/15]="check.passed"
                    [class.text-success]="check.passed"
                    [class.bg-error/15]="!check.passed"
                    [class.text-error]="!check.passed"
                  >
                    {{ check.passed ? 'PASS' : 'FAIL' }}
                  </span>
                </div>
              }
            </div>
          </div>
        </app-demo-card>
      </div>

      <!-- Generated TestBed Setup Snippet -->
      <app-demo-card [demo]="snippets.vitestSnippet" data-testid="testing-snippet-card">
        <app-code-block
          [code]="generatedTestSnippet()"
          language="typescript"
          filename="my-service.spec.ts"
        />
      </app-demo-card>
    </div>
  `,
})
export class TestingDemoComponent {
  private readonly deepLink = inject(DemoDeepLinkService);
  protected readonly snippets = TESTING_SNIPPETS;

  constructor() {
    this.deepLink.connect({ section: 'testing' });
  }
  protected readonly mockOnline = signal(true);
  protected readonly mockPathname = signal('/dashboard');

  protected readonly storageKeyInput = signal('locale');
  protected readonly storageValueInput = signal('en-US');
  private readonly storageMap = signal<Readonly<Record<string, string>>>({
    theme: 'dark',
    token: 'mock-jwt-123',
  });

  protected readonly storageEntries = computed(() =>
    Object.entries(this.storageMap()).map(([key, value]) => ({ key, value })),
  );

  protected readonly simulatedServiceSummary = computed(() => {
    const nav = { ...createUniversalNavigator(), onLine: this.mockOnline() };
    const loc = { ...createUniversalLocation(), pathname: this.mockPathname() };
    const theme = this.storageMap()['theme'] ?? 'unset';
    return `online=${nav.onLine} · path="${loc.pathname}" · storage.theme="${theme}"`;
  });

  protected readonly countSignal = signal(0);
  protected readonly emissions = signal<readonly number[]>([0]);

  protected readonly assertionResults = computed<readonly SignalAssertionResult[]>(() => {
    const log = this.emissions();
    const latest = log[log.length - 1] ?? 0;
    const isMonotonic = log.every((val, idx) => idx === 0 || val >= log[idx - 1]);

    return [
      {
        name: 'expect(emissions.length).toBeGreaterThan(1)',
        passed: log.length > 1,
        detail: `Observed ${log.length} emission(s)`,
      },
      {
        name: 'expect(count()).toBe(latestEmission)',
        passed: this.countSignal() === latest,
        detail: `count() = ${this.countSignal()}, latest = ${latest}`,
      },
      {
        name: 'expect(emissions).toBeMonotonicNonDecreasing()',
        passed: isMonotonic,
        detail: isMonotonic
          ? 'Sequence never decreased'
          : 'Detected a decrement in the emission stream',
      },
    ];
  });

  protected readonly generatedTestSnippet = computed(() => {
    const storageJson = JSON.stringify(this.storageMap(), null, 6);
    const recorded = this.emissions();
    const initialValue = recorded[0] ?? 0;
    const transitions = recorded.slice(1);
    const emissionsJson = JSON.stringify(recorded);
    const stepLines = transitions
      .map((val) => `withFlushedEffects(() => count.set(${val}));`)
      .join('\n');
    const flushSection = stepLines ? `\n${stepLines}` : '';
    return `import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  provideBrowserApiMocks,
  createMockSignal,
  withFlushedEffects,
} from '@angular-helpers/testing';

TestBed.configureTestingModule({
  providers: [
    provideBrowserApiMocks({
      navigator: { onLine: ${this.mockOnline()} },
      location: { pathname: '${this.mockPathname()}' },
      localStorage: ${storageJson},
    }),
  ],
});

const count = createMockSignal(${initialValue});
const emissions: number[] = [];
TestBed.runInInjectionContext(() => {
  effect(() => emissions.push(count()));
});
TestBed.flushEffects();${flushSection}
expect(emissions).toEqual(${emissionsJson});`;
  });

  protected toggleOnline(): void {
    this.mockOnline.update((online) => !online);
  }

  protected onPathnameChange(event: Event): void {
    this.mockPathname.set((event.target as HTMLSelectElement).value);
  }

  protected setStorageItem(): void {
    const key = this.storageKeyInput().trim();
    if (!key) return;
    const value = this.storageValueInput();
    this.storageMap.update((prev) => ({ ...prev, [key]: value }));
    this.storageKeyInput.set('');
    this.storageValueInput.set('');
  }

  protected removeStorageItem(key: string): void {
    this.storageMap.update((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  protected clearStorage(): void {
    this.storageMap.set({});
  }

  protected emitDelta(delta: number): void {
    const next = this.countSignal() + delta;
    this.countSignal.set(next);
    this.emissions.update((log) => [...log.slice(-9), next]);
  }

  protected emitSequence(values: readonly number[]): void {
    if (values.length === 0) return;
    this.countSignal.set(values[values.length - 1]);
    this.emissions.update((log) => [...log, ...values].slice(-10));
  }

  protected resetSignalStream(): void {
    this.countSignal.set(0);
    this.emissions.set([0]);
  }
}
