import { TestBed } from '@angular/core/testing';

export interface WaitForOptions {
  /** Target DOM container observed by `MutationObserver` on real timers. Defaults to `document.body`. */
  container?: Element;
  /** Maximum time in milliseconds to wait before timing out. Defaults to 1000. */
  timeout?: number;
  /** Polling interval in milliseconds between attempts. Defaults to 50. */
  interval?: number;
  /** Custom error factory invoked when `waitFor` times out. Receives the last thrown error (if any). */
  onTimeout?: (error: unknown) => Error;
  /** Options forwarded to `MutationObserver.observe()` on real timers. */
  mutationObserverOptions?: MutationObserverInit;
}

const DEFAULT_TIMEOUT = 1000;
const DEFAULT_INTERVAL = 50;
const DEFAULT_MUTATION_OBSERVER_OPTIONS: MutationObserverInit = {
  subtree: true,
  childList: true,
  attributes: true,
  characterData: true,
};

interface FakeClockLike {
  tick?: (ms: number) => void;
  tickAsync?: (ms: number) => Promise<void>;
}

interface FakeSetTimeoutLike {
  clock?: FakeClockLike;
  _isMockFunction?: boolean;
}

interface TimerControllerLike {
  isFakeTimers?: () => boolean;
  advanceTimersByTime?: (ms: number) => unknown;
  advanceTimersByTimeAsync?: (ms: number) => Promise<unknown>;
}

type AdvanceTimersFn = (ms: number) => void | Promise<void>;

function getFakeTimersAdvanceFn(): AdvanceTimersFn | null {
  const g = globalThis as unknown as {
    vi?: TimerControllerLike;
    jest?: TimerControllerLike;
  };
  const fakeSetTimeout = globalThis.setTimeout as unknown as FakeSetTimeoutLike | undefined;

  if (g.vi && typeof g.vi.isFakeTimers === 'function' && g.vi.isFakeTimers()) {
    if (typeof g.vi.advanceTimersByTimeAsync === 'function') {
      const advanceAsync = g.vi.advanceTimersByTimeAsync.bind(g.vi);
      return async (ms: number) => {
        await advanceAsync(ms);
      };
    }
    if (typeof g.vi.advanceTimersByTime === 'function') {
      const advance = g.vi.advanceTimersByTime.bind(g.vi);
      return (ms: number) => {
        advance(ms);
      };
    }
  }

  if (g.jest) {
    const isJestFakeTimers =
      fakeSetTimeout?._isMockFunction === true ||
      (fakeSetTimeout !== undefined &&
        Object.prototype.hasOwnProperty.call(fakeSetTimeout, 'clock'));
    if (isJestFakeTimers) {
      if (typeof g.jest.advanceTimersByTimeAsync === 'function') {
        const advanceAsync = g.jest.advanceTimersByTimeAsync.bind(g.jest);
        return async (ms: number) => {
          await advanceAsync(ms);
        };
      }
      if (typeof g.jest.advanceTimersByTime === 'function') {
        const advance = g.jest.advanceTimersByTime.bind(g.jest);
        return (ms: number) => {
          advance(ms);
        };
      }
    }
  }

  if (fakeSetTimeout && typeof fakeSetTimeout.clock === 'object' && fakeSetTimeout.clock !== null) {
    const { clock } = fakeSetTimeout;
    if (typeof clock.tickAsync === 'function') {
      const tickAsync = clock.tickAsync.bind(clock);
      return async (ms: number) => {
        await tickAsync(ms);
      };
    }
    if (typeof clock.tick === 'function') {
      const tick = clock.tick.bind(clock);
      return (ms: number) => {
        tick(ms);
      };
    }
  }

  return null;
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function createTimeoutError(
  lastError: unknown,
  timeout: number,
  onTimeout?: (error: unknown) => Error,
): unknown {
  const baseError =
    lastError !== undefined ? lastError : new Error(`waitFor timed out after ${timeout}ms`);
  return onTimeout ? onTimeout(baseError) : baseError;
}

function isRemoved(value: unknown): boolean {
  if (value === null || value === undefined || value === false) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((item) => isRemoved(item));
  }
  if (typeof Node !== 'undefined' && value instanceof Node) {
    return !value.isConnected;
  }
  return false;
}

async function waitForWithFakeTimers<T>(
  callback: () => T | Promise<T>,
  timeout: number,
  interval: number,
  advanceTimers: AdvanceTimersFn,
  onTimeout?: (error: unknown) => Error,
): Promise<T> {
  const safeInterval = interval > 0 ? interval : DEFAULT_INTERVAL;
  let elapsed = 0;
  let lastError: unknown;

  while (true) {
    try {
      TestBed.tick();
      return await callback();
    } catch (error) {
      lastError = error;
    }

    const remaining = timeout - elapsed;
    if (remaining <= 0) {
      throw createTimeoutError(lastError, timeout, onTimeout);
    }

    const step = Math.min(safeInterval, remaining);
    await advanceTimers(step);
    elapsed += step;
    await flushMicrotasks();
  }
}

