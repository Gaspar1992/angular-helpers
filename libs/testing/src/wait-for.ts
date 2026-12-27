import { TestBed } from '@angular/core/testing';

export interface WaitForOptions {
  /** Maximum time in milliseconds to wait before timing out. Defaults to 1000. */
  timeout?: number;
  /** Polling interval in milliseconds between attempts. Defaults to 50. */
  interval?: number;
}

const DEFAULT_TIMEOUT = 1000;
const DEFAULT_INTERVAL = 50;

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

/**
 * Repeatedly executes a callback until it succeeds without throwing or the timeout expires.
 * Triggers `TestBed.tick()` on each attempt so zoneless signal updates and Angular change
 * detection settle between polls.
 *
 * @param callback Assertion or query callback to retry.
 * @param options Optional timeout and polling interval in milliseconds.
 * @returns The resolved return value of `callback`.
 */
export async function waitFor<T>(
  callback: () => T | Promise<T>,
  options: WaitForOptions = {},
): Promise<T> {
  const timeout = options.timeout ?? DEFAULT_TIMEOUT;
  const interval = options.interval ?? DEFAULT_INTERVAL;
  const deadline = Date.now() + timeout;
  let lastError: unknown;

  while (true) {
    try {
      TestBed.tick();
      return await callback();
    } catch (error) {
      lastError = error;
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      if (lastError !== undefined) {
        throw lastError;
      }
      throw new Error(`waitFor timed out after ${timeout}ms`);
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, Math.min(interval, remaining));
    });
  }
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
