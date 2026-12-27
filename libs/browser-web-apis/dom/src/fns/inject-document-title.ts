import {
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injector,
  isSignal,
  PLATFORM_ID,
  signal,
  untracked,
  type WritableSignal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type MaybeSignal,
  type Pausable,
  type PausableOptions,
} from '@angular-helpers/core';

export interface DocumentTitleOptions extends InjectorOptions, PausableOptions {
  restoreOnDestroy?: boolean;
}

export interface DocumentTitleRef extends Pausable {
  readonly title: WritableSignal<string>;
}

/**
 * Syncs the document title reactively using a WritableSignal.
 * Accepts either a static initial title or a reactive `Signal<string>`.
 * Optionally restores the original title when the component/context is destroyed.
 * SSR-safe: returns a safe signal and does not mutate the document title on the server.
 */
export function injectDocumentTitle(
  initialTitle?: MaybeSignal<string>,
  options?: DocumentTitleOptions,
): DocumentTitleRef {
  return assertInjector(injectDocumentTitle, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const doc = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const isBrowser = isPlatformBrowser(platformId);

    const resolvedInitial = isSignal(initialTitle)
      ? untracked(() => initialTitle())
      : (initialTitle ?? (isBrowser ? doc.title : ''));
    const titleSig = signal<string>(resolvedInitial);

    let lastSourceTitle = isSignal(initialTitle) ? resolvedInitial : undefined;

    if (isBrowser && options?.restoreOnDestroy) {
      const originalTitle = doc.title;
      destroyRef.onDestroy(() => {
        doc.title = originalTitle;
      });
    }

    const controller = createPausable({
      enabled: isBrowser,
      immediate: options?.immediate ?? true,
      destroyRef,
      onStart: () => {
        const effectRef = effect(
          () => {
            if (isSignal(initialTitle)) {
              const nextSource = initialTitle();
              if (!Object.is(nextSource, lastSourceTitle)) {
                lastSourceTitle = nextSource;
                titleSig.set(nextSource);
              }
            }
            doc.title = titleSig();
          },
          { injector },
        );

        return () => {
          effectRef.destroy();
        };
      },
    });

    return {
      title: titleSig,
      isActive: controller.isActive,
      pause: controller.pause,
      resume: controller.resume,
      stop: controller.stop,
    };
  });
}
