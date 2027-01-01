import type { Signal } from '@angular/core';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { createMediaStreamController } from './media-stream-lifecycle.internal';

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

/**
 * Signal-driven `navigator.mediaDevices.getDisplayMedia()` primitive with per-track `ended`
 * listeners for browser stop-sharing controls, SSR safety, and automatic `DestroyRef` cleanup.
 *
 * Works zero-config without registering `provideCamera()` or `provideMediaDevices()`.
 */
export function injectDisplayMedia(options?: DisplayMediaOptions): DisplayMediaRef {
  return assertInjector(injectDisplayMedia, options?.injector, () => {
    let trackCleanups: Array<() => void> = [];

    const detachTrackListeners = (): void => {
      for (const cleanup of trackCleanups) {
        cleanup();
      }
      trackCleanups = [];
    };

    const attachTrackListeners = (mediaStream: MediaStream, stop: () => void): void => {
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

    const controller = createMediaStreamController<DisplayMediaStreamOptions>({
      isSupported: (nav) => typeof nav.mediaDevices?.getDisplayMedia === 'function',
      unsupportedErrorMessage: 'Display Media API is not supported in this environment',
      shouldRestartOnStart: (constraints) => Boolean(constraints),
      acquire: (nav, constraints) =>
        nav.mediaDevices.getDisplayMedia(
          constraints ?? {
            video: options?.video ?? true,
            audio: options?.audio ?? false,
          },
        ),
      onStreamAcquired: attachTrackListeners,
      onBeforeStop: detachTrackListeners,
    });

    return {
      stream: controller.stream,
      enabled: controller.enabled,
      isSupported: controller.isSupported,
      error: controller.error,
      start: controller.start,
      stop: controller.stop,
    };
  });
}
