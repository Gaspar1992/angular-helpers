import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import type { SpeechOptions, SpeechState } from '../services/speech-synthesis.service';

export interface SpeechSynthesisRef {
  /** Whether the Speech Synthesis API is supported in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Current speech state (`'idle' | 'speaking' | 'paused'`). */
  readonly state: Signal<SpeechState>;
  /** Convenience signal that is `true` while speaking. */
  readonly isSpeaking: Signal<boolean>;
  /** Convenience signal that is `true` while paused. */
  readonly isPaused: Signal<boolean>;
  /** Available browser `SpeechSynthesisVoice` entries, updated on `voiceschanged`. */
  readonly voices: Signal<SpeechSynthesisVoice[]>;
  /** Latest error encountered during speech synthesis, or `null`. */
  readonly error: Signal<Error | null>;
  /** Speaks the provided text with optional `SpeechOptions`. */
  speak(text: string, options?: SpeechOptions): void;
  /** Pauses the currently speaking utterance. */
  pause(): void;
  /** Resumes a paused utterance. */
  resume(): void;
  /** Stops speaking immediately and clears all queued utterances. */
  cancel(): void;
}

/**
 * Signal-driven Web Speech Synthesis primitive with SSR safety and automatic `DestroyRef` cleanup.
 *
 * Works zero-config without registering `provideSpeechSynthesis()`.
 */
export function injectSpeechSynthesis(options?: InjectorOptions): SpeechSynthesisRef {
  return assertInjector(injectSpeechSynthesis, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(
      isBrowser &&
        typeof speechSynthesis !== 'undefined' &&
        typeof SpeechSynthesisUtterance !== 'undefined',
    );
    const synth: SpeechSynthesis | null = supported() ? speechSynthesis : null;
    const state = signal<SpeechState>('idle');
    const isSpeaking = computed(() => state() === 'speaking');
    const isPaused = computed(() => state() === 'paused');
    const voices = signal<SpeechSynthesisVoice[]>([]);
    const error = signal<Error | null>(null);

    let activeUtterance: SpeechSynthesisUtterance | null = null;

    const detachUtterance = () => {
      if (!activeUtterance) return;
      activeUtterance.onstart = null;
      activeUtterance.onpause = null;
      activeUtterance.onresume = null;
      activeUtterance.onend = null;
      activeUtterance.onerror = null;
      activeUtterance = null;
    };

    const updateVoices = () => {
      if (!synth) return;
      voices.set(synth.getVoices());
    };

    if (synth) {
      updateVoices();
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', updateVoices);
      }
    }

    const cancel = (): void => {
      detachUtterance();
      if (synth) {
        try {
          synth.cancel();
        } catch {
          // Ignore cancel errors
        }
      }
      state.set('idle');
    };

    const speak = (text: string, speechOptions: SpeechOptions = {}): void => {
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
        error.set(new Error('Speech Synthesis API is not supported in this environment'));
        return;
      }

      detachUtterance();
      error.set(null);

      try {
        const utterance = new SpeechSynthesisUtterance(text);
        if (speechOptions.lang) utterance.lang = speechOptions.lang;
        if (speechOptions.voice) utterance.voice = speechOptions.voice;
        if (speechOptions.volume !== undefined) utterance.volume = speechOptions.volume;
        if (speechOptions.rate !== undefined) utterance.rate = speechOptions.rate;
        if (speechOptions.pitch !== undefined) utterance.pitch = speechOptions.pitch;

        utterance.onstart = () => {
          state.set('speaking');
        };
        utterance.onpause = () => {
          state.set('paused');
        };
        utterance.onresume = () => {
          state.set('speaking');
        };
        utterance.onend = () => {
          if (activeUtterance === utterance) {
            activeUtterance = null;
          }
          state.set('idle');
        };
        utterance.onerror = (event) => {
          if (activeUtterance === utterance) {
            activeUtterance = null;
          }
          error.set(new Error(`Speech synthesis error: ${event.error}`));
          state.set('idle');
        };

        activeUtterance = utterance;
        state.set('speaking');
        synth.speak(utterance);
      } catch (err) {
        detachUtterance();
        error.set(err instanceof Error ? err : new Error(String(err)));
        state.set('idle');
      }
    };

    const pause = (): void => {
      if (!synth) return;
      synth.pause();
      if (state() === 'speaking') {
        state.set('paused');
      }
    };

    const resume = (): void => {
      if (!synth) return;
      synth.resume();
      if (state() === 'paused') {
        state.set('speaking');
      }
    };

    destroyRef.onDestroy(() => {
      if (synth && typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', updateVoices);
      }
      cancel();
    });

    return {
      isSupported: supported.asReadonly(),
      state: state.asReadonly(),
      isSpeaking,
      isPaused,
      voices: voices.asReadonly(),
      error: error.asReadonly(),
      speak,
      pause,
      resume,
      cancel,
    };
  });
}
