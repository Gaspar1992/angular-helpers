import { effect, inject, Injector, isSignal, untracked, type Signal } from '@angular/core';
import { assertInjector, type InjectorOptions, type MaybeSignal } from '@angular-helpers/core';
import { createMediaStreamController } from './media-stream-lifecycle.internal';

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

/**
 * Signal-driven `navigator.mediaDevices.getUserMedia()` primitive with reactive constraint
 * switching, stale async guards, SSR safety, and automatic `DestroyRef` track cleanup.
 *
 * Works zero-config without registering `provideCamera()` or `provideMediaDevices()`.
 */
export function injectUserMedia(options?: UserMediaOptions): UserMediaRef {
  return assertInjector(injectUserMedia, options?.injector, () => {
    const injector = inject(Injector);

    const controller = createMediaStreamController({
      isSupported: (nav) => typeof nav.mediaDevices?.getUserMedia === 'function',
      unsupportedErrorMessage: 'User Media API is not supported in this environment',
      acquire: (nav) => {
        const rawConstraints = options?.constraints;
        const resolvedConstraints: MediaStreamConstraints = rawConstraints
          ? isSignal(rawConstraints)
            ? untracked(() => rawConstraints())
            : rawConstraints
          : DEFAULT_CONSTRAINTS;
        return nav.mediaDevices.getUserMedia(resolvedConstraints);
      },
    });

    const restart = async (): Promise<MediaStream | null> => {
      controller.stop();
      return controller.start();
    };

    const autoSwitch = options?.autoSwitch ?? true;
    const constraintsOption = options?.constraints;

    if (controller.isBrowser && autoSwitch && constraintsOption && isSignal(constraintsOption)) {
      let lastConstraints = untracked(() => constraintsOption());
      effect(
        () => {
          const nextConstraints = constraintsOption();
          if (Object.is(nextConstraints, lastConstraints)) {
            return;
          }
          lastConstraints = nextConstraints;
          if (!controller.isDestroyed() && untracked(() => controller.enabled())) {
            void restart();
          }
        },
        { injector },
      );
    }

    return {
      stream: controller.stream,
      enabled: controller.enabled,
      isSupported: controller.isSupported,
      error: controller.error,
      start: controller.start,
      stop: controller.stop,
      restart,
    };
  });
}
