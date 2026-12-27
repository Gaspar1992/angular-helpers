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
} from '@angular-helpers/core';
import { NAVIGATOR } from '../tokens/ssr.token';

export interface PermissionStateOptions extends InjectorOptions, PausableOptions {}

export interface PermissionStateRef extends Pausable {
  readonly state: Signal<PermissionState | 'unsupported' | 'loading'>;
  readonly isSupported: Signal<boolean>;
}

/**
 * Queries and tracks a PermissionState reactively.
 * Accepts either a static `PermissionName` or a reactive `Signal<PermissionName>`.
 * Catch TypeError on Firefox and return a synthetic 'prompt' state.
 * SSR-safe: returns isSupported = false, state = 'unsupported' on the server.
 */
export function injectPermissionState(
  name: MaybeSignal<PermissionName>,
  options?: PermissionStateOptions,
): PermissionStateRef {
  return assertInjector(injectPermissionState, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);
    const nav = inject(NAVIGATOR);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);

    const hasApi = isBrowser && typeof nav !== 'undefined' && !!nav.permissions;
    const isSupportedSig = signal<boolean>(hasApi);
    const stateSig = signal<PermissionState | 'unsupported' | 'loading'>(
      hasApi ? 'loading' : 'unsupported',
    );

    let statusRef: PermissionStatus | null = null;
    let queryGeneration = 0;
    let lastQueriedName: PermissionName | undefined;

    const listener = (): void => {
      if (statusRef) {
        stateSig.set(statusRef.state);
      }
    };

    const detachStatus = (): void => {
      queryGeneration += 1;
      lastQueriedName = undefined;
      if (statusRef) {
        statusRef.removeEventListener('change', listener);
        statusRef = null;
      }
    };

    const queryPermission = (permissionName: PermissionName): void => {
      detachStatus();
      lastQueriedName = permissionName;
      const gen = queryGeneration;
      stateSig.set('loading');

      nav.permissions
        .query({ name: permissionName })
        .then((status) => {
          if (gen !== queryGeneration) {
            return;
          }
          statusRef = status;
          stateSig.set(status.state);
          status.addEventListener('change', listener);
        })
        .catch((err) => {
          if (gen !== queryGeneration) {
            return;
          }
          if (err instanceof TypeError) {
            // Firefox throws TypeError for some queries, return synthetic 'prompt' state
            stateSig.set('prompt');
          } else {
            stateSig.set('unsupported');
          }
        });
    };

    const controller = createPausable({
      enabled: hasApi,
      immediate: options?.immediate ?? true,
      destroyRef,
      onStart: () => {
        const initialName = isSignal(name) ? untracked(() => name()) : name;
        queryPermission(initialName);

        const effectRef = isSignal(name)
          ? effect(
              () => {
                const nextName = name();
                if (nextName !== lastQueriedName) {
                  queryPermission(nextName);
                }
              },
              { injector },
            )
          : undefined;

        return () => {
          effectRef?.destroy();
          detachStatus();
        };
      },
    });

    return {
      state: stateSig.asReadonly(),
      isSupported: isSupportedSig.asReadonly(),
      isActive: controller.isActive,
      pause: controller.pause,
      resume: controller.resume,
      stop: controller.stop,
    };
  });
}
