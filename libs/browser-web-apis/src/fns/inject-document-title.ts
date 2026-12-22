import {
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  type WritableSignal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';

export interface DocumentTitleOptions extends InjectorOptions {
  restoreOnDestroy?: boolean;
}

export interface DocumentTitleRef {
  readonly title: WritableSignal<string>;
}

/**
 * Syncs the document title reactively using a WritableSignal.
 * Optionally restores the original title when the component/context is destroyed.
 * SSR-safe: returns a safe signal and does not mutate the document title on the server.
 */
export function injectDocumentTitle(
  initialTitle?: string,
  options?: DocumentTitleOptions,
): DocumentTitleRef {
  return assertInjector(injectDocumentTitle, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const doc = inject(DOCUMENT);
    const isBrowser = isPlatformBrowser(platformId);

    const initialVal = initialTitle ?? (isBrowser ? doc.title : '');
    const titleSig = signal<string>(initialVal);

    if (isBrowser) {
      const originalTitle = doc.title;

      effect(() => {
        const currentTitle = titleSig();
        doc.title = currentTitle;
      });

      if (options?.restoreOnDestroy) {
        const destroyRef = inject(DestroyRef);
        destroyRef.onDestroy(() => {
          doc.title = originalTitle;
        });
      }
    }

    return {
      title: titleSig,
    };
  });
}
