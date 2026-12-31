import {
  computed,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  inject,
  isSignal,
  PLATFORM_ID,
  signal,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { type ElementInput } from '@angular-helpers/browser-web-apis/common';

export interface FullscreenOptions extends InjectorOptions {
  /**
   * Automatically exit fullscreen when the injection context is destroyed
   * while this instance is in fullscreen. Defaults to `false`.
   */
  autoExit?: boolean;
}

export interface FullscreenRef {
  readonly isFullscreen: Signal<boolean>;
  readonly isSupported: Signal<boolean>;
  readonly fullscreenElement: Signal<Element | null>;
  enter: (element?: ElementInput) => Promise<void>;
  exit: () => Promise<void>;
  toggle: (element?: ElementInput) => Promise<void>;
}

function resolveElement(input: ElementInput | null | undefined): Element | null {
  const raw = isSignal(input) ? input() : input;
  if (!raw) {
    return null;
  }
  return raw instanceof ElementRef ? (raw.nativeElement ?? null) : raw;
}

function isElementInput(value: unknown): value is ElementInput {
  if (value === null || value === undefined) {
    return false;
  }
  if (isSignal(value) || value instanceof ElementRef) {
    return true;
  }
  return typeof Element !== 'undefined' && value instanceof Element;
}

/**
 * Signal-first injection primitive for the Fullscreen API.
 * Optionally binds to a reactive `ElementInput` target to scope `isFullscreen`,
 * exposes the active `fullscreenElement`, supports `autoExit` on destroy,
 * and automatically cleans up listeners on destroy.
 */
export function injectFullscreen(options?: FullscreenOptions): FullscreenRef;
export function injectFullscreen(target: ElementInput, options?: FullscreenOptions): FullscreenRef;
export function injectFullscreen(
  targetOrOptions?: ElementInput | FullscreenOptions,
  maybeOptions?: FullscreenOptions,
): FullscreenRef {
  const hasTarget = isElementInput(targetOrOptions);
  const boundTarget = hasTarget ? targetOrOptions : undefined;
  const options = hasTarget ? maybeOptions : (targetOrOptions as FullscreenOptions | undefined);

  return assertInjector(injectFullscreen, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const document = inject(DOCUMENT);
    const destroyRef = inject(DestroyRef);

    const isBrowser = isPlatformBrowser(platformId);
    const doc = document as Document & {
      webkitFullscreenEnabled?: boolean;
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };

    const supported = isBrowser && !!(doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled);
    const readFullscreenElement = (): Element | null =>
      isBrowser ? (doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null) : null;

    const isSupported = signal(supported);
    const fullscreenElement = signal<Element | null>(readFullscreenElement());
    const isFullscreen = computed(() => {
      const active = fullscreenElement();
      if (active === null) {
        return false;
      }
      if (boundTarget !== undefined) {
        return active === resolveElement(boundTarget);
      }
      return true;
    });

    const enter = async (element?: ElementInput): Promise<void> => {
      if (!supported) {
        throw new Error('Fullscreen API not supported in this browser');
      }
      const targetEl =
        element !== undefined
          ? resolveElement(element)
          : boundTarget !== undefined
            ? resolveElement(boundTarget)
            : document.documentElement;
      if (!targetEl) {
        return;
      }
      const target = targetEl as Element & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (target.requestFullscreen) {
        await target.requestFullscreen();
      } else if (target.webkitRequestFullscreen) {
        await target.webkitRequestFullscreen();
      }
      fullscreenElement.set(readFullscreenElement());
    };

    const exit = async (): Promise<void> => {
      if (!isBrowser) {
        return;
      }
      fullscreenElement.set(readFullscreenElement());
      if (!isFullscreen()) {
        return;
      }
      if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
      fullscreenElement.set(readFullscreenElement());
    };

    const toggle = async (element?: ElementInput): Promise<void> => {
      if (isBrowser) {
        fullscreenElement.set(readFullscreenElement());
      }
      if (isFullscreen()) {
        await exit();
      } else {
        await enter(element);
      }
    };

    if (isBrowser) {
      const onFullscreenChange = () => {
        fullscreenElement.set(readFullscreenElement());
      };
      document.addEventListener('fullscreenchange', onFullscreenChange);
      document.addEventListener('webkitfullscreenchange', onFullscreenChange);
      destroyRef.onDestroy(() => {
        document.removeEventListener('fullscreenchange', onFullscreenChange);
        document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
        if (options?.autoExit) {
          void exit().catch(() => {});
        }
      });
    }

    return {
      isFullscreen,
      isSupported: isSupported.asReadonly(),
      fullscreenElement: fullscreenElement.asReadonly(),
      enter,
      exit,
      toggle,
    };
  });
}
