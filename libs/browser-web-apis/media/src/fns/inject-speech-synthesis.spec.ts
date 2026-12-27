import { Injector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectSpeechSynthesis } from './inject-speech-synthesis';

class MockSpeechSynthesisUtterance {
  text: string;
  lang = '';
  voice: SpeechSynthesisVoice | null = null;
  volume = 1;
  rate = 1;
  pitch = 1;
  onstart: ((ev: Event) => void) | null = null;
  onpause: ((ev: Event) => void) | null = null;
  onresume: ((ev: Event) => void) | null = null;
  onend: ((ev: Event) => void) | null = null;
  onerror: ((ev: { error: string }) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function createMockSpeechSynthesis(initialVoices: SpeechSynthesisVoice[] = []) {
  let voices = initialVoices;
  const listeners = new Map<string, Set<EventListener>>();
  let lastUtterance: MockSpeechSynthesisUtterance | null = null;

  const mock = {
    getVoices: vi.fn(() => voices),
    speak: vi.fn((utterance: MockSpeechSynthesisUtterance) => {
      lastUtterance = utterance;
    }),
    pause: vi.fn(),
    resume: vi.fn(),
    cancel: vi.fn(),
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type)!.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.get(type)?.delete(listener);
    }),
    setVoices(next: SpeechSynthesisVoice[]) {
      voices = next;
      for (const listener of listeners.get('voiceschanged') ?? []) {
        listener(new Event('voiceschanged'));
      }
    },
    getLastUtterance: () => lastUtterance,
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };

  return mock;
}

describe('injectSpeechSynthesis', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectSpeechSynthesis()).toThrow(/injectSpeechSynthesis/);
  });

  it('should speak, pause, resume, cancel, track voices, handle errors, and clean up on DestroyRef', () => {
    const initialVoice = { name: 'English', lang: 'en-US' } as SpeechSynthesisVoice;
    const updatedVoice = { name: 'Spanish', lang: 'es-ES' } as SpeechSynthesisVoice;
    const synth = createMockSpeechSynthesis([initialVoice]);

    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', MockSpeechSynthesisUtterance);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const ref = TestBed.runInInjectionContext(() => injectSpeechSynthesis());

    expect(ref.isSupported()).toBe(true);
    expect(ref.state()).toBe('idle');
    expect(ref.isSpeaking()).toBe(false);
    expect(ref.isPaused()).toBe(false);
    expect(ref.voices()).toEqual([initialVoice]);
    expect(ref.error()).toBeNull();

    synth.setVoices([initialVoice, updatedVoice]);
    expect(ref.voices()).toEqual([initialVoice, updatedVoice]);

    ref.speak('Hello Angular', { lang: 'en-US', rate: 1.2, pitch: 1.1, volume: 0.8 });
    expect(synth.speak).toHaveBeenCalledTimes(1);
    const utterance = synth.getLastUtterance()!;
    expect(utterance.text).toBe('Hello Angular');
    expect(utterance.lang).toBe('en-US');
    expect(utterance.rate).toBe(1.2);
    expect(ref.state()).toBe('speaking');
    expect(ref.isSpeaking()).toBe(true);

    ref.pause();
    expect(synth.pause).toHaveBeenCalledTimes(1);
    expect(ref.state()).toBe('paused');
    expect(ref.isPaused()).toBe(true);

    ref.resume();
    expect(synth.resume).toHaveBeenCalledTimes(1);
    expect(ref.state()).toBe('speaking');

    utterance.onend?.(new Event('end'));
    expect(ref.state()).toBe('idle');
    expect(ref.isSpeaking()).toBe(false);

    // Error handling
    ref.speak('Failing utterance');
    const errUtterance = synth.getLastUtterance()!;
    errUtterance.onerror?.({ error: 'synthesis-failed' });
    expect(ref.error()?.message).toContain('synthesis-failed');
    expect(ref.state()).toBe('idle');

    // DestroyRef cleanup
    TestBed.resetTestingModule();
    expect(synth.cancel).toHaveBeenCalled();
    expect(synth.listenerCount('voiceschanged')).toBe(0);
  });

  it('should degrade safely during SSR', () => {
    const synth = createMockSpeechSynthesis();
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', MockSpeechSynthesisUtterance);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const ref = TestBed.runInInjectionContext(() => injectSpeechSynthesis());

    expect(ref.isSupported()).toBe(false);
    expect(ref.state()).toBe('idle');
    expect(ref.voices()).toEqual([]);
    expect(ref.error()).toBeNull();
    expect(synth.getVoices).not.toHaveBeenCalled();

    ref.speak('Hello SSR');
    expect(ref.error()?.message).toContain('not supported');
    expect(synth.speak).not.toHaveBeenCalled();
    expect(() => ref.pause()).not.toThrow();
    expect(() => ref.resume()).not.toThrow();
    expect(() => ref.cancel()).not.toThrow();
  });

  it('should accept an explicit Injector outside an injection context', () => {
    const synth = createMockSpeechSynthesis();
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', MockSpeechSynthesisUtterance);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const injector = TestBed.inject(Injector);
    const ref = injectSpeechSynthesis({ injector });
    expect(ref.isSupported()).toBe(true);
  });
});
