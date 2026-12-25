import {
  computed,
  DestroyRef,
  inject,
  Injectable,
  signal,
  type OnDestroy,
  type Signal,
} from '@angular/core';
import { OlZoneHelper } from './zone-helper.service';

const DEFAULT_UI_UPDATE_INTERVAL_MS = 50;

/**
 * Service for orchestrating time-series animations in OpenLayers.
 * Maintains a high-precision 60 FPS requestAnimationFrame loop outside the Angular zone,
 * notifies imperative frame callbacks on every frame for WebGL layers, and throttles
 * reactive `currentTime` signal updates to reduce Angular change detection overhead.
 */
@Injectable()
export class OlTimeService implements OnDestroy {
  private zoneHelper = inject(OlZoneHelper);
  private destroyRef = inject(DestroyRef, { optional: true });

  private exactTime = Date.now();
  private timeSignal = signal<number>(this.exactTime);
  private playing = false;
  private playingSignal = signal<boolean>(false);
  private speedSignal = signal<number>(1);

  private animationFrameId: number | null = null;
  private lastTick = 0;
  private lastSignalUpdate = 0;
  private uiUpdateIntervalMs = DEFAULT_UI_UPDATE_INTERVAL_MS;
  private readonly frameListeners = new Set<(time: number) => void>();
  private notifyingFrames = false;

  readonly currentTime: Signal<number> = computed(() => this.timeSignal());
  readonly isPlaying: Signal<boolean> = computed(() => this.playingSignal());
  readonly speed: Signal<number> = computed(() => this.speedSignal());

  constructor() {
    this.destroyRef?.onDestroy(() => {
      this.ngOnDestroy();
    });
  }

  /**
   * Returns the exact current timestamp synchronously without reading the throttled signal.
   * Useful for imperative WebGL consumers and boundary checks.
   */
  getCurrentTime(): number {
    return this.exactTime;
  }

  /**
   * Configures the minimum interval in milliseconds between reactive `currentTime` signal updates
   * during playback. Direct calls to `setTime()`, `pause()`, and `stop()` always update immediately.
   * @param intervalMs Throttle interval in milliseconds (defaults to 50ms)
   */
  setUiUpdateInterval(intervalMs: number): void {
    this.uiUpdateIntervalMs = Number.isFinite(intervalMs)
      ? Math.max(0, intervalMs)
      : DEFAULT_UI_UPDATE_INTERVAL_MS;
  }

  /**
   * Registers an imperative callback invoked on every animation frame (outside Angular zone)
   * as well as on manual `setTime()` calls.
   * @param callback Function receiving the exact epoch timestamp in milliseconds
   * @returns Unsubscribe function
   */
  onFrame(callback: (time: number) => void): () => void {
    this.frameListeners.add(callback);
    return () => {
      this.frameListeners.delete(callback);
    };
  }

  /**
   * Sets the current time manually and updates both reactive and imperative consumers immediately.
   * @param time Epoch timestamp in milliseconds
   */
  setTime(time: number): void {
    this.exactTime = time;
    this.lastSignalUpdate = this.playing ? this.lastTick : performance.now();
    this.timeSignal.set(time);
    this.notifyFrameListeners(time);
  }

  /**
   * Sets the playback speed multiplier.
   * @param speed Multiplier (e.g. 1 = real time, 60 = 1 minute per second)
   */
  setSpeed(speed: number): void {
    this.speedSignal.set(speed);
  }

  /**
   * Starts the time animation loop.
   */
  play(): void {
    if (this.playing) return;

    this.playing = true;
    this.playingSignal.set(true);
    const startTick = performance.now();
    this.lastTick = startTick;
    this.lastSignalUpdate = startTick;

    this.zoneHelper.runOutsideAngular(() => {
      const loop = (now: number) => {
        if (!this.playing) return;

        const delta = now - this.lastTick;
        this.lastTick = now;

        // Advance high-precision timestamp based on delta and speed multiplier
        const advance = delta * this.speedSignal();
        this.exactTime += advance;

        // Notify imperative 60 FPS consumers outside Angular change detection
        this.notifyFrameListeners(this.exactTime);

        // Throttle reactive signal updates to the configured UI cadence
        if (now - this.lastSignalUpdate >= this.uiUpdateIntervalMs) {
          this.lastSignalUpdate = now;
          this.timeSignal.set(this.exactTime);
        }

        this.animationFrameId = requestAnimationFrame(loop);
      };

      this.animationFrameId = requestAnimationFrame(loop);
    });
  }

  /**
   * Pauses the time animation loop and flushes the exact timestamp to `currentTime`.
   */
  pause(): void {
    const wasPlaying = this.playing;
    this.playing = false;
    this.playingSignal.set(false);
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    if (wasPlaying) {
      this.timeSignal.set(this.exactTime);
    }
  }

  /**
   * Stops the animation and resets to a specific time.
   */
  stop(resetTime: number = Date.now()): void {
    this.pause();
    this.setTime(resetTime);
  }

  /**
   * Cancels any active animation frame, pauses playback, and clears registered frame listeners.
   */
  ngOnDestroy(): void {
    this.pause();
    this.frameListeners.clear();
  }

  private notifyFrameListeners(time: number): void {
    if (this.notifyingFrames || this.frameListeners.size === 0) return;
    this.notifyingFrames = true;
    try {
      for (const listener of this.frameListeners) {
        listener(time);
      }
    } finally {
      this.notifyingFrames = false;
    }
  }
}
