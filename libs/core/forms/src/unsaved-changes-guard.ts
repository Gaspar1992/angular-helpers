import {
  computed,
  DestroyRef,
  inject,
  linkedSignal,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import {
  assertInjector,
  injectPlatform,
  WINDOW,
  type InjectorOptions,
} from '@angular-helpers/core';
import { AbstractControl } from '@angular/forms';
import type { CanDeactivateFn } from '@angular/router';
import type { SubscribableStream } from './form-signal.internal';

const DEFAULT_UNSAVED_CHANGES_MESSAGE = 'You have unsaved changes. Are you sure you want to leave?';

/**
 * Dirty-state source accepted by {@link unsavedChangesGuard}.
 */
export type UnsavedChangesSource = AbstractControl | Signal<boolean> | (() => boolean);

/**
 * Synchronous or asynchronous confirmation callback invoked when leaving a dirty view.
 */
export type UnsavedChangesConfirmFn = () => boolean | Promise<boolean>;

/**
 * Configuration options for {@link unsavedChangesGuard}.
 */
export interface UnsavedChangesGuardOptions extends InjectorOptions {
  /**
   * Custom confirmation callback invoked by `canDeactivate()` when unsaved changes exist.
   * Supports synchronous `boolean` or asynchronous `Promise<boolean>`.
   * When omitted, falls back to `window.confirm(message)` in browser environments
   * and returns `true` during SSR.
   */
  readonly confirm?: UnsavedChangesConfirmFn;
  /**
   * Message passed to the default `window.confirm()` prompt when `confirm` is omitted.
   * Defaults to `'You have unsaved changes. Are you sure you want to leave?'`.
   */
  readonly message?: string;
  /**
   * Whether to register a browser `beforeunload` listener while dirty.
   * Defaults to `true`.
   */
  readonly beforeUnload?: boolean;
}

/**
 * Handle returned by {@link unsavedChangesGuard} for tracking unsaved changes,
 * confirming navigation, marking state as saved, or bypassing the next prompt once.
 */
export interface UnsavedChangesGuard {
  /** Reactive signal reflecting whether unsaved changes are currently present. */
  readonly dirty: Signal<boolean>;
  /**
   * Evaluates whether navigation away from the current view is allowed.
   * Returns `true` immediately when clean or bypassed via `bypassOnce()`;
   * otherwise invokes `confirmOverride`, the guard's configured `confirm` callback,
   * or `window.confirm(message)` in browsers.
   */
  canDeactivate(confirmOverride?: UnsavedChangesConfirmFn): boolean | Promise<boolean>;
  /**
   * Marks the tracked form or state as saved, clearing the dirty state
   * (and calling `control.markAsPristine()` when tracking an `AbstractControl`).
   */
  markSaved(): void;
  /**
   * Bypasses the next `canDeactivate()` or `beforeunload` guard check once without prompting.
   */
  bypassOnce(): void;
}

/**
 * Structural component contract recognized by {@link createUnsavedChangesCanDeactivateGuard}
 * when called without an explicit guard selector.
 */
export interface HasUnsavedChangesGuard {
  readonly unsavedChangesGuard?: UnsavedChangesGuard | null;
  canDeactivate?: () => boolean | Promise<boolean>;
}

/**
 * Options for {@link createUnsavedChangesCanDeactivateGuard}.
 */
export interface UnsavedChangesCanDeactivateOptions<T> {
  /**
   * Optional route-level confirmation callback overriding the guard's default `confirm` handler.
   */
  readonly confirm?: (component: T) => boolean | Promise<boolean>;
}

/**
 * Tracks unsaved changes from an `AbstractControl`, `Signal<boolean>`, or predicate function,
 * registers an SSR-safe browser `beforeunload` listener via `injectPlatform()` and `WINDOW`
 * with automatic `DestroyRef` cleanup, and exposes `canDeactivate`, `markSaved`, and `bypassOnce`.
 */
export function unsavedChangesGuard(
  source: UnsavedChangesSource,
  options?: UnsavedChangesGuardOptions,
): UnsavedChangesGuard {
  return assertInjector(unsavedChangesGuard, options?.injector, () => {
    const destroyRef = inject(DestroyRef, { optional: true });
    const platform = injectPlatform();
    const win = platform.isBrowser ? inject(WINDOW) : null;
    const message = options?.message ?? DEFAULT_UNSAVED_CHANGES_MESSAGE;
    const registerBeforeUnload = options?.beforeUnload !== false;

    const isControl = source instanceof AbstractControl;
    const controlDirty = isControl ? signal<boolean>(source.dirty) : null;

    if (isControl && controlDirty) {
      const stream = source.events as unknown as SubscribableStream<unknown>;
      const subscription = stream.subscribe(() => {
        controlDirty.set(source.dirty);
      });
      destroyRef?.onDestroy(() => {
        subscription.unsubscribe();
      });
    }

    const readReactiveSource = (): boolean =>
      isControl && controlDirty ? controlDirty() : Boolean((source as () => boolean)());

    const markedSaved = linkedSignal({
      source: readReactiveSource,
      computation: () => false,
    });

    const dirty = computed(() => !markedSaved() && readReactiveSource());

    let bypassNext = false;

    const isDirtyNow = (): boolean => {
      if (untracked(markedSaved)) {
        return false;
      }
      return isControl ? source.dirty : Boolean((source as () => boolean)());
    };

    const consumeBypass = (): boolean => {
      if (bypassNext) {
        bypassNext = false;
        return true;
      }
      return false;
    };

    if (
      registerBeforeUnload &&
      platform.isBrowser &&
      win &&
      typeof win.addEventListener === 'function'
    ) {
      const onBeforeUnload = (event: BeforeUnloadEvent): void => {
        if (!isDirtyNow()) {
          return;
        }
        if (consumeBypass()) {
          return;
        }
        event.preventDefault();
        event.returnValue = '';
      };

      win.addEventListener('beforeunload', onBeforeUnload);
      destroyRef?.onDestroy(() => {
        win.removeEventListener('beforeunload', onBeforeUnload);
      });
    }

    const markSaved = (): void => {
      if (isControl && controlDirty) {
        source.markAsPristine();
        controlDirty.set(false);
        markedSaved.set(false);
      } else {
        markedSaved.set(true);
      }
    };

    const bypassOnce = (): void => {
      bypassNext = true;
    };

    const canDeactivate = (
      confirmOverride?: UnsavedChangesConfirmFn,
    ): boolean | Promise<boolean> => {
      if (consumeBypass()) {
        return true;
      }
      if (!isDirtyNow()) {
        return true;
      }
      const confirmFn = confirmOverride ?? options?.confirm;
      if (confirmFn) {
        return confirmFn();
      }
      if (platform.isBrowser && win && typeof win.confirm === 'function') {
        return win.confirm(message);
      }
      return true;
    };

    return {
      dirty,
      canDeactivate,
      markSaved,
      bypassOnce,
    };
  });
}

/**
 * Creates an Angular Router `CanDeactivateFn` backed by an {@link UnsavedChangesGuard}
 * selected from the active route component.
 */
export function createUnsavedChangesCanDeactivateGuard<T>(
  selectGuard: (component: T) => UnsavedChangesGuard | null | undefined,
  options?: UnsavedChangesCanDeactivateOptions<T>,
): CanDeactivateFn<T>;

/**
 * Creates an Angular Router `CanDeactivateFn` for components implementing
 * {@link HasUnsavedChangesGuard}.
 */
export function createUnsavedChangesCanDeactivateGuard<
  T extends HasUnsavedChangesGuard = HasUnsavedChangesGuard,
>(options?: UnsavedChangesCanDeactivateOptions<T>): CanDeactivateFn<T>;

export function createUnsavedChangesCanDeactivateGuard<T>(
  selectGuardOrOptions?:
    | ((component: T) => UnsavedChangesGuard | null | undefined)
    | UnsavedChangesCanDeactivateOptions<T>,
  maybeOptions?: UnsavedChangesCanDeactivateOptions<T>,
): CanDeactivateFn<T> {
  const selectGuard = typeof selectGuardOrOptions === 'function' ? selectGuardOrOptions : undefined;
  const options = typeof selectGuardOrOptions === 'function' ? maybeOptions : selectGuardOrOptions;

  return (component) => {
    if (!component) {
      return true;
    }

    const confirmOverride = options?.confirm ? () => options.confirm!(component) : undefined;

    if (selectGuard) {
      const guard = selectGuard(component);
      return guard ? guard.canDeactivate(confirmOverride) : true;
    }

    const candidate = component as unknown as HasUnsavedChangesGuard;
    if (candidate.unsavedChangesGuard) {
      return candidate.unsavedChangesGuard.canDeactivate(confirmOverride);
    }
    if (typeof candidate.canDeactivate === 'function') {
      return candidate.canDeactivate();
    }

    return true;
  };
}
