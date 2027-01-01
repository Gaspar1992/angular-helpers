import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';

export interface MediaStreamControllerConfig<TStartArg = void> {
  /** Checks whether the required media API is available on `Navigator`. */
  readonly isSupported: (nav: Navigator) => boolean;
  /** Error message set when `start()` is invoked in an unsupported environment. */
  readonly unsupportedErrorMessage: string;
  /** Acquires a `MediaStream` using the injected `Navigator` and optional start argument. */
  readonly acquire: (nav: Navigator, arg?: TStartArg) => Promise<MediaStream>;
  /**
   * Optional predicate determining whether an active stream should be restarted
   * when `start(arg)` is called. When omitted or returning `false`, `start()`
   * returns the existing active stream without re-requesting.
   */
  readonly shouldRestartOnStart?: (arg?: TStartArg) => boolean;
  /** Optional callback invoked after a stream is acquired and becomes active. */
  readonly onStreamAcquired?: (mediaStream: MediaStream, stop: () => void) => void;
  /** Optional callback invoked during `stop()` before stream tracks are stopped. */
  readonly onBeforeStop?: () => void;
}

export interface MediaStreamController<TStartArg = void> {
  readonly stream: Signal<MediaStream | null>;
  readonly enabled: Signal<boolean>;
  readonly isSupported: Signal<boolean>;
  readonly error: Signal<Error | null>;
  readonly isBrowser: boolean;
  readonly isDestroyed: () => boolean;
  start(arg?: TStartArg): Promise<MediaStream | null>;
  stop(): void;
}

export function stopStreamTracks(mediaStream: MediaStream | null): void {
  mediaStream?.getTracks().forEach((track) => {
    track.stop();
  });
}

export function createMediaStreamController<TStartArg = void>(
  config: MediaStreamControllerConfig<TStartArg>,
): MediaStreamController<TStartArg> {
  const platformId = inject(PLATFORM_ID);
  const isBrowser = isPlatformBrowser(platformId);
  const nav = inject(NAVIGATOR);
  const destroyRef = inject(DestroyRef);

  const isSupportedSig = signal<boolean>(
    isBrowser && typeof nav !== 'undefined' && config.isSupported(nav),
  );
  const streamSig = signal<MediaStream | null>(null);
  const enabledSig = signal<boolean>(false);
  const errorSig = signal<Error | null>(null);

  let currentStream: MediaStream | null = null;
  let requestVersion = 0;
  let isDestroyed = false;

  const stop = (): void => {
    requestVersion += 1;
    config.onBeforeStop?.();
    stopStreamTracks(currentStream);
    currentStream = null;
    streamSig.set(null);
    enabledSig.set(false);
  };

  const start = async (arg?: TStartArg): Promise<MediaStream | null> => {
    if (isDestroyed) {
      return null;
    }

    if (!isSupportedSig()) {
      errorSig.set(new Error(config.unsupportedErrorMessage));
      return null;
    }

    if (currentStream) {
      if (!config.shouldRestartOnStart?.(arg)) {
        return currentStream;
      }
      stop();
    }

    const version = ++requestVersion;
    errorSig.set(null);

    try {
      const mediaStream = await config.acquire(nav, arg);
      if (isDestroyed || version !== requestVersion) {
        stopStreamTracks(mediaStream);
        return null;
      }
      currentStream = mediaStream;
      config.onStreamAcquired?.(mediaStream, stop);
      streamSig.set(mediaStream);
      enabledSig.set(true);
      return mediaStream;
    } catch (err) {
      if (isDestroyed || version !== requestVersion) {
        return null;
      }
      errorSig.set(err instanceof Error ? err : new Error(String(err)));
      enabledSig.set(false);
      return null;
    }
  };

  destroyRef.onDestroy(() => {
    isDestroyed = true;
    stop();
  });

  return {
    stream: streamSig.asReadonly(),
    enabled: enabledSig.asReadonly(),
    isSupported: isSupportedSig.asReadonly(),
    error: errorSig.asReadonly(),
    isBrowser,
    isDestroyed: () => isDestroyed,
    start,
    stop,
  };
}
