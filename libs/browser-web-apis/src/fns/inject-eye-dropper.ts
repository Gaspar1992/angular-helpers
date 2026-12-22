import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions, WINDOW } from '@angular-helpers/core';
import type { EyeDropperResult } from '../services/eye-dropper.service';

export interface EyeDropperRef {
  readonly isSupported: Signal<boolean>;
  readonly color: Signal<string | null>;
  readonly error: Signal<Error | null>;
  readonly isOpening: Signal<boolean>;
  open(options?: { signal?: AbortSignal }): Promise<EyeDropperResult | null>;
}

interface WindowWithEyeDropper extends Window {
  EyeDropper?: any;
}

export function injectEyeDropper(options?: InjectorOptions): EyeDropperRef {
  return assertInjector(injectEyeDropper, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const destroyRef = inject(DestroyRef);
    const win = inject(WINDOW);
    const isBrowser = isPlatformBrowser(platformId);

    const supported = signal<boolean>(false);
    const color = signal<string | null>(null);
    const error = signal<Error | null>(null);
    const isOpening = signal<boolean>(false);

    if (isBrowser) {
      let destroyed = false;
      queueMicrotask(() => {
        if (destroyed) return;
        const hasDropper = Boolean(win && 'EyeDropper' in win);
        supported.set(hasDropper && Boolean(win.isSecureContext));
      });

      destroyRef.onDestroy(() => {
        destroyed = true;
      });
    }

    const open = async (options?: { signal?: AbortSignal }): Promise<EyeDropperResult | null> => {
      if (!supported()) {
        error.set(new Error('EyeDropper API is not supported in this environment'));
        return null;
      }

      const EyeDropperClass = (win as unknown as WindowWithEyeDropper).EyeDropper;
      const dropper = new EyeDropperClass();

      isOpening.set(true);
      error.set(null);

      try {
        const result = await dropper.open(options);
        color.set(result.sRGBHex);
        return result;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') {
          // User canceled, not an error
          return null;
        }
        const err = e instanceof Error ? e : new Error(String(e));
        error.set(err);
        return null;
      } finally {
        isOpening.set(false);
      }
    };

    return {
      isSupported: supported.asReadonly(),
      color: color.asReadonly(),
      error: error.asReadonly(),
      isOpening: isOpening.asReadonly(),
      open,
    };
  });
}
