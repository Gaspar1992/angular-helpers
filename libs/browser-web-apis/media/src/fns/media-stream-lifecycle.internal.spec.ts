import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';
import { createMediaStreamController, stopStreamTracks } from './media-stream-lifecycle.internal';

interface MockTrack {
  stop: ReturnType<typeof vi.fn>;
}

interface MockStream {
  tracks: MockTrack[];
  getTracks: ReturnType<typeof vi.fn>;
}

function createMockStream(trackCount = 1, onStop?: () => void): MockStream {
  const tracks: MockTrack[] = Array.from({ length: trackCount }, () => ({
    stop: vi.fn(() => {
      onStop?.();
    }),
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

describe('stopStreamTracks', () => {
  it('should safely ignore null streams', () => {
    expect(() => stopStreamTracks(null)).not.toThrow();
  });

  it('should stop every track on a MediaStream', () => {
    const stream = createMockStream(2);
    stopStreamTracks(stream as unknown as MediaStream);
    expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(stream.tracks[1].stop).toHaveBeenCalledTimes(1);
  });
});

describe('createMediaStreamController', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('should report unsupported and set the configured error message during SSR', async () => {
    const acquire = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createMediaStreamController({
        isSupported: () => true,
        unsupportedErrorMessage: 'Custom API unsupported',
        acquire,
      }),
    );

    expect(controller.isBrowser).toBe(false);
    expect(controller.isSupported()).toBe(false);
    expect(controller.stream()).toBeNull();
    expect(controller.enabled()).toBe(false);
    expect(controller.error()).toBeNull();

    expect(await controller.start()).toBeNull();
    expect(acquire).not.toHaveBeenCalled();
    expect(controller.error()?.message).toBe('Custom API unsupported');
  });

  it('should return existing stream on repeated start() unless shouldRestartOnStart returns true', async () => {
    const firstStream = createMockStream(1);
    const secondStream = createMockStream(1);
    const acquire = vi.fn().mockResolvedValueOnce(firstStream).mockResolvedValueOnce(secondStream);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createMediaStreamController<{ force?: boolean }>({
        isSupported: () => true,
        unsupportedErrorMessage: 'Unsupported',
        shouldRestartOnStart: (arg) => Boolean(arg?.force),
        acquire,
      }),
    );

    expect(await controller.start()).toBe(firstStream);
    expect(await controller.start({ force: false })).toBe(firstStream);
    expect(acquire).toHaveBeenCalledTimes(1);

    expect(await controller.start({ force: true })).toBe(secondStream);
    expect(firstStream.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(controller.stream()).toBe(secondStream);
    expect(controller.enabled()).toBe(true);
  });

  it('should invoke onBeforeStop before stopping tracks and pass stop to onStreamAcquired', async () => {
    const events: string[] = [];
    const stream = createMockStream(1, () => events.push('track-stop'));
    let capturedStop: (() => void) | undefined;

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createMediaStreamController({
        isSupported: () => true,
        unsupportedErrorMessage: 'Unsupported',
        acquire: vi.fn().mockResolvedValue(stream),
        onStreamAcquired: (_mediaStream, stop) => {
          events.push('acquired');
          capturedStop = stop;
        },
        onBeforeStop: () => {
          events.push('before-stop');
        },
      }),
    );

    await controller.start();
    expect(capturedStop).toBeTypeOf('function');

    capturedStop?.();

    expect(events).toEqual(['acquired', 'before-stop', 'track-stop']);
    expect(controller.stream()).toBeNull();
    expect(controller.enabled()).toBe(false);
  });

  it('should stop stale streams and ignore stale rejections when superseded or stopped', async () => {
    const firstDeferred = createDeferred<MockStream>();
    const secondDeferred = createDeferred<MockStream>();
    const rejectDeferred = createDeferred<MockStream>();
    const acquire = vi
      .fn()
      .mockReturnValueOnce(firstDeferred.promise)
      .mockReturnValueOnce(secondDeferred.promise)
      .mockReturnValueOnce(rejectDeferred.promise);
    const onStreamAcquired = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createMediaStreamController({
        isSupported: () => true,
        unsupportedErrorMessage: 'Unsupported',
        acquire,
        onStreamAcquired,
      }),
    );

    // Two overlapping requests: second supersedes first
    const pending1 = controller.start();
    const pending2 = controller.start();

    const stream2 = createMockStream(1);
    secondDeferred.resolve(stream2);
    expect(await pending2).toBe(stream2);

    const staleStream1 = createMockStream(1);
    firstDeferred.resolve(staleStream1);
    expect(await pending1).toBeNull();
    expect(staleStream1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(onStreamAcquired).toHaveBeenCalledTimes(1);
    expect(controller.stream()).toBe(stream2);

    // Stop active stream, then start a request that rejects after stop()
    controller.stop();
    const pendingReject = controller.start();
    controller.stop();
    rejectDeferred.reject(new Error('Stale failure'));
    expect(await pendingReject).toBeNull();
    expect(controller.error()).toBeNull();
  });

  it('should normalize thrown values to Error and clear error on next start()', async () => {
    const stream = createMockStream(1);
    const acquire = vi
      .fn()
      .mockRejectedValueOnce(new Error('Direct error'))
      .mockRejectedValueOnce('string-error')
      .mockResolvedValueOnce(stream);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createMediaStreamController({
        isSupported: () => true,
        unsupportedErrorMessage: 'Unsupported',
        acquire,
      }),
    );

    expect(await controller.start()).toBeNull();
    expect(controller.error()).toBeInstanceOf(Error);
    expect(controller.error()?.message).toBe('Direct error');

    expect(await controller.start()).toBeNull();
    expect(controller.error()).toBeInstanceOf(Error);
    expect(controller.error()?.message).toBe('string-error');

    expect(await controller.start()).toBe(stream);
    expect(controller.error()).toBeNull();
    expect(controller.enabled()).toBe(true);
  });

  it('should mark destroyed on DestroyRef cleanup and ignore subsequent start() calls', async () => {
    const stream = createMockStream(1);
    const acquire = vi.fn().mockResolvedValue(stream);
    const onBeforeStop = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createMediaStreamController({
        isSupported: () => true,
        unsupportedErrorMessage: 'Unsupported',
        acquire,
        onBeforeStop,
      }),
    );

    await controller.start();
    expect(controller.isDestroyed()).toBe(false);

    TestBed.resetTestingModule();
    expect(controller.isDestroyed()).toBe(true);
    expect(onBeforeStop).toHaveBeenCalledTimes(1);
    expect(stream.tracks[0].stop).toHaveBeenCalledTimes(1);

    expect(await controller.start()).toBeNull();
    expect(acquire).toHaveBeenCalledTimes(1);
  });
});
