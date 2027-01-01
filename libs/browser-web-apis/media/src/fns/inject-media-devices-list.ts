import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { NAVIGATOR } from '@angular-helpers/browser-web-apis/common';

export interface MediaDevicesListOptions extends InjectorOptions {
  /**
   * Whether to automatically call `ensurePermissions()` on initialization in the browser
   * to hydrate device labels. Defaults to `false`.
   */
  requestPermissions?: boolean;
  /**
   * `MediaStreamConstraints` used when requesting temporary media permissions via `ensurePermissions()`.
   * Defaults to `{ audio: true, video: true }`.
   */
  constraints?: MediaStreamConstraints;
}

export interface MediaDevicesListRef {
  /** All enumerated `MediaDeviceInfo` entries. */
  readonly devices: Signal<MediaDeviceInfo[]>;
  /** Filtered `videoinput` devices (cameras). */
  readonly videoInputs: Signal<MediaDeviceInfo[]>;
  /** Filtered `audioinput` devices (microphones). */
  readonly audioInputs: Signal<MediaDeviceInfo[]>;
  /** Filtered `audiooutput` devices (speakers). */
  readonly audioOutputs: Signal<MediaDeviceInfo[]>;
  /** Whether media permissions have been granted (labels hydrated). */
  readonly permissionGranted: Signal<boolean>;
  /** Whether `navigator.mediaDevices.enumerateDevices` is supported in the current environment. */
  readonly isSupported: Signal<boolean>;
  /** Latest error encountered while enumerating devices or requesting permissions, or `null`. */
  readonly error: Signal<Error | null>;
  /**
   * Requests temporary media access when permissions have not yet been granted, stops all
   * temporary tracks immediately, and re-enumerates devices to hydrate labels.
   */
  ensurePermissions(): Promise<boolean>;
}

const DEFAULT_PERMISSION_CONSTRAINTS: MediaStreamConstraints = {
  audio: true,
  video: true,
};

/**
 * Signal-driven reactive media device list primitive with filtered camera/microphone/speaker
 * signals, permission-aware label hydration, `devicechange` subscription, SSR safety, and
 * automatic `DestroyRef` cleanup.
 *
 * Works zero-config without registering `provideCamera()` or `provideMediaDevices()`.
 */
export function injectMediaDevicesList(options?: MediaDevicesListOptions): MediaDevicesListRef {
  return assertInjector(injectMediaDevicesList, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);
    const nav = inject(NAVIGATOR);
    const destroyRef = inject(DestroyRef);

    const isSupportedSig = signal<boolean>(
      isBrowser &&
        typeof nav !== 'undefined' &&
        typeof nav.mediaDevices?.enumerateDevices === 'function',
    );
    const devicesSig = signal<MediaDeviceInfo[]>([]);
    const videoInputs = computed(() =>
      devicesSig().filter((device) => device.kind === 'videoinput'),
    );
    const audioInputs = computed(() =>
      devicesSig().filter((device) => device.kind === 'audioinput'),
    );
    const audioOutputs = computed(() =>
      devicesSig().filter((device) => device.kind === 'audiooutput'),
    );
    const permissionGrantedSig = signal<boolean>(false);
    const errorSig = signal<Error | null>(null);

    let isDestroyed = false;
    let updateVersion = 0;

    const update = async (): Promise<void> => {
      if (isDestroyed || !isSupportedSig()) {
        return;
      }

      const version = ++updateVersion;
      try {
        const list = await nav.mediaDevices.enumerateDevices();
        if (isDestroyed || version !== updateVersion) {
          return;
        }
        devicesSig.set(list);
        errorSig.set(null);
        if (list.some((device) => Boolean(device.label))) {
          permissionGrantedSig.set(true);
        }
      } catch (err) {
        if (isDestroyed || version !== updateVersion) {
          return;
        }
        errorSig.set(err instanceof Error ? err : new Error(String(err)));
      }
    };

    const ensurePermissions = async (): Promise<boolean> => {
      if (isDestroyed || !isSupportedSig()) {
        return false;
      }

      if (permissionGrantedSig()) {
        return true;
      }

      if (typeof nav.mediaDevices.getUserMedia !== 'function') {
        errorSig.set(new Error('User Media API is not supported in this environment'));
        return false;
      }

      let tempStream: MediaStream | null = null;
      try {
        tempStream = await nav.mediaDevices.getUserMedia(
          options?.constraints ?? DEFAULT_PERMISSION_CONSTRAINTS,
        );
      } catch (err) {
        if (!isDestroyed) {
          errorSig.set(err instanceof Error ? err : new Error(String(err)));
          permissionGrantedSig.set(false);
        }
        return false;
      } finally {
        tempStream?.getTracks().forEach((track) => {
          track.stop();
        });
      }

      if (isDestroyed) {
        return false;
      }

      permissionGrantedSig.set(true);
      await update();
      return true;
    };

    const handleDeviceChange = (): void => {
      void update();
    };

    if (isSupportedSig()) {
      if (typeof nav.mediaDevices.addEventListener === 'function') {
        nav.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      }
      if (options?.requestPermissions) {
        void ensurePermissions();
      } else {
        void update();
      }
    }

    destroyRef.onDestroy(() => {
      isDestroyed = true;
      if (isSupportedSig() && typeof nav.mediaDevices.removeEventListener === 'function') {
        nav.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      }
    });

    return {
      devices: devicesSig.asReadonly(),
      videoInputs,
      audioInputs,
      audioOutputs,
      permissionGranted: permissionGrantedSig.asReadonly(),
      isSupported: isSupportedSig.asReadonly(),
      error: errorSig.asReadonly(),
      ensurePermissions,
    };
  });
}
