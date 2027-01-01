import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { injectPerformanceObserver } from '@angular-helpers/browser-web-apis';

interface LayoutShiftEntry extends PerformanceEntry {
  readonly value: number;
  readonly hadRecentInput: boolean;
}

interface EventTimingEntry extends PerformanceEntry {
  readonly interactionId: number;
}

interface ClsAccumulator {
  hasEntries: boolean;
  maxScore: number;
  windowScore: number;
  windowStart: number;
  lastEntryTime: number;
}

/**
 * Incrementally updates CLS session-window state for a batch of layout-shift entries.
 * Session window rules: gap < 1s between shifts, total duration <= 5s.
 * Excludes entries where hadRecentInput is true.
 */
function accumulateCls(state: ClsAccumulator, entries: PerformanceEntryList): number | null {
  if (entries.length === 0) {
    return state.hasEntries ? Math.max(state.maxScore, state.windowScore) : null;
  }

  state.hasEntries = true;

  for (const raw of entries) {
    const entry = raw as LayoutShiftEntry;
    if (entry.hadRecentInput) {
      continue;
    }

    const entryTime = entry.startTime;

    if (state.windowStart === -1) {
      state.windowStart = entryTime;
      state.windowScore = entry.value;
      state.lastEntryTime = entryTime;
    } else {
      const gapFromLast = entryTime - state.lastEntryTime;
      const durationFromStart = entryTime - state.windowStart;

      if (gapFromLast < 1000 && durationFromStart <= 5000) {
        state.windowScore += entry.value;
        state.lastEntryTime = entryTime;
      } else {
        state.maxScore = Math.max(state.maxScore, state.windowScore);
        state.windowStart = entryTime;
        state.windowScore = entry.value;
        state.lastEntryTime = entryTime;
      }
    }
  }

  return Math.max(state.maxScore, state.windowScore);
}

/**
 * Incrementally updates INP as the running maximum duration of event entries with interactionId > 0.
 */
function accumulateInp(currentMax: number | null, entries: PerformanceEntryList): number | null {
  let maxDuration = currentMax;

  for (const raw of entries) {
    const entry = raw as EventTimingEntry;
    if (entry.interactionId > 0 && (maxDuration === null || entry.duration > maxDuration)) {
      maxDuration = entry.duration;
    }
  }

  return maxDuration;
}

@Component({
  selector: 'app-vitals-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.vitals-inline]': "variant() === 'inline'",
    '(document:keydown.escape)': 'onEscapeKey($event)',
    '(document:click)': 'onClickOutside($event)',
  },
  template: `
    <button
      #toggleBtn
      type="button"
      (click)="toggle()"
      [attr.aria-expanded]="expanded()"
      [attr.aria-controls]="expanded() ? 'vitals-panel-content' : null"
      title="Core Web Vitals"
      class="vitals-toggle"
    >
      <svg
        aria-hidden="true"
        class="vitals-icon"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="2"
          d="M13 10V3L4 14h7v7l9-11h-7z"
        />
      </svg>
      <span class="vitals-toggle-label" [class.vitals-toggle-label-xl]="compactBelowXl()"
        >Vitals</span
      >
    </button>

    @if (expanded()) {
      <div
        id="vitals-panel-content"
        class="vitals-content"
        [class.vitals-content-inline]="variant() === 'inline'"
        role="region"
        aria-label="Core Web Vitals"
      >
        <div class="vitals-metric">
          <span class="vitals-label">LCP</span>
          <span class="vitals-value" [class]="lcpStatusClass()">
            @if (lcpMs() !== null) {
              {{ lcpFormatted() }}s
              <span class="vitals-rating">({{ lcpRatingLabel() }})</span>
            } @else {
              N/A
            }
          </span>
        </div>
        <div class="vitals-metric">
          <span class="vitals-label">CLS</span>
          <span class="vitals-value" [class]="clsStatusClass()">
            @if (clsScore() !== null) {
              {{ clsFormatted() }}
              <span class="vitals-rating">({{ clsRatingLabel() }})</span>
            } @else {
              N/A
            }
          </span>
        </div>
        <div class="vitals-metric">
          <span class="vitals-label">INP</span>
          <span class="vitals-value" [class]="inpStatusClass()">
            @if (inpMs() !== null) {
              {{ inpMs() }}ms
              <span class="vitals-rating">({{ inpRatingLabel() }})</span>
            } @else {
              N/A
            }
          </span>
        </div>
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      align-items: center;
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      font-size: 12px;
    }

    :host(.vitals-inline) {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      width: 100%;
    }

    .vitals-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 6px 10px;
      border: 1px solid var(--ah-border-subtle, var(--ah-border));
      border-radius: var(--ah-radius-lg);
      background: color-mix(in oklab, var(--ah-bg-elevated) 70%, transparent);
      color: var(--ah-text-main);
      cursor: pointer;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.25;
      white-space: nowrap;
      transition:
        background-color 0.2s ease,
        border-color 0.2s ease,
        color 0.2s ease;
    }

    .vitals-toggle:hover {
      background: var(--ah-bg-elevated);
      border-color: var(--ah-border-hover, var(--ah-border));
    }

    .vitals-toggle:focus-visible {
      outline: 2px solid var(--ah-primary, currentColor);
      outline-offset: 2px;
    }

    .vitals-icon {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      opacity: 0.85;
    }

    .vitals-toggle-label-xl {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border-width: 0;
    }

    @media (min-width: 1280px) {
      .vitals-toggle-label-xl {
        position: static;
        width: auto;
        height: auto;
        padding: 0;
        margin: 0;
        overflow: visible;
        clip: auto;
        white-space: normal;
      }
    }

    .vitals-content {
      position: absolute;
      top: calc(100% + 8px);
      right: 0;
      z-index: 50;
      padding: 12px 14px;
      border: 1px solid var(--ah-border);
      border-radius: var(--ah-radius-xl);
      background: color-mix(in oklab, var(--ah-bg-elevated) 96%, transparent);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-shadow: var(--ah-shadow-elevated);
      min-width: 210px;
      transform-origin: top right;
    }

    .vitals-content-inline {
      position: static;
      top: auto;
      right: auto;
      z-index: auto;
      margin-top: 8px;
      width: 100%;
      box-shadow: none;
    }

    .vitals-metric {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }

    .vitals-label {
      color: var(--ah-text-muted);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-size: 10px;
    }

    .vitals-value {
      display: inline-flex;
      align-items: baseline;
      gap: 4px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--ah-text-main);
      white-space: nowrap;
    }

    .vitals-rating {
      font-size: 10px;
      font-weight: 500;
      letter-spacing: 0.01em;
    }

    .vitals-good {
      color: var(--ah-success);
    }

    .vitals-needs-improvement {
      color: var(--ah-warning);
    }

    .vitals-poor {
      color: var(--ah-error);
    }
  `,
})
export class VitalsPanelComponent {
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly toggleBtn = viewChild<ElementRef<HTMLButtonElement>>('toggleBtn');

