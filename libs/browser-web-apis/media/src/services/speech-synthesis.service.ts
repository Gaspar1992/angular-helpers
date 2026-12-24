import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

export type SpeechState = 'idle' | 'speaking' | 'paused';

export interface SpeechOptions {
  lang?: string;
  voice?: SpeechSynthesisVoice;
  volume?: number;
  rate?: number;
  pitch?: number;
}

@Injectable()
export class SpeechSynthesisService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'speech-synthesis';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'speechSynthesis';
  }

  private ensureSpeechSynthesisSupported(): void {
    this.ensureSupported();
  }

  get state(): SpeechState {
    if (!this.isSupported()) return 'idle';
    if (speechSynthesis.speaking && !speechSynthesis.paused) return 'speaking';
    if (speechSynthesis.paused) return 'paused';
    return 'idle';
  }

  get isPending(): boolean {
    return this.isSupported() && speechSynthesis.pending;
  }

  /** Returns the list of currently loaded SpeechSynthesisVoice options from the browser. */
  getVoices(): SpeechSynthesisVoice[] {
    if (!this.isSupported()) return [];
    return speechSynthesis.getVoices();
  }

  /** Returns an Observable that emits updated SpeechSynthesisVoice[] lists as voices load or change. */
  watchVoices(): Observable<SpeechSynthesisVoice[]> {
    return new Observable<SpeechSynthesisVoice[]>((observer) => {
      if (!this.isSupported()) {
        observer.next([]);
        observer.complete();
        return undefined;
      }

      const emit = () => observer.next(speechSynthesis.getVoices());

      speechSynthesis.addEventListener('voiceschanged', emit);
      emit();

      return () => speechSynthesis.removeEventListener('voiceschanged', emit);
    });
  }

  /** Speaks the provided text with optional SpeechOptions and emits SpeechState progress events. */
  speak(text: string, options: SpeechOptions = {}): Observable<SpeechState> {
    return new Observable<SpeechState>((observer) => {
      this.ensureSpeechSynthesisSupported();

      const utterance = new SpeechSynthesisUtterance(text);

      if (options.lang) utterance.lang = options.lang;
      if (options.voice) utterance.voice = options.voice;
      if (options.volume !== undefined) utterance.volume = options.volume;
      if (options.rate !== undefined) utterance.rate = options.rate;
      if (options.pitch !== undefined) utterance.pitch = options.pitch;

      utterance.onstart = () => observer.next('speaking');
      utterance.onpause = () => observer.next('paused');
      utterance.onresume = () => observer.next('speaking');
      utterance.onend = () => {
        observer.next('idle');
        observer.complete();
      };
      utterance.onerror = (event) => {
        observer.error(new Error(`Speech synthesis error: ${event.error}`));
      };

      observer.next('speaking');
      speechSynthesis.speak(utterance);

      let completed = false;
      const origOnEnd = utterance.onend;
      utterance.onend = (ev) => {
        completed = true;
        origOnEnd?.call(utterance, ev);
      };

      return () => {
        speechSynthesis.cancel();
        // Only emit idle if the Observable hasn't already completed via onend/onerror.
        if (!completed) {
          observer.next('idle');
        }
      };
    });
  }

  /** Pauses the currently speaking utterance. */
  pause(): void {
    if (this.isSupported()) speechSynthesis.pause();
  }

  /** Resumes a paused speech synthesis utterance. */
  resume(): void {
    if (this.isSupported()) speechSynthesis.resume();
  }

  /** Stops speaking immediately and clears all queued utterances. */
  cancel(): void {
    if (this.isSupported()) speechSynthesis.cancel();
  }
}
