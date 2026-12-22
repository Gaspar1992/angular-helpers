import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { type Subscription } from 'rxjs';

import {
  type OrientationInfo,
  type OrientationLockType,
  type OrientationType,
} from '../services/screen-orientation.service';
import { getOrientationSnapshot, screenOrientationStream } from '../utils/screen-orientation.utils';

export interface ScreenOrientationRef {
  readonly orientation: Signal<OrientationInfo>;
  readonly type: Signal<OrientationType>;
  readonly angle: Signal<number>;
  readonly isPortrait: Signal<boolean>;
  readonly isLandscape: Signal<boolean>;
  lock(orientation: OrientationLockType): Promise<void>;
  unlock(): void;
}

interface ScreenOrientationWithLock extends ScreenOrientation {
  lock(orientation: OrientationLockType): Promise<void>;
}

export function injectScreenOrientation(options?: InjectorOptions): ScreenOrientationRef {
  return assertInjector(injectScreenOrientation, options?.injector, () => {
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);

    const orientation = signal<OrientationInfo>({ type: 'portrait-primary', angle: 0 });

    if (isBrowser) {
      let sub: Subscription | null = null;
      let destroyed = false;

      queueMicrotask(() => {
        if (destroyed) return;
        orientation.set(getOrientationSnapshot());
        sub = screenOrientationStream().subscribe((o) => orientation.set(o));
      });

      destroyRef.onDestroy(() => {
        destroyed = true;
        if (sub) {
          sub.unsubscribe();
        }
      });
    }

    return {
      orientation: orientation.asReadonly(),
      type: computed(() => orientation().type),
      angle: computed(() => orientation().angle),
      isPortrait: computed(() => orientation().type.startsWith('portrait')),
      isLandscape: computed(() => orientation().type.startsWith('landscape')),

      async lock(o: OrientationLockType): Promise<void> {
        await (screen.orientation as ScreenOrientationWithLock).lock(o);
      },

      unlock(): void {
        screen.orientation.unlock();
      },
    };
  });
}
