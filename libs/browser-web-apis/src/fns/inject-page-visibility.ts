import { computed, DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { type Subscription } from 'rxjs';

import { type VisibilityState } from '../services/page-visibility.service';
import { pageVisibilityStream } from '../utils/page-visibility.utils';

export interface PageVisibilityRef {
  readonly state: Signal<VisibilityState>;
  readonly isVisible: Signal<boolean>;
  readonly isHidden: Signal<boolean>;
}

export function injectPageVisibility(options?: InjectorOptions): PageVisibilityRef {
  return assertInjector(injectPageVisibility, options?.injector, () => {
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);

    const state = signal<VisibilityState>(
      isBrowser && typeof document !== 'undefined'
        ? (document.visibilityState as VisibilityState)
        : 'visible',
    );

    if (isBrowser) {
      const sub: Subscription = pageVisibilityStream().subscribe((s) => state.set(s));

      destroyRef.onDestroy(() => {
        sub.unsubscribe();
      });
    }

    return {
      state: state.asReadonly(),
      isVisible: computed(() => state() === 'visible'),
      isHidden: computed(() => state() !== 'visible'),
    };
  });
}
