import { Injector, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';
import { injectUserMedia } from './inject-user-media';

interface MockTrack {
  stop: ReturnType<typeof vi.fn>;
}

interface MockStream {
  getTracks: ReturnType<typeof vi.fn>;
  tracks: MockTrack[];
}

function createMockStream(trackCount = 1): MockStream {
  const tracks: MockTrack[] = Array.from({ length: trackCount }, () => ({
    stop: vi.fn(),
  }));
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

describe('injectUserMedia', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('should throw when called outside an injection context', () => {
    expect(() => injectUserMedia()).toThrow(/injectUserMedia/);
  });

  it('should start, stop, restart, and clean up tracks on DestroyRef zero-config', async () => {
    const firstStream = createMockStream(2);
    const secondStream = createMockStream(1);
    const getUserMedia = vi
      .fn()
      .mockResolvedValueOnce(firstStream)
      .mockResolvedValueOnce(secondStream);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getUserMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectUserMedia());

    expect(ref.isSupported()).toBe(true);
    expect(ref.stream()).toBeNull();
    expect(ref.enabled()).toBe(false);
    expect(ref.error()).toBeNull();

    const started = await ref.start();
    expect(started).toBe(firstStream);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: false, video: true });
    expect(ref.stream()).toBe(firstStream);
    expect(ref.enabled()).toBe(true);

    // Calling start() while already active returns existing stream without re-requesting
    const again = await ref.start();
    expect(again).toBe(firstStream);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // restart() stops old tracks and acquires a fresh stream
    const restarted = await ref.restart();
    expect(firstStream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(firstStream.tracks[1].stop).toHaveBeenCalledTimes(1);
    expect(restarted).toBe(secondStream);
    expect(ref.stream()).toBe(secondStream);
    expect(ref.enabled()).toBe(true);

    // DestroyRef stops remaining active tracks
    TestBed.resetTestingModule();
    expect(secondStream.tracks[0].stop).toHaveBeenCalledTimes(1);
  });

  it('should automatically restart when reactive constraints change and autoSwitch is true', async () => {
    const stream1 = createMockStream();
    const stream2 = createMockStream();
    const getUserMedia = vi.fn().mockResolvedValueOnce(stream1).mockResolvedValueOnce(stream2);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getUserMedia } } },
      ],
    });

    const constraints = signal<MediaStreamConstraints>({ video: { deviceId: 'cam-1' } });
    const ref = TestBed.runInInjectionContext(() => injectUserMedia({ constraints }));

    // Changing constraints while inactive should not auto-start
    constraints.set({ video: { deviceId: 'cam-1b' } });
    TestBed.tick();
    expect(getUserMedia).not.toHaveBeenCalled();

    // Start stream with latest constraints
    await ref.start();
    expect(getUserMedia).toHaveBeenCalledWith({ video: { deviceId: 'cam-1b' } });
    expect(ref.stream()).toBe(stream1);

    // Updating constraints while active triggers automatic switch
    constraints.set({ video: { deviceId: 'cam-2' } });
    TestBed.tick();
    await Promise.resolve();
    await Promise.resolve();

    expect(stream1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(getUserMedia).toHaveBeenCalledWith({ video: { deviceId: 'cam-2' } });
    expect(ref.stream()).toBe(stream2);
    expect(ref.enabled()).toBe(true);
  });

  it('should not auto-restart when autoSwitch is false', async () => {
    const stream1 = createMockStream();
    const getUserMedia = vi.fn().mockResolvedValue(stream1);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getUserMedia } } },
      ],
    });

    const constraints = signal<MediaStreamConstraints>({ video: { deviceId: 'cam-1' } });
    const ref = TestBed.runInInjectionContext(() =>
      injectUserMedia({ constraints, autoSwitch: false }),
    );

    await ref.start();
    constraints.set({ video: { deviceId: 'cam-2' } });
    TestBed.tick();
    await Promise.resolve();

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(stream1.tracks[0].stop).not.toHaveBeenCalled();
  });

  it('should stop stale streams that resolve after stop() or destroy', async () => {
    const deferredStop = createDeferred<MockStream>();
    const deferredDestroy = createDeferred<MockStream>();
    const getUserMedia = vi
      .fn()
      .mockReturnValueOnce(deferredStop.promise)
      .mockReturnValueOnce(deferredDestroy.promise);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getUserMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectUserMedia());

    // Stop called before getUserMedia resolves
    const pendingStop = ref.start();
    ref.stop();
    const lateStream1 = createMockStream();
    deferredStop.resolve(lateStream1);
    expect(await pendingStop).toBeNull();
    expect(lateStream1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(ref.stream()).toBeNull();
    expect(ref.enabled()).toBe(false);

    // Destroy called before getUserMedia resolves
    const pendingDestroy = ref.start();
    TestBed.resetTestingModule();
    const lateStream2 = createMockStream();
    deferredDestroy.resolve(lateStream2);
    expect(await pendingDestroy).toBeNull();
    expect(lateStream2.tracks[0].stop).toHaveBeenCalledTimes(1);
  });

  it('should record errors when getUserMedia rejects', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new Error('Permission denied'))
      .mockRejectedValueOnce('raw-failure');

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getUserMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectUserMedia());

    expect(await ref.start()).toBeNull();
    expect(ref.error()?.message).toBe('Permission denied');
    expect(ref.enabled()).toBe(false);

    expect(await ref.start()).toBeNull();
    expect(ref.error()?.message).toBe('raw-failure');
  });

  it('should degrade safely during SSR', async () => {
    const getUserMedia = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getUserMedia } } },
      ],
    });

    const ref = TestBed.runInInjectionContext(() => injectUserMedia());

    expect(ref.isSupported()).toBe(false);
    expect(ref.stream()).toBeNull();
    expect(ref.enabled()).toBe(false);
    expect(ref.error()).toBeNull();

    expect(await ref.start()).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(ref.error()?.message).toContain('not supported');
    expect(() => ref.stop()).not.toThrow();
    expect(await ref.restart()).toBeNull();
  });

  it('should accept an explicit Injector outside an injection context', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { mediaDevices: { getUserMedia: vi.fn() } } },
      ],
    });

    const injector = TestBed.inject(Injector);
    const ref = injectUserMedia({ injector, constraints: { video: true, audio: true } });
    expect(ref.isSupported()).toBe(true);
  });
});
