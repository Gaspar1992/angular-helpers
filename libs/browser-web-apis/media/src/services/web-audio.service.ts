import { inject, Injectable, NgZone } from '@angular/core';
import { Observable, finalize, share } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

export type AudioContextState = 'suspended' | 'running' | 'closed';

export interface AudioAnalyserData {
  frequencyData: Uint8Array;
  timeDomainData: Uint8Array;
}

export interface WatchAnalyserOptions {
  /**
   * Whether to register polling timers and AudioContext `statechange` listeners outside `NgZone`.
   * Defaults to `true`.
   */
  runOutsideAngular?: boolean;
  /**
   * Whether to allocate fresh `Uint8Array` copies on each emission.
   * Defaults to `false`, reusing internal buffers in place across ticks.
   */
  clone?: boolean;
  /**
   * Whether to pause polling while the owning `AudioContext` is `'suspended'` and resume on `'running'`.
   * Defaults to `true`.
   */
  pauseWhenSuspended?: boolean;
}

@Injectable()
export class WebAudioService extends BrowserApiBaseService {
  private readonly ngZone = inject(NgZone, { optional: true });
  private readonly analyserStreams = new WeakMap<
    AnalyserNode,
    Map<string, Observable<AudioAnalyserData>>
  >();

  protected override getApiName(): string {
    return 'web-audio';
  }

