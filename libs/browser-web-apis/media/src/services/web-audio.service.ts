import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

export type AudioContextState = 'suspended' | 'running' | 'closed';

export interface AudioAnalyserData {
  frequencyData: Uint8Array;
  timeDomainData: Uint8Array;
}

@Injectable()
export class WebAudioService extends BrowserApiBaseService {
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

  /** Polls an AnalyserNode at the given interval and emits real-time AudioAnalyserData snapshots. */
  watchAnalyser(analyser: AnalyserNode, intervalMs = 50): Observable<AudioAnalyserData> {
    return new Observable<AudioAnalyserData>((subscriber) => {
      const frequencyData = new Uint8Array(analyser.frequencyBinCount);
      const timeDomainData = new Uint8Array(analyser.frequencyBinCount);

      const interval = setInterval(() => {
        analyser.getByteFrequencyData(frequencyData);
        analyser.getByteTimeDomainData(timeDomainData);
        subscriber.next({
          frequencyData: new Uint8Array(frequencyData),
          timeDomainData: new Uint8Array(timeDomainData),
        });
      }, intervalMs);

      return () => clearInterval(interval);
    });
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
