import { computed, signal, type Signal } from '@angular/core';

export type AsyncActionStatus = 'idle' | 'pending' | 'success' | 'error' | 'cancelled';

export interface AsyncActionOptions {
  /** Custom error message formatter for caught rejections. */
  formatError?: (error: unknown) => string;
}

export interface AsyncAction<T = void> {
  readonly status: Signal<AsyncActionStatus>;
  readonly isIdle: Signal<boolean>;
  readonly isPending: Signal<boolean>;
  readonly isSuccess: Signal<boolean>;
  readonly isError: Signal<boolean>;
  readonly isCancelled: Signal<boolean>;
  readonly error: Signal<string | null>;
  readonly value: Signal<T | null>;
  readonly signal: Signal<AbortSignal | null>;
  run(task: (signal: AbortSignal) => Promise<T>): Promise<T | undefined>;
  cancel(): void;
  reset(): void;
}

/**
 * Extracts a human-readable message from an unknown thrown value.
 */
export function extractErrorMessage(
  error: unknown,
  fallback = 'An unexpected error occurred.',
): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return error;
  }
  if (
    error !== null &&
    typeof error === 'object' &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string' &&
    (error as { message: string }).message.trim().length > 0
  ) {
    return (error as { message: string }).message;
  }
  return fallback;
}

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return true;
  }
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Creates a signal-backed async action controller that tracks
 * `idle`, `pending`, `success`, `error`, and `cancelled` states
 * with `AbortController` support.
 */
export function createAsyncAction<T = void>(options?: AsyncActionOptions): AsyncAction<T> {
  const formatError = options?.formatError ?? ((err: unknown) => extractErrorMessage(err));

  const statusSig = signal<AsyncActionStatus>('idle');
  const errorSig = signal<string | null>(null);
  const valueSig = signal<T | null>(null);
  const abortSignalSig = signal<AbortSignal | null>(null);

  let activeController: AbortController | null = null;
  let activeRunId = 0;

  const isIdle = computed(() => statusSig() === 'idle');
  const isPending = computed(() => statusSig() === 'pending');
  const isSuccess = computed(() => statusSig() === 'success');
  const isError = computed(() => statusSig() === 'error');
  const isCancelled = computed(() => statusSig() === 'cancelled');

  const cleanupController = (runId: number) => {
    if (runId === activeRunId) {
      activeController = null;
      abortSignalSig.set(null);
    }
  };

  async function run(task: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
    if (activeController) {
      activeController.abort();
    }

    const runId = ++activeRunId;
    const controller = new AbortController();
    activeController = controller;

    statusSig.set('pending');
    errorSig.set(null);
    abortSignalSig.set(controller.signal);

    try {
      const result = await task(controller.signal);
      if (runId !== activeRunId || controller.signal.aborted) {
        return undefined;
      }
      valueSig.set(result);
      statusSig.set('success');
      return result;
    } catch (err: unknown) {
      if (runId !== activeRunId) {
        return undefined;
      }
      if (controller.signal.aborted || isAbortError(err)) {
        statusSig.set('cancelled');
        errorSig.set(null);
        return undefined;
      }
      errorSig.set(formatError(err));
      statusSig.set('error');
      return undefined;
    } finally {
      cleanupController(runId);
    }
  }

  function cancel(): void {
    if (statusSig() !== 'pending') {
      return;
    }
    const controller = activeController;
    activeController = null;
    abortSignalSig.set(null);
    statusSig.set('cancelled');
    errorSig.set(null);
    controller?.abort();
  }

  function reset(): void {
    activeRunId += 1;
    const controller = activeController;
    activeController = null;
    abortSignalSig.set(null);
    statusSig.set('idle');
    errorSig.set(null);
    valueSig.set(null);
    controller?.abort();
  }

  return {
    status: statusSig.asReadonly(),
    isIdle,
    isPending,
    isSuccess,
    isError,
    isCancelled,
    error: errorSig.asReadonly(),
    value: valueSig.asReadonly(),
    signal: abortSignalSig.asReadonly(),
    run,
    cancel,
    reset,
  };
}
