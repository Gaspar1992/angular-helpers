import {
  ApplicationRef,
  DestroyRef,
  DOCUMENT,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import { injectReducedMotion } from './inject-reduced-motion';

/**
 * Callback invoked to apply DOM or Angular signal state changes inside a view transition.
 */
export type ViewTransitionUpdateCallback = () => void | Promise<void>;

/**
 * Per-transition options passed to `ViewTransitionRef.start()`.
 */
export interface ViewTransitionStartOptions {
  /**
   * Optional CSS View Transitions Level 2 active transition types
   * (matched via `:active-view-transition-type(...)`).
   * Falls back safely to the callback-only `document.startViewTransition(callback)`
   * overload on browsers that do not support the options-object overload.
   */
  types?: readonly string[];
}

/**
 * Handle representing a single view transition (or its immediate fallback execution).
 */
export interface ViewTransitionHandle {
  /** Resolves once the transition animation completes (or immediately after fallback update). */
  readonly finished: Promise<void>;
  /** Resolves once the transition pseudo-element tree is ready (or immediately on fallback). */
  readonly ready: Promise<void>;
  /** Resolves once the update callback and Angular render flush have completed. */
  readonly updateCallbackDone: Promise<void>;
  /** Skips the visual transition animation without skipping the DOM state update. */
  readonly skipTransition: () => void;
}

/**
 * Configuration options for `injectViewTransition`.
 */
export interface ViewTransitionOptions extends InjectorOptions {
  /**
   * When `true` (default), bypasses `document.startViewTransition` and runs the update
   * callback directly whenever `prefers-reduced-motion: reduce` is active (WCAG 2.2 SC 2.3.3).
   */
  respectReducedMotion?: boolean;
}

/**
 * Reactive View Transitions API state and controls returned by `injectViewTransition`.
 */
export interface ViewTransitionRef {
  /** Whether `document.startViewTransition` is available in the current browser runtime. */
  readonly isSupported: Signal<boolean>;
  /** Whether a view transition started by this instance is currently in progress. */
  readonly isTransitioning: Signal<boolean>;
  /**
   * Executes `updateCallback` inside a browser view transition when supported and permitted,
   * coordinating the Angular render flush before the browser captures the new state.
   * Falls back to running `updateCallback` immediately on SSR, unsupported browsers,
   * or when reduced motion is active and `respectReducedMotion` is `true`.
   */
  readonly start: (
    updateCallback: ViewTransitionUpdateCallback,
    options?: ViewTransitionStartOptions,
  ) => ViewTransitionHandle;
  /** Skips the currently active transition, if any, and resets `isTransitioning`. */
  readonly skipTransition: () => void;
}

interface NativeViewTransition {
  readonly finished: Promise<void>;
  readonly ready: Promise<void>;
  readonly updateCallbackDone: Promise<void>;
  skipTransition(): void;
}

type StartViewTransitionFn = (
  callbackOrOptions:
    | ViewTransitionUpdateCallback
    | { update: ViewTransitionUpdateCallback; types: string[] },
) => NativeViewTransition;

interface DocumentWithViewTransition {
  startViewTransition?: StartViewTransitionFn;
}

function createFallbackHandle(updateCallback: ViewTransitionUpdateCallback): ViewTransitionHandle {
  let updateCallbackDone: Promise<void>;
  try {
    updateCallbackDone = Promise.resolve(updateCallback());
  } catch (error) {
    updateCallbackDone = Promise.reject(error);
  }
  return {
    updateCallbackDone,
    ready: updateCallbackDone,
    finished: updateCallbackDone,
    skipTransition: () => {},
  };
}

function safeSkip(transition: NativeViewTransition): void {
  try {
    transition.skipTransition();
  } catch {
    // Ignore errors from already-settled or aborted transitions.
  }
}

/**
 * Coordinates in-page Angular signal and DOM state updates with the browser View Transitions API.
 *
 * - Automatically flushes Angular change detection via `ApplicationRef.tick()` inside the
 *   transition update callback so the browser captures the updated view before animating.
 * - Respects `prefers-reduced-motion: reduce` by default via `injectReducedMotion`
 *   (WCAG 2.2 SC 2.3.3), falling back to direct callback execution without motion.
 * - Supports CSS View Transitions Level 2 `types` with safe fallback to the Level 1
 *   callback-only overload.
 * - Cancels any active transition and resets `isTransitioning` when the owning `DestroyRef` runs.
 * - SSR-safe: executes update callbacks immediately without touching browser globals.
 */
export function injectViewTransition(options?: ViewTransitionOptions): ViewTransitionRef {
  return assertInjector(injectViewTransition, options?.injector, () => {
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);
    const respectReducedMotion = options?.respectReducedMotion ?? true;

    if (!isBrowser) {
      const isSupported = signal<boolean>(false);
      const isTransitioning = signal<boolean>(false);
      return {
        isSupported: isSupported.asReadonly(),
        isTransitioning: isTransitioning.asReadonly(),
        start: (updateCallback) => createFallbackHandle(updateCallback),
        skipTransition: () => {},
      };
    }

    const doc = inject(DOCUMENT) as unknown as DocumentWithViewTransition;
    const appRef = inject(ApplicationRef, { optional: true });
    const destroyRef = inject(DestroyRef);
    const reducedMotion = injectReducedMotion();

    const supported = Boolean(doc && typeof doc.startViewTransition === 'function');
    const isSupported = signal<boolean>(supported);
    const isTransitioning = signal<boolean>(false);

    let activeTransition: NativeViewTransition | null = null;
    let activeId = 0;
    let destroyed = false;

    const skipTransition = (): void => {
      if (!activeTransition) {
        isTransitioning.set(false);
        return;
      }
      const current = activeTransition;
      activeTransition = null;
      isTransitioning.set(false);
      safeSkip(current);
    };

    destroyRef.onDestroy(() => {
      destroyed = true;
      skipTransition();
    });

    const start = (
      updateCallback: ViewTransitionUpdateCallback,
      startOptions?: ViewTransitionStartOptions,
    ): ViewTransitionHandle => {
      const startViewTransitionFn = doc?.startViewTransition;
      const shouldBypassForMotion = respectReducedMotion && untracked(reducedMotion);

      if (destroyed || typeof startViewTransitionFn !== 'function' || shouldBypassForMotion) {
        return createFallbackHandle(updateCallback);
      }

      let updateInvoked = false;
      const runUpdate = async (): Promise<void> => {
        updateInvoked = true;
        await updateCallback();
        if (!destroyed) {
          appRef?.tick();
        }
      };

      const types = startOptions?.types;
      let transition: NativeViewTransition;

      if (types && types.length > 0) {
        try {
          transition = startViewTransitionFn.call(doc, {
            update: runUpdate,
            types: [...types],
          });
        } catch (error) {
          if (!updateInvoked) {
            transition = startViewTransitionFn.call(doc, runUpdate);
          } else {
            throw error;
          }
        }
      } else {
        transition = startViewTransitionFn.call(doc, runUpdate);
      }

      const transitionId = ++activeId;
      activeTransition = transition;
      isTransitioning.set(true);

      const onSettled = (): void => {
        if (activeId === transitionId) {
          activeTransition = null;
          isTransitioning.set(false);
        }
      };

      transition.finished.then(onSettled, onSettled);

      return {
        finished: transition.finished,
        ready: transition.ready,
        updateCallbackDone: transition.updateCallbackDone,
        skipTransition: () => {
          if (activeId === transitionId) {
            skipTransition();
          } else {
            safeSkip(transition);
          }
        },
      };
    };

    return {
      isSupported: isSupported.asReadonly(),
      isTransitioning: isTransitioning.asReadonly(),
      start,
      skipTransition,
    };
  });
}