  readonly variant = input<'popover' | 'inline'>('popover');
  readonly compactBelowXl = input(false);
  protected readonly expanded = signal(false);

  private readonly lcpState = signal<number | null>(null);
  private readonly clsState = signal<number | null>(null);
  private readonly inpState = signal<number | null>(null);

  private readonly clsAccumulator: ClsAccumulator = {
    hasEntries: false,
    maxScore: 0,
    windowScore: 0,
    windowStart: -1,
    lastEntryTime: -1,
  };

  /** LCP: latest entry startTime in ms, null if no data */
  readonly lcpMs = this.lcpState.asReadonly();

  /** LCP formatted as seconds with 2 decimal places */
  readonly lcpFormatted = computed(() => {
    const ms = this.lcpMs();
    if (ms === null) return null;
    return (ms / 1000).toFixed(2);
  });

  /** CLS: max session-window score, null if no valid entries */
  readonly clsScore = this.clsState.asReadonly();

  /** CLS formatted to 2 decimal places */
  readonly clsFormatted = computed(() => {
    const score = this.clsScore();
    if (score === null) return null;
    return score.toFixed(2);
  });

  /** INP: max duration of interactions with interactionId > 0 */
  readonly inpMs = this.inpState.asReadonly();

  constructor() {
    injectPerformanceObserver({
      type: 'largest-contentful-paint',
      buffered: true,
      maxEntries: 0,
      onEntries: (entries) => {
        if (entries.length > 0) {
          this.lcpState.set(entries[entries.length - 1].startTime);
        }
      },
    });

    injectPerformanceObserver({
      type: 'layout-shift',
      buffered: true,
      maxEntries: 0,
      onEntries: (entries) => {
        this.clsState.set(accumulateCls(this.clsAccumulator, entries));
      },
    });

    injectPerformanceObserver({
      type: 'event',
      buffered: true,
      durationThreshold: 16,
      maxEntries: 0,
      onEntries: (entries) => {
        this.inpState.set(accumulateInp(this.inpState(), entries));
      },
    });
  }

  /** LCP status thresholds: good <= 2500ms, poor > 4000ms */
  readonly lcpStatusClass = computed(() => {
    const ms = this.lcpMs();
    if (ms === null) return '';
    if (ms <= 2500) return 'vitals-good';
    if (ms <= 4000) return 'vitals-needs-improvement';
    return 'vitals-poor';
  });

  /** CLS status thresholds: good <= 0.1, poor > 0.25 */
  readonly clsStatusClass = computed(() => {
    const score = this.clsScore();
    if (score === null) return '';
    if (score <= 0.1) return 'vitals-good';
    if (score <= 0.25) return 'vitals-needs-improvement';
    return 'vitals-poor';
  });

  /** INP status thresholds: good <= 200ms, poor > 500ms */
  readonly inpStatusClass = computed(() => {
    const ms = this.inpMs();
    if (ms === null) return '';
    if (ms <= 200) return 'vitals-good';
    if (ms <= 500) return 'vitals-needs-improvement';
    return 'vitals-poor';
  });

  readonly lcpRatingLabel = computed(() => this.statusClassToLabel(this.lcpStatusClass()));
  readonly clsRatingLabel = computed(() => this.statusClassToLabel(this.clsStatusClass()));
  readonly inpRatingLabel = computed(() => this.statusClassToLabel(this.inpStatusClass()));

  private statusClassToLabel(statusClass: string): string {
    switch (statusClass) {
      case 'vitals-good':
        return 'Good';
      case 'vitals-needs-improvement':
        return 'Needs improvement';
      case 'vitals-poor':
        return 'Poor';
      default:
        return '';
    }
  }

  protected toggle(): void {
    this.expanded.update((v) => !v);
  }

  protected onEscapeKey(event: Event): void {
    if (this.expanded()) {
      event.preventDefault();
      this.expanded.set(false);
      this.toggleBtn()?.nativeElement.focus();
    }
  }

  protected onClickOutside(event: Event): void {
    if (this.expanded() && !this.hostRef.nativeElement.contains(event.target as Node)) {
      this.expanded.set(false);
    }
  }
}
