import {
  computed,
  DestroyRef,
  inject,
  NgZone,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

import { type GamepadState, isGamepadSupported, gamepadPollStream } from '../utils/gamepad.utils';

export interface GamepadRef {
  readonly state: Signal<GamepadState | null>;
  readonly connected: Signal<boolean>;
  readonly buttons: Signal<ReadonlyArray<{ pressed: boolean; value: number }>>;
  readonly axes: Signal<readonly number[]>;
}

export function injectGamepad(
  index: number,
  intervalMs = 16,
  options?: InjectorOptions,
): GamepadRef {
  return assertInjector(injectGamepad, options?.injector, () => {
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const ngZone = inject(NgZone, { optional: true });

    const state = signal<GamepadState | null>(null);

    if (isPlatformBrowser(platformId) && isGamepadSupported()) {
      const sub = gamepadPollStream(index, intervalMs, ngZone).subscribe((s) => {
        if (ngZone) {
          ngZone.run(() => state.set(s));
        } else {
          state.set(s);
        }
      });
      destroyRef.onDestroy(() => sub.unsubscribe());
    }

    return {
      state: state.asReadonly(),
      connected: computed(() => state()?.connected ?? false),
      buttons: computed(() => state()?.buttons ?? []),
      axes: computed(() => state()?.axes ?? []),
    };
  });
}