async function waitForWithRealTimers<T>(
  callback: () => T | Promise<T>,
  timeout: number,
  interval: number,
  options: WaitForOptions,
): Promise<T> {
  if (timeout <= 0) {
    try {
      TestBed.tick();
      return await callback();
    } catch (error) {
      throw createTimeoutError(error, timeout, options.onTimeout);
    }
  }

  let lastError: unknown;
  let observer: MutationObserver | undefined;
  let intervalId: ReturnType<typeof setInterval> | undefined;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  let pendingCallback = false;
  let rerunRequested = false;

  const cleanup = (): void => {
    finished = true;
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
      timeoutId = undefined;
    }
    if (intervalId !== undefined) {
      clearInterval(intervalId);
      intervalId = undefined;
    }
    if (observer) {
      observer.disconnect();
      observer = undefined;
    }
  };

  try {
    return await new Promise<T>((resolve, reject) => {
      const checkCallback = async (): Promise<void> => {
        if (finished) {
          return;
        }
        if (pendingCallback) {
          rerunRequested = true;
          return;
        }

        pendingCallback = true;
        try {
          TestBed.tick();
          const result = await callback();
          if (!finished) {
            finished = true;
            resolve(result);
          }
          return;
        } catch (error) {
          lastError = error;
        } finally {
          pendingCallback = false;
        }

        if (!finished && rerunRequested) {
          rerunRequested = false;
          void checkCallback();
        }
      };

      timeoutId = setTimeout(() => {
        if (!finished) {
          finished = true;
          reject(createTimeoutError(lastError, timeout, options.onTimeout));
        }
      }, timeout);

      intervalId = setInterval(
        () => {
          void checkCallback();
        },
        Math.max(1, interval),
      );

      const container =
        options.container ?? (typeof document !== 'undefined' ? document.body : undefined);
      if (typeof MutationObserver !== 'undefined' && container) {
        observer = new MutationObserver(() => {
          void checkCallback();
        });
        observer.observe(
          container,
          options.mutationObserverOptions ?? DEFAULT_MUTATION_OBSERVER_OPTIONS,
        );
      }

      void checkCallback();
    });
  } finally {
    cleanup();
  }
}

/**
 * Repeatedly executes a callback until it succeeds without throwing or the timeout expires.
 * Triggers `TestBed.tick()` on each attempt so zoneless signal updates and Angular change
 * detection settle between attempts.
 *
 * Automatically detects active fake timers (Vitest, modern Jest, legacy Jest, and Sinon)
 * and advances them in bounded `interval` increments. On real timers, observes DOM mutations
 * with `MutationObserver` alongside polling so DOM updates resolve immediately.
 *
 * @param callback Assertion or query callback to retry.
 * @param options Optional timeout, polling interval, container, timeout error hook, and observer config.
 * @returns The resolved return value of `callback`.
 */
export async function waitFor<T>(
  callback: () => T | Promise<T>,
  options: WaitForOptions = {},
): Promise<T> {
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;
  const interval = options.interval ?? DEFAULT_INTERVAL;
  const advanceTimers = getFakeTimersAdvanceFn();

  if (advanceTimers) {
    return waitForWithFakeTimers(callback, timeout, interval, advanceTimers, options.onTimeout);
  }

  return waitForWithRealTimers(callback, timeout, interval, options);
}

/**
 * Waits for an element (or array of elements) to be removed from the DOM.
 * Accepts either a query callback (such as `() => result.queryByText('Loading')`) or
 * a direct `HTMLElement` / `HTMLElement[]` reference.
 *
 * Throws immediately if the element(s) are not present when called.
 *
 * @param callback Query callback or element reference(s) expected to be removed.
 * @param options Optional timeout and polling interval in milliseconds.
 */
export async function waitForElementToBeRemoved<T>(
  callback: (() => T) | T,
  options: WaitForOptions = {},
): Promise<void> {
  const alreadyRemovedMessage =
    'The element(s) given to waitForElementToBeRemoved are already removed. ' +
    'waitForElementToBeRemoved requires that the element(s) exist(s) before waiting for removal.';

  const isCallback = typeof callback === 'function';

  if (isCallback) {
    let initial: T;
    try {
      initial = (callback as () => T)();
    } catch {
      throw new Error(alreadyRemovedMessage);
    }
    if (isRemoved(initial)) {
      throw new Error(alreadyRemovedMessage);
    }
  } else if (isRemoved(callback)) {
    throw new Error(alreadyRemovedMessage);
  }

  const stillPresentError = new Error('Timed out waiting for element to be removed.');

  await waitFor(() => {
    if (isCallback) {
      let current: T;
      try {
        current = (callback as () => T)();
      } catch {
        // A throwing query (e.g., getByText) indicates the element is no longer in the DOM.
        return;
      }
      if (!isRemoved(current)) {
        throw stillPresentError;
      }
    } else if (!isRemoved(callback)) {
      throw stillPresentError;
    }
  }, options);
}
