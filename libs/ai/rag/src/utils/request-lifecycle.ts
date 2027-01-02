import { type DestroyRef, type Signal, signal } from '@angular/core';
import { type AiEmbeddingProvider, isAbortError } from '@angular-helpers/ai';
import { linkAbortSignal } from './abort-utils';

interface RagRequestRunner {
  readonly isLoading: Signal<boolean>;
  readonly error: Signal<unknown>;
  abort(): void;
  clearError(): void;
  run<T>(
    externalSignal: AbortSignal | undefined,
    task: (signal: AbortSignal) => Promise<T>,
    onSuccess: (value: T) => void,
  ): Promise<T>;
}

/**
 * Validates that an `AiEmbeddingProvider` is available, throwing a consistent
 * diagnostic error naming the calling primitive when missing.
 */
export function requireEmbeddingProvider(
  provider: AiEmbeddingProvider | null,
  primitiveName: string,
): AiEmbeddingProvider {
  if (!provider) {
    throw new Error(
      `${primitiveName}: no AiEmbeddingProvider configured. Register one with provideAi(withEmbeddingProvider(...)) or pass { provider }.`,
    );
  }
  return provider;
}

/**
 * Creates an internal async request lifecycle runner that manages loading/error
 * signals, stale-request cancellation via `AbortController`, caller `AbortSignal`
 * forwarding, and `DestroyRef` teardown.
 */
export function createRagRequestRunner(
  destroyRef: DestroyRef,
  onDestroy?: () => void,
): RagRequestRunner {
  const isLoading = signal(false);
  const error = signal<unknown>(null);

  let activeAbortController: AbortController | null = null;
  let activeRequestId = 0;
  let destroyed = false;

  function abort(): void {
    activeRequestId += 1;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    isLoading.set(false);
  }

  function clearError(): void {
    error.set(null);
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    onDestroy?.();
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
  });

  async function run<T>(
    externalSignal: AbortSignal | undefined,
    task: (signal: AbortSignal) => Promise<T>,
    onSuccess: (value: T) => void,
  ): Promise<T> {
    if (activeAbortController) {
      activeAbortController.abort();
    }
    const requestId = ++activeRequestId;
    const controller = new AbortController();
    activeAbortController = controller;
    const unlinkSignal = linkAbortSignal(controller, externalSignal);

    isLoading.set(true);
    error.set(null);

    try {
      const value = await task(controller.signal);
      if (!destroyed && activeRequestId === requestId) {
        onSuccess(value);
        isLoading.set(false);
      }
      return value;
    } catch (err: unknown) {
      if (!destroyed && activeRequestId === requestId) {
        if (!isAbortError(err)) {
          error.set(err);
        }
        isLoading.set(false);
      }
      throw err;
    } finally {
      unlinkSignal();
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  }

  return {
    isLoading: isLoading.asReadonly(),
    error: error.asReadonly(),
    abort,
    clearError,
    run,
  };
}
