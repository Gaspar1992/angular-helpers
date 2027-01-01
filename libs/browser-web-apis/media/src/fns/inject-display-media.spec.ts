import { Injector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';
import { injectDisplayMedia } from './inject-display-media';

interface MockDisplayTrack {
  stop: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  triggerEnded: () => void;
  listenerCount: (type: string) => number;
}

function createMockDisplayTrack(): MockDisplayTrack {
  const listeners = new Map<string, Set<EventListener>>();
  return {
    stop: vi.fn(),
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type)!.add(listener);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.get(type)?.delete(listener);
    }),
    triggerEnded: () => {
      for (const listener of listeners.get('ended') ?? []) {
        listener(new Event('ended'));
      }
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
}

function createMockDisplayStream(trackCount = 2) {
  const tracks = Array.from({ length: trackCount }, () => createMockDisplayTrack());
  return {
    tracks,
    getTracks: vi.fn(() => tracks),
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('injectDisplayMedia', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectDisplayMedia()).toThrow(/injectDisplayMedia/);
  });

  it('should start capture, reset state when browser ends a track, and detach all listeners', async () => {
    const stream = createMockDisplayStream(2);
    const getDisplayMedia = vi.fn().mockResolvedValue(stream);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getDisplayMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectDisplayMedia({ video: true, audio: true }),
    );

    expect(ref.isSupported()).toBe(true);
    expect(ref.stream()).toBeNull();
    expect(ref.enabled()).toBe(false);
    expect(ref.error()).toBeNull();

    const started = await ref.start();
    expect(started).toBe(stream);
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: true });
    expect(ref.stream()).toBe(stream);
    expect(ref.enabled()).toBe(true);
    expect(stream.tracks[0].listenerCount('ended')).toBe(1);
    expect(stream.tracks[1].listenerCount('ended')).toBe(1);

    // Calling start() without override returns active stream
    expect(await ref.start()).toBe(stream);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);

    // Simulate user clicking browser "Stop sharing" banner on track 0
    stream.tracks[0].triggerEnded();

    expect(ref.stream()).toBeNull();
    expect(ref.enabled()).toBe(false);
    expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(stream.tracks[1].stop).toHaveBeenCalledTimes(1);
    expect(stream.tracks[0].listenerCount('ended')).toBe(0);
    expect(stream.tracks[1].listenerCount('ended')).toBe(0);
  });

  it('should clean up tracks and ended listeners on DestroyRef destroy', async () => {
    const stream = createMockDisplayStream(1);
    const getDisplayMedia = vi.fn().mockResolvedValue(stream);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getDisplayMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectDisplayMedia());
    await ref.start();
    expect(stream.tracks[0].listenerCount('ended')).toBe(1);

    TestBed.resetTestingModule();
    expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(stream.tracks[0].listenerCount('ended')).toBe(0);
  });

  it('should stop stale display streams resolving after stop() or destroy', async () => {
    const deferred = createDeferred<ReturnType<typeof createMockDisplayStream>>();
    const getDisplayMedia = vi.fn().mockReturnValue(deferred.promise);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getDisplayMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectDisplayMedia());
    const pending = ref.start();
    ref.stop();

    const lateStream = createMockDisplayStream(1);
    deferred.resolve(lateStream);
    expect(await pending).toBeNull();
    expect(lateStream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(lateStream.tracks[0].listenerCount('ended')).toBe(0);
    expect(ref.stream()).toBeNull();
    expect(ref.enabled()).toBe(false);
  });

  it('should handle getDisplayMedia rejection errors', async () => {
    const getDisplayMedia = vi.fn().mockRejectedValueOnce(new Error('User cancelled'));

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getDisplayMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectDisplayMedia());
    expect(await ref.start()).toBeNull();
    expect(ref.error()?.message).toBe('User cancelled');
    expect(ref.enabled()).toBe(false);
  });

  it('should degrade safely during SSR', async () => {
    const getDisplayMedia = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getDisplayMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectDisplayMedia());

    expect(ref.isSupported()).toBe(false);
    expect(ref.stream()).toBeNull();
    expect(ref.enabled()).toBe(false);
    expect(ref.error()).toBeNull();

    expect(await ref.start()).toBeNull();
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(ref.error()?.message).toContain('not supported');
    expect(() => ref.stop()).not.toThrow();
  });

  it('should accept an explicit Injector outside an injection context', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getDisplayMedia: vi.fn() } } },
      ],
    });

    const injector = TestBed.inject(Injector);
    const ref = injectDisplayMedia({ injector });
    expect(ref.isSupported()).toBe(true);
  });
});
