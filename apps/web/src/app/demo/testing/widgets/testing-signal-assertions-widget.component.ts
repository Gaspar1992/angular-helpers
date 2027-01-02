import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CodeBlockComponent } from '../../../shared/components/code-block/code-block.component';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { TESTING_SNIPPETS } from '../testing.snippets';

interface SignalAssertionResult {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export function buildSignalAssertionsSnippetBody(recorded: readonly number[]): string {
  const normalized = recorded.length > 0 ? recorded : [0];
  const initialValue = normalized[0];
  const transitions = normalized.slice(1);
  const emissionsJson = JSON.stringify(normalized);
  const stepLines = transitions
    .map((val) => `withFlushedEffects(() => count.set(${val}));`)
    .join('\n');
  const flushSection = stepLines ? `\n${stepLines}` : '';

  return `const count = createMockSignal(${initialValue});
const emissions: number[] = [];
TestBed.runInInjectionContext(() => {
  effect(() => emissions.push(count()));
});
TestBed.tick();${flushSection}
expect(emissions).toEqual(${emissionsJson});`;
}

@Component({
  selector: 'app-testing-signal-assertions-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, CodeBlockComponent],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo" data-testid="testing-signals-card">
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
            class="btn btn-ghost btn-sm border border-border-control"
            (click)="emitDelta(-1)"
          >
            Emit -1
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm border border-border-control"
            data-testid="testing-emit-batch"
            (click)="emitSequence([5, 10, 15])"
          >
            Emit [5, 10, 15]
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm text-base-content border border-border-control"
            (click)="resetSignalStream()"
          >
            Reset
          </button>
        </div>

        <div class="rounded-xl bg-base-100/90 border border-base-content/10 p-3">
          <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider mb-1.5">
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

        <div class="flex flex-col gap-2" aria-live="polite" data-testid="testing-assertions-list">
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

        @if (showSnippet()) {
          <div class="flex flex-col gap-2" data-testid="testing-signals-snippet">
            <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
              Generated Vitest Assertions
            </div>
            <app-code-block
              [code]="scopedSnippet()"
              language="typescript"
              filename="signal-assertions.spec.ts"
            />
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class TestingSignalAssertionsWidgetComponent {
  protected readonly demo = TESTING_SNIPPETS.signalAssertions;
  readonly showSnippet = input(true);

  protected readonly countSignal = signal(0);
  readonly emissions = signal<readonly number[]>([0]);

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

  protected readonly scopedSnippet = computed(() => {
    const assertionBlock = buildSignalAssertionsSnippetBody(this.emissions());
    return `import { effect } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createMockSignal, withFlushedEffects } from '@angular-helpers/testing';

${assertionBlock}`;
  });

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
