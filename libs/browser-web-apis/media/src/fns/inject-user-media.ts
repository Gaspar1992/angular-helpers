import {
  DestroyRef,
  effect,
  inject,
  Injector,
  isSignal,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, type MaybeSignal } from '@angular-helpers/core';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';

export interface UserMediaOptions extends InjectorOptions {
  /**
   * Static or reactive `MediaStreamConstraints` passed to `navigator.mediaDevices.getUserMedia()`.
   * Defaults to `{ audio: false, video: true }`.
   */
  constraints?: MaybeSignal<MediaStreamConstraints>;
  /**
   * Whether to automatically restart an active stream when reactive `constraints` change.
   * Defaults to `true`.
   */
  autoSwitch?: boolean;
}

export interface UserMediaRef {
  /** Currently active `MediaStream`, or `null` when stopped. */
  readonly stream: Signal<MediaStream | null>;
  /** Whether a user media stream is currently active. */
  readonly enabled: Signal<boolean>;
  /** Whether `navigator.mediaDevices.getUserMedia` is supported in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Latest error encountered while requesting user media, or `null`. */
  readonly error: Signal<Error | null>;
  /** Requests user media and starts the stream. Returns the active stream, or `null` on failure/unsupported. */
  start(): Promise<MediaStream | null>;
  /** Stops all active tracks and resets `stream` and `enabled`. */
  stop(): void;
  /** Stops any active stream and starts a fresh stream with the current constraints. */
  restart(): Promise<MediaStream | null>;
}

const DEFAULT_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: true,
};

function stopStreamTracks(mediaStream: MediaStream | null): void {
  mediaStream?.getTracks().forEach((track) => {
    track.stop();
  });
}

/**
 * Signal-driven `navigator.mediaDevices.getUserMedia()` primitive with reactive constraint
 * switching, stale async guards, SSR safety, and automatic `DestroyRef` track cleanup.
 *
 * Works zero-config without registering `provideCamera()` or `provideMediaDevices()`.
 */
export function injectUserMedia(options?: UserMediaOptions): UserMediaRef {
  return assertInjector(injectUserMedia, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);
    const nav = inject(NAVIGATOR);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);

    const isSupportedSig = signal<boolean>(
      isBrowser &&
        typeof nav !== 'undefined' &&
        typeof nav.mediaDevices?.getUserMedia === 'function',
    );
    const streamSig = signal<MediaStream | null>(null);
    const enabledSig = signal<boolean>(false);
    const errorSig = signal<Error | null>(null);

    let currentStream: MediaStream | null = null;
    let requestVersion = 0;
    let isDestroyed = false;

    const stop = (): void => {
      requestVersion += 1;
      stopStreamTracks(currentStream);
      currentStream = null;
      streamSig.set(null);
      enabledSig.set(false);
    };

    const start = async (): Promise<MediaStream | null> => {
      if (isDestroyed) {
        return null;
      }

      if (!isSupportedSig()) {
        errorSig.set(new Error('User Media API is not supported in this environment'));
        return null;
      }

      if (currentStream) {
        return currentStream;
      }

      const version = ++requestVersion;
      errorSig.set(null);

      const rawConstraints = options?.constraints;
      const resolvedConstraints: MediaStreamConstraints = rawConstraints
        ? isSignal(rawConstraints)
          ? untracked(() => rawConstraints())
          : rawConstraints
        : DEFAULT_CONSTRAINTS;

      try {
        const mediaStream = await nav.mediaDevices.getUserMedia(resolvedConstraints);
        if (isDestroyed || version !== requestVersion) {
          stopStreamTracks(mediaStream);
          return null;
        }
        currentStream = mediaStream;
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

    const restart = async (): Promise<MediaStream | null> => {
      stop();
      return start();
    };

    const autoSwitch = options?.autoSwitch ?? true;
    const constraintsOption = options?.constraints;

    if (isBrowser && autoSwitch && constraintsOption && isSignal(constraintsOption)) {
      let lastConstraints = untracked(() => constraintsOption());
      effect(
        () => {
          const nextConstraints = constraintsOption();
          if (Object.is(nextConstraints, lastConstraints)) {
            return;
          }
          lastConstraints = nextConstraints;
          if (!isDestroyed && untracked(() => enabledSig())) {
            void restart();
          }
        },
        { injector },
      );
    }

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
      restart,
    };
  });
}
