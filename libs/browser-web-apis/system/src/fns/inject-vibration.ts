import { inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, NAVIGATOR } from '@angular-helpers/core';
import type { VibrationPattern, VibrationPreset } from '../services/vibration.service';

export interface VibrationRef {
  /** True when the Vibration API (`navigator.vibrate`) is available. */
  readonly isSupported: Signal<boolean>;
  /** Built-in haptic vibration presets. */
  readonly presets: VibrationPreset;
  vibrate(pattern?: VibrationPattern): boolean;
  success(): boolean;
  error(): boolean;
  notification(): boolean;
  doubleTap(): boolean;
  stop(): boolean;
}

const DEFAULT_PRESETS: VibrationPreset = {
  success: [50, 30, 50],
  error: [100, 50, 100, 50, 100],
  notification: [200],
  doubleTap: [50, 100, 50],
};

/**
 * Signal-first injection primitive for the Vibration API (`navigator.vibrate`).
 * SSR-safe: reports `isSupported() === false` and returns `false` on the server.
 */
export function injectVibration(options?: InjectorOptions): VibrationRef {
  return assertInjector(injectVibration, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const nav = inject(NAVIGATOR);
    const isBrowser = isPlatformBrowser(platformId);
    const supported = isBrowser && Boolean(nav && typeof nav.vibrate === 'function');

    const isSupported = signal<boolean>(supported);

    const vibrate = (pattern: VibrationPattern = 200): boolean => {
      if (!supported) return false;
      return nav.vibrate(pattern);
    };

    return {
      isSupported: isSupported.asReadonly(),
      presets: DEFAULT_PRESETS,
      vibrate,
      success: () => vibrate(DEFAULT_PRESETS.success),
      error: () => vibrate(DEFAULT_PRESETS.error),
      notification: () => vibrate(DEFAULT_PRESETS.notification),
      doubleTap: () => vibrate(DEFAULT_PRESETS.doubleTap),
      stop: () => vibrate(0),
    };
  });
}
