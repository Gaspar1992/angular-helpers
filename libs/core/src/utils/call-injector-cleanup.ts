import { DestroyRef, type Injector } from '@angular/core';

/**
 * Internal helper shared across `@angular-helpers/core` entry points (`signalMethod`, `rxMethod`)
 * to register a cleanup callback on a call-scoped `DestroyRef` whenever `callInjector` differs
 * from the owning `defaultInjector`.
 *
 * @internal
 */
export function ɵregisterCallInjectorCleanup(
  callInjector: Injector | undefined,
  defaultInjector: Injector,
  cleanup: () => void,
): (() => void) | undefined {
  if (!callInjector || callInjector === defaultInjector) {
    return undefined;
  }
  return callInjector.get(DestroyRef).onDestroy(cleanup);
}
