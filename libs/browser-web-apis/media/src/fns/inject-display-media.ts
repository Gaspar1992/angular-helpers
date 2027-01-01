import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';

export interface DisplayMediaOptions extends InjectorOptions {
  /**
   * Video capture constraint passed to `navigator.mediaDevices.getDisplayMedia()`.
   * Defaults to `true`.
   */
  video?: boolean | MediaTrackConstraints;
  /**
   * Audio capture constraint passed to `navigator.mediaDevices.getDisplayMedia()`.
   * Defaults to `false`.
   */
  audio?: boolean | MediaTrackConstraints;
}

export interface DisplayMediaRef {
  /** Currently active display capture `MediaStream`, or `null` when stopped. */
  readonly stream: Signal<MediaStream | null>;
  /** Whether a display media stream is currently active. */
  readonly enabled: Signal<boolean>;
  /** Whether `navigator.mediaDevices.getDisplayMedia` is supported in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Latest error encountered while requesting display media, or `null`. */
  readonly error: Signal<Error | null>;
  /** Prompts the user to share a screen, window, or tab and starts capture. */
  start(constraints?: DisplayMediaStreamOptions): Promise<MediaStream | null>;
  /** Stops all active display tracks, detaches track `ended` listeners, and resets state. */
  stop(): void;
}

function stopStreamTracks(mediaStream: MediaStream | null): void {
  mediaStream?.getTracks().forEach((track) => {
    track.stop();
  });
}

/**
 * Signal-driven `navigator.mediaDevices.getDisplayMedia()` primitive with per-track `ended`
 * listeners for browser stop-sharing controls, SSR safety, and automatic `DestroyRef` cleanup.
 *
 * Works zero-config without registering `provideCamera()` or `provideMediaDevices()`.
 */
export function injectDisplayMedia(options?: DisplayMediaOptions): DisplayMediaRef {
  return assertInjector(injectDisplayMedia, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);
    const nav = inject(NAVIGATOR);
    const destroyRef = inject(DestroyRef);

    const isSupportedSig = signal<boolean>(
      isBrowser &&
        typeof nav !== 'undefined' &&
        typeof nav.mediaDevices?.getDisplayMedia === 'function',
    );
    const streamSig = signal<MediaStream | null>(null);
    const enabledSig = signal<boolean>(false);
    const errorSig = signal<Error | null>(null);

    let currentStream: MediaStream | null = null;
    let requestVersion = 0;
    let isDestroyed = false;
    let trackCleanups: Array<() => void> = [];

    const detachTrackListeners = (): void => {
      for (const cleanup of trackCleanups) {
        cleanup();
      }
      trackCleanups = [];
    };

    const stop = (): void => {
      requestVersion += 1;
      detachTrackListeners();
      stopStreamTracks(currentStream);
      currentStream = null;
      streamSig.set(null);
      enabledSig.set(false);
    };

    const attachTrackListeners = (mediaStream: MediaStream): void => {
      detachTrackListeners();
      for (const track of mediaStream.getTracks()) {
        if (typeof track.addEventListener === 'function') {
          const onEnded = (): void => {
            stop();
          };
          track.addEventListener('ended', onEnded);
          trackCleanups.push(() => {
            if (typeof track.removeEventListener === 'function') {
              track.removeEventListener('ended', onEnded);
            }
          });
        }
      }
    };

    const start = async (constraints?: DisplayMediaStreamOptions): Promise<MediaStream | null> => {
      if (isDestroyed) {
        return null;
      }

      if (!isSupportedSig()) {
        errorSig.set(new Error('Display Media API is not supported in this environment'));
        return null;
      }

      if (currentStream && !constraints) {
        return currentStream;
      }

      if (currentStream) {
        stop();
      }

      const version = ++requestVersion;
      errorSig.set(null);

      const resolvedConstraints: DisplayMediaStreamOptions = constraints ?? {
        video: options?.video ?? true,
        audio: options?.audio ?? false,
      };

      try {
        const mediaStream = await nav.mediaDevices.getDisplayMedia(resolvedConstraints);
        if (isDestroyed || version !== requestVersion) {
          stopStreamTracks(mediaStream);
          return null;
        }
        currentStream = mediaStream;
        attachTrackListeners(mediaStream);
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
      start,
      stop,
    };
  });
}
