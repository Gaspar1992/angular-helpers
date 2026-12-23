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
import {
  assertInjector,
  createPausable,
  type InjectorOptions,
  type MaybeSignal,
  type Pausable,
  type PausableOptions,
  WINDOW,
} from '@angular-helpers/core';

export interface MediaQueryOptions extends InjectorOptions, PausableOptions {
  defaultValue?: boolean;
  /** When `true`, returns a `MediaQueryRef` with `Pausable` controls instead of a plain `Signal<boolean>`. */
  controls?: boolean;
}

export interface MediaQueryRef extends Pausable {
  /** Readonly signal reflecting whether the media query currently matches. */
  readonly value: Signal<boolean>;
  /** Whether `window.matchMedia` is supported in the current runtime. */
  readonly isSupported: Signal<boolean>;
}

/**
 * Evaluates a media query reactively and returns a Readonly Signal<boolean> (or `MediaQueryRef`
 * when `{ controls: true }` is passed) that updates when viewport or query signal changes occur.
 * SSR-safe: returns options.defaultValue (or false) on the server.
 */
export function injectMediaQuery(
  query: MaybeSignal<string>,
  options: MediaQueryOptions & { controls: true },
): MediaQueryRef;
export function injectMediaQuery(
  query: MaybeSignal<string>,
  options?: MediaQueryOptions & { controls?: false },
): Signal<boolean>;
export function injectMediaQuery(
  query: MaybeSignal<string>,
  options?: MediaQueryOptions,
): Signal<boolean> | MediaQueryRef {
  return assertInjector(injectMediaQuery, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const win = inject(WINDOW);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = isBrowser && !!win && 'matchMedia' in win;
    const isSupported = signal<boolean>(supported);
    const defaultValue = options?.defaultValue ?? false;
    const matches = signal<boolean>(defaultValue);

    let mediaQueryList: MediaQueryList | null = null;
    let currentQuery: string | undefined;

    const listener = (event: MediaQueryListEvent | MediaQueryList): void => {
      matches.set(event.matches);
    };

    const detach = (): void => {
      if (mediaQueryList) {
        mediaQueryList.removeEventListener('change', listener);
        mediaQueryList = null;
      }
      currentQuery = undefined;
    };

    const attach = (nextQuery: string): void => {
      detach();
      currentQuery = nextQuery;
      mediaQueryList = win!.matchMedia(nextQuery);
      matches.set(mediaQueryList.matches);
      mediaQueryList.addEventListener('change', listener);
    };

    const controller = createPausable({
      enabled: supported,
      immediate: options?.immediate ?? true,
      destroyRef,
      onStart: () => {
        const initialQuery = isSignal(query) ? untracked(() => query()) : query;
        attach(initialQuery);

        const effectRef = isSignal(query)
          ? effect(
              () => {
                const nextQuery = query();
                if (nextQuery !== currentQuery) {
                  attach(nextQuery);
                }
              },
              { injector },
            )
          : undefined;

        return () => {
          effectRef?.destroy();
          detach();
        };
      },
    });

    const value = matches.asReadonly();

    if (options?.controls) {
      return {
        value,
        isSupported: isSupported.asReadonly(),
        isActive: controller.isActive,
        pause: controller.pause,
        resume: controller.resume,
        stop: controller.stop,
      };
    }

    return value;
  });
}