  private context: AudioContext | null = null;
  private destroyRegistered = false;

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'webAudio';
  }

  /** Returns the lazily created singleton AudioContext instance. */
  getContext(): AudioContext {
    if (!this.isSupported()) {
      throw this.createError('Web Audio API not supported', undefined, 'NOT_SUPPORTED');
    }
    if (!this.context || this.context.state === 'closed') {
      this.context = new AudioContext();
      if (!this.destroyRegistered) {
        this.destroyRegistered = true;
        this.destroyRef.onDestroy(() => this.close());
      }
    }
    return this.context;
  }

  /** Resumes a suspended AudioContext (typically called after a user gesture). */
  async resume(): Promise<void> {
    const ctx = this.getContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  /** Closes the active AudioContext and releases its audio hardware resources. */
  async close(): Promise<void> {
    if (this.context && this.context.state !== 'closed') {
      await this.context.close();
      this.context = null;
    }
  }

  /** Returns the current AudioContextState ('suspended', 'running', or 'closed'). */
  getState(): AudioContextState {
    return (this.context?.state ?? 'closed') as AudioContextState;
  }

  /** Creates an OscillatorNode configured with the specified waveform type and frequency in Hz. */
  createOscillator(type: OscillatorType = 'sine', frequency = 440): OscillatorNode {
    const ctx = this.getContext();
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    return oscillator;
  }

  /** Creates a GainNode initialized with the specified gain level. */
  createGain(value = 1): GainNode {
    const ctx = this.getContext();
    const gain = ctx.createGain();
    gain.gain.value = value;
    return gain;
  }

  /** Creates an AnalyserNode configured with the specified FFT size for frequency and time-domain analysis. */
  createAnalyser(fftSize = 2048): AnalyserNode {
    const ctx = this.getContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = fftSize;
    return analyser;
  }

  /**
   * Polls an AnalyserNode at the given interval and emits real-time AudioAnalyserData snapshots.
   *
   * By default, polling runs outside `NgZone`, shares a single timer across concurrent subscribers
   * for the same `AnalyserNode` and options, pauses while the owning `AudioContext` is suspended,
   * and reuses `Uint8Array` buffers in place across emissions. Callers retaining historical frames
   * should copy the buffers or pass `{ clone: true }`.
   */
  watchAnalyser(
    analyser: AnalyserNode,
    intervalMs = 50,
    options?: WatchAnalyserOptions,
  ): Observable<AudioAnalyserData> {
    const normalizedInterval = Number.isFinite(intervalMs) ? Math.max(0, intervalMs) : 50;
    const runOutsideAngular = options?.runOutsideAngular ?? true;
    const clone = options?.clone ?? false;
    const pauseWhenSuspended = options?.pauseWhenSuspended ?? true;

    const cacheKey = `${normalizedInterval}:${runOutsideAngular ? 1 : 0}:${clone ? 1 : 0}:${pauseWhenSuspended ? 1 : 0}`;
    let streamsByKey = this.analyserStreams.get(analyser);
    if (!streamsByKey) {
      streamsByKey = new Map<string, Observable<AudioAnalyserData>>();
      this.analyserStreams.set(analyser, streamsByKey);
    }

    const existing = streamsByKey.get(cacheKey);
    if (existing) {
      return existing;
    }

    const runInConfiguredZone = (fn: () => void): void => {
      if (runOutsideAngular && this.ngZone) {
        this.ngZone.runOutsideAngular(fn);
      } else {
        fn();
      }
    };

    const source$ = new Observable<AudioAnalyserData>((subscriber) => {
      const audioContext: BaseAudioContext | null = analyser.context ?? this.context;
      let binCount = analyser.frequencyBinCount;
      let frequencyData = new Uint8Array(binCount);
      let timeDomainData = new Uint8Array(binCount);
      let intervalId: ReturnType<typeof setInterval> | null = null;
      let isClosed = false;
      let isDisposed = false;
      let stateChangeRegistered = false;

      const getContextState = (): AudioContextState =>
        (audioContext?.state ?? 'running') as AudioContextState;

      const stopPolling = (): void => {
        if (intervalId !== null) {
          clearInterval(intervalId);
          intervalId = null;
        }
      };

      const unregisterStateChange = (): void => {
        if (stateChangeRegistered && typeof audioContext?.removeEventListener === 'function') {
          audioContext.removeEventListener('statechange', syncWithContextState);
          stateChangeRegistered = false;
        }
      };

      const startPolling = (): void => {
        if (intervalId !== null || isDisposed || isClosed) {
          return;
        }
        runInConfiguredZone(() => {
          if (intervalId !== null || isDisposed || isClosed) {
            return;
          }
          intervalId = setInterval(() => {
            const state = getContextState();
            if (state === 'closed') {
              isClosed = true;
              stopPolling();
              unregisterStateChange();
              return;
            }
            if (pauseWhenSuspended && state === 'suspended') {
              stopPolling();
              return;
            }

            const currentBinCount = analyser.frequencyBinCount;
            if (currentBinCount !== binCount) {
              binCount = currentBinCount;
              frequencyData = new Uint8Array(binCount);
              timeDomainData = new Uint8Array(binCount);
            }

            analyser.getByteFrequencyData(frequencyData);
            analyser.getByteTimeDomainData(timeDomainData);

            subscriber.next(
              clone
                ? {
                    frequencyData: new Uint8Array(frequencyData),
                    timeDomainData: new Uint8Array(timeDomainData),
                  }
                : {
                    frequencyData,
                    timeDomainData,
                  },
            );
          }, normalizedInterval);
        });
      };

      const syncWithContextState = (): void => {
        if (isDisposed) {
          return;
        }
        const state = getContextState();
        if (state === 'closed') {
          isClosed = true;
          stopPolling();
          unregisterStateChange();
          return;
        }
        if (pauseWhenSuspended && state === 'suspended') {
          stopPolling();
          return;
        }
        if (!isClosed) {
          startPolling();
        }
      };

      if (getContextState() !== 'closed' && typeof audioContext?.addEventListener === 'function') {
        runInConfiguredZone(() => {
          if (!isDisposed && !isClosed) {
            audioContext.addEventListener('statechange', syncWithContextState);
            stateChangeRegistered = true;
          }
        });
      }

      syncWithContextState();

      return () => {
        isDisposed = true;
        stopPolling();
        unregisterStateChange();
      };
    });

    const shared$ = source$.pipe(
      finalize(() => {
        const currentMap = this.analyserStreams.get(analyser);
        if (currentMap?.get(cacheKey) === shared$) {
          currentMap.delete(cacheKey);
          if (currentMap.size === 0) {
            this.analyserStreams.delete(analyser);
          }
        }
      }),
      share(),
    );

    streamsByKey.set(cacheKey, shared$);
    return shared$;
  }

  /** Decodes raw audio file bytes from an ArrayBuffer into a playable AudioBuffer. */
  async decodeAudioData(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.getContext();
    return ctx.decodeAudioData(arrayBuffer);
  }

  /** Creates and starts an AudioBufferSourceNode connected to the audio destination, optionally looping. */
  playBuffer(buffer: AudioBuffer, loop = false): AudioBufferSourceNode {
    const ctx = this.getContext();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.connect(ctx.destination);
    source.start(0);
    return source;
  }
}
