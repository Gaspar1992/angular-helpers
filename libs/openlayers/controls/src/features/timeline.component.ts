import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { OlTimeService } from '@angular-helpers/openlayers/core';
import type { TimelinePosition } from '../models/timeline.types';
import { OL_CONTROL_TOKENS } from '../styles/control-tokens';

const DEFAULT_DATE_TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

const defaultFormatLabel = (time: number): string => DEFAULT_DATE_TIME_FORMATTER.format(time);

/**
 * A premium, reactive visual timeline component for OpenLayers.
 * Orchestrates time-series animations by binding directly to OlTimeService.
 *
 * Uses native controls, CSS grid/flex layouts, and a sleek glassmorphic theme.
 * Completely free of CommonModule or FormsModule dependencies for maximum performance.
 *
 * @usageNotes
 * ```html
 * <ol-timeline
 *   [startTime]="1700000000000"
 *   [endTime]="1700086400000"
 *   [playSpeed]="60"
 *   [loop]="true"
 *   position="bottom-center">
 * </ol-timeline>
 * ```
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-timeline',
  imports: [],
  template: `
    <div
      class="ol-timeline"
      [class.ol-timeline--top-left]="position() === 'top-left'"
      [class.ol-timeline--top-center]="position() === 'top-center'"
      [class.ol-timeline--top-right]="position() === 'top-right'"
      [class.ol-timeline--bottom-left]="position() === 'bottom-left'"
      [class.ol-timeline--bottom-center]="position() === 'bottom-center'"
      [class.ol-timeline--bottom-right]="position() === 'bottom-right'"
    >
      <div class="ol-timeline__controls">
        <button
          type="button"
          class="ol-timeline__btn ol-timeline__btn--play"
          (click)="togglePlay()"
          [attr.aria-label]="isPlaying() ? 'Pause animation' : 'Play animation'"
        >
          @if (isPlaying()) {
            <!-- Pause Icon -->
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
            </svg>
          } @else {
            <!-- Play Icon -->
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          }
        </button>

        <span class="ol-timeline__time-display">
          {{ formattedTime() }}
        </span>
      </div>

      <span class="ol-timeline__sr-only" role="status" aria-live="polite" aria-atomic="true">
        {{ playbackStatus() }}
      </span>

      <div class="ol-timeline__slider-container">
        <input
          type="range"
          class="ol-timeline__slider"
          [min]="startTime()"
          [max]="endTime()"
          [step]="effectiveStep()"
          [value]="currentTime()"
          (input)="onScrub($event)"
          (keydown)="onSliderKeydown($event)"
          aria-label="Timeline progress slider"
          [attr.aria-valuetext]="formattedTime()"
        />
      </div>

      <div class="ol-timeline__settings">
        <select
          class="ol-timeline__speed-select"
          [value]="speed()"
          (change)="onSpeedChange($event)"
          aria-label="Playback speed multiplier"
        >
          <option [value]="1">1x (Real)</option>
          <option [value]="5">5x</option>
          <option [value]="10">10x</option>
          <option [value]="30">30x</option>
          <option [value]="60">60x (1m/s)</option>
          <option [value]="300">300x (5m/s)</option>
          <option [value]="3600">3600x (1h/s)</option>
        </select>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .ol-timeline {
        position: absolute;
        display: flex;
        align-items: center;
        gap: 16px;
        padding: 8px 16px;
        background: ${OL_CONTROL_TOKENS.bg};
        backdrop-filter: blur(12px) saturate(160%);
        -webkit-backdrop-filter: blur(12px) saturate(160%);
        border: 1px solid ${OL_CONTROL_TOKENS.borderColor};
        border-radius: 24px;
        box-shadow: ${OL_CONTROL_TOKENS.shadow};
        color: ${OL_CONTROL_TOKENS.color};
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 13px;
        z-index: 10;
        width: calc(100% - 32px);
        max-width: 600px;
        box-sizing: border-box;
      }

      /* Placements */
      .ol-timeline--top-left {
        top: 12px;
        left: 12px;
      }

      .ol-timeline--top-center {
        top: 12px;
        left: 50%;
        transform: translateX(-50%);
      }

      .ol-timeline--top-right {
        top: 12px;
        right: 12px;
      }

      .ol-timeline--bottom-left {
        bottom: 12px;
        left: 12px;
      }

      .ol-timeline--bottom-center {
        bottom: 24px;
        left: 50%;
        transform: translateX(-50%);
      }

      .ol-timeline--bottom-right {
        bottom: 12px;
        right: 12px;
      }

      /* Control elements */
      .ol-timeline__controls {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-shrink: 0;
      }

      .ol-timeline__btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border: 1px solid ${OL_CONTROL_TOKENS.controlBorder};
        border-radius: 50%;
        background: ${OL_CONTROL_TOKENS.bg};
        color: ${OL_CONTROL_TOKENS.color};
        cursor: pointer;
        transition:
          background 0.15s ease,
          transform 0.15s ease;
      }

      .ol-timeline__btn:hover {
        background: ${OL_CONTROL_TOKENS.itemHoverBg};
        transform: scale(1.05);
      }

      .ol-timeline__btn:active {
        transform: scale(0.95);
      }

      .ol-timeline__btn:focus-visible,
      .ol-timeline__slider:focus-visible,
      .ol-timeline__speed-select:focus-visible {
        outline: 2px solid ${OL_CONTROL_TOKENS.focusRing};
        outline-offset: 2px;
        box-shadow: 0 0 0 2px ${OL_CONTROL_TOKENS.focusHalo};
      }

      .ol-timeline__sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }

      .ol-timeline__time-display {
        font-variant-numeric: tabular-nums;
        font-weight: 500;
        color: ${OL_CONTROL_TOKENS.color};
        min-width: 140px;
        text-align: center;
      }

      /* Slider */
      .ol-timeline__slider-container {
        flex-grow: 1;
        display: flex;
        align-items: center;
      }

      .ol-timeline__slider {
        -webkit-appearance: none;
        appearance: none;
        width: 100%;
        height: 4px;
        border-radius: 2px;
        background: ${OL_CONTROL_TOKENS.sliderTrack};
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .ol-timeline__slider::-moz-range-track {
        height: 4px;
        border: none;
        border-radius: 2px;
        background: ${OL_CONTROL_TOKENS.sliderTrack};
      }

      .ol-timeline__slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 16px;
        height: 16px;
        box-sizing: border-box;
        border: 2px solid ${OL_CONTROL_TOKENS.focusHalo};
        border-radius: 50%;
        background: ${OL_CONTROL_TOKENS.activeColor};
        box-shadow: ${OL_CONTROL_TOKENS.shadow};
        cursor: pointer;
        transition:
          background 0.15s ease,
          transform 0.15s ease;
      }

      .ol-timeline__slider::-webkit-slider-thumb:hover {
        background: ${OL_CONTROL_TOKENS.focusRing};
        transform: scale(1.15);
      }

      .ol-timeline__slider::-moz-range-thumb {
        width: 16px;
        height: 16px;
        box-sizing: border-box;
        border: 2px solid ${OL_CONTROL_TOKENS.focusHalo};
        border-radius: 50%;
        background: ${OL_CONTROL_TOKENS.activeColor};
        box-shadow: ${OL_CONTROL_TOKENS.shadow};
        cursor: pointer;
        transition:
          background 0.15s ease,
          transform 0.15s ease;
      }

      .ol-timeline__slider::-moz-range-thumb:hover {
        background: ${OL_CONTROL_TOKENS.focusRing};
        transform: scale(1.15);
      }

      /* Settings */
      .ol-timeline__settings {
        flex-shrink: 0;
      }

      .ol-timeline__speed-select {
        background: ${OL_CONTROL_TOKENS.bg};
        color: ${OL_CONTROL_TOKENS.color};
        border: 1px solid ${OL_CONTROL_TOKENS.controlBorder};
        border-radius: 12px;
        padding: 4px 8px;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .ol-timeline__speed-select:hover {
        background: ${OL_CONTROL_TOKENS.bgHover};
      }

      .ol-timeline__speed-select option {
        background: #ffffff;
        color: ${OL_CONTROL_TOKENS.color};
      }

      @media (forced-colors: active) {
        .ol-timeline,
        .ol-timeline__btn,
        .ol-timeline__speed-select {
          border: 1px solid CanvasText;
        }

        .ol-timeline__slider {
          background: CanvasText;
        }

        .ol-timeline__slider::-moz-range-track {
          background: CanvasText;
        }

        .ol-timeline__slider::-webkit-slider-thumb {
          background: Highlight;
          border: 1px solid ButtonBorder;
        }

        .ol-timeline__slider::-moz-range-thumb {
          background: Highlight;
          border: 1px solid ButtonBorder;
        }

        .ol-timeline__btn:focus-visible,
        .ol-timeline__slider:focus-visible,
        .ol-timeline__speed-select:focus-visible {
          outline: 2px solid Highlight;
        }
      }
    `,
  ],
})
export class OlTimelineComponent {
  private timeService = inject(OlTimeService);

  /** Start bounds of time-series (Epoch ms) */
  startTime = input.required<number>();
  /** End bounds of time-series (Epoch ms) */
  endTime = input.required<number>();
  /** Optional slider step increment (Epoch ms); defaults to a computed whole-second step */
  step = input<number | undefined>(undefined);
  /** Default speed multiplier (e.g. 1, 5, 10, 60, 3600) */
  playSpeed = input<number>(1);
  /** Loop playback when reaching endTime */
  loop = input<boolean>(false);
  /** Position overlay alignment */
  position = input<TimelinePosition>('bottom-center');
  /** Custom label formatter */
  formatLabel = input<(time: number) => string>(defaultFormatLabel);

  /** Outputs */
  timeChange = output<number>();
  playStateChange = output<boolean>();

  /** Computeds binding directly to OlTimeService */
  currentTime = computed(() => this.timeService.currentTime());
  isPlaying = computed(() => this.timeService.isPlaying());
  speed = computed(() => this.timeService.speed());
  effectiveStep = computed(() => {
    const customStep = this.step();
    if (customStep !== undefined && Number.isFinite(customStep) && customStep > 0) {
      return customStep;
    }

    const span = Math.max(0, this.endTime() - this.startTime());
    if (span >= 1000) {
      return Math.max(1000, Math.round(span / 100 / 1000) * 1000);
    }
    if (span > 0) {
      return Math.max(1, Math.round(span / 100));
    }
    return 1;
  });

  private quantizedSecond = computed(() => Math.floor(this.currentTime() / 1000) * 1000);
  formattedTime = computed(() => this.formatLabel()(this.quantizedSecond()));
  protected playbackStatus = signal('');

  constructor() {
    // Sync default configuration settings when the inputs initialize
    effect(() => {
      this.timeService.setSpeed(this.playSpeed());
    });

    // Make sure initial time starts at the startTime bounds
    effect(() => {
      this.timeService.setTime(this.startTime());
    });

    // Reactive time-based loop boundaries check
    effect(() => {
      const current = this.currentTime();
      const end = this.endTime();
      const isAnimPlaying = this.isPlaying();

      if (current >= end && isAnimPlaying) {
        if (this.loop()) {
          this.timeService.setTime(this.startTime());
        } else {
          this.timeService.pause();
          this.timeService.setTime(end);
          this.playbackStatus.set('Playback paused');
          this.playStateChange.emit(false);
        }
      }
    });

    // Emit reactive output when current time advances
    effect(() => {
      this.timeChange.emit(this.currentTime());
    });
  }

  togglePlay(): void {
    if (this.isPlaying()) {
      this.timeService.pause();
      this.playbackStatus.set('Playback paused');
      this.playStateChange.emit(false);
    } else {
      // If we are at the end, reset to start before playing
      if (this.timeService.getCurrentTime() >= this.endTime()) {
        this.timeService.setTime(this.startTime());
      }
      this.timeService.play();
      this.playbackStatus.set('Playback started');
      this.playStateChange.emit(true);
    }
  }

  onScrub(event: Event): void {
    const target = event.target as HTMLInputElement;
    const value = Number(target.value);
    this.timeService.setTime(value);
  }

  onSliderKeydown(event: KeyboardEvent): void {
    const min = this.startTime();
    const max = this.endTime();
    const span = Math.max(0, max - min);
    const coarseJump = Math.max(this.effectiveStep(), Math.round(span / 10));
    const clamp = (value: number): number =>
      max <= min ? min : Math.min(max, Math.max(min, value));

    let nextTime: number;
    switch (event.key) {
      case 'PageUp':
        nextTime = clamp(this.currentTime() + coarseJump);
        break;
      case 'PageDown':
        nextTime = clamp(this.currentTime() - coarseJump);
        break;
      case 'Home':
        nextTime = min;
        break;
      case 'End':
        nextTime = max;
        break;
      default:
        return;
    }

    event.preventDefault();
    this.timeService.setTime(nextTime);
  }

  onSpeedChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const value = Number(target.value);
    this.timeService.setSpeed(value);
  }
}
