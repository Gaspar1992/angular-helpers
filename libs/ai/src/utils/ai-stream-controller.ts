import { type Signal, signal } from '@angular/core';
import type {
  AiAvailability,
  AiProviderKind,
  AiSession,
  LanguageModelOptions,
} from '../models/ai.types';
import { createAiSessionController } from './ai-session-controller';

export type AiStreamStatus = 'ready' | 'submitted' | 'streaming' | 'error';

export interface AiStreamController {
  readonly status: Signal<AiStreamStatus>;
  readonly error: Signal<unknown>;
  readonly availability: Signal<AiAvailability>;
  readonly providerKind: Signal<AiProviderKind>;
  readonly downloadProgress: Signal<number | null>;
  prepare(): Promise<void>;
  run<T>(
    executor: (session: AiSession, signal: AbortSignal, markStreaming: () => void) => Promise<T>,
    onAbort: () => T,
  ): Promise<T>;
  stop(): void;
  reset(): void;
  resetSession(): void;
  fail(err: unknown): never;
  destroy(): void;
  isDestroyed(): boolean;
}

/**
 * Shared internal streaming lifecycle helper for `injectChat` and `injectStructuredObject`.
 *
 * Manages active request cancellation, `ready` -> `submitted` -> `streaming` -> `ready`/`error`
 * status transitions, `prepare()`, and session lifecycle delegation via `createAiSessionController`.
 */
export function createAiStreamController(
  callerName: string,
  options: LanguageModelOptions,
): AiStreamController {
  const status = signal<AiStreamStatus>('ready');
  const error = signal<unknown>(null);

  let activeAbortController: AbortController | null = null;

  function stop(): void {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    const currentStatus = status();
    if (currentStatus === 'submitted' || currentStatus === 'streaming') {
      status.set('ready');
    }
  }

  const sessionController = createAiSessionController({
    callerName,
    options,
    onDestroy: stop,
  });

  function reset(): void {
    stop();
    error.set(null);
    status.set('ready');
  }

  function fail(err: unknown): never {
    error.set(err);
    status.set('error');
    throw err;
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      await sessionController.ensureSession();
    } catch (err) {
      fail(err);
    }
  }

  async function run<T>(
    executor: (session: AiSession, signal: AbortSignal, markStreaming: () => void) => Promise<T>,
    onAbort: () => T,
  ): Promise<T> {
    error.set(null);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;
    status.set('submitted');

    try {
      const session = await sessionController.ensureSession();
      if (abortController.signal.aborted) {
        return onAbort();
      }

      const result = await executor(session, abortController.signal, () => {
        if (activeAbortController === abortController && !abortController.signal.aborted) {
          status.set('streaming');
        }
      });

      if (abortController.signal.aborted) {
        return onAbort();
      }

      if (activeAbortController === abortController) {
        status.set('ready');
      }
      return result;
    } catch (err) {
      if (abortController.signal.aborted) {
        if (activeAbortController === abortController) {
          status.set('ready');
        }
        return onAbort();
      }
      return fail(err);
    } finally {
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
    }
  }

  return {
    status: status.asReadonly(),
    error: error.asReadonly(),
    availability: sessionController.availability,
    providerKind: sessionController.providerKind,
    downloadProgress: sessionController.downloadProgress,
    prepare,
    run,
    stop,
    reset,
    resetSession: sessionController.resetSession,
    fail,
    destroy: sessionController.destroy,
    isDestroyed: sessionController.isDestroyed,
  };
}
