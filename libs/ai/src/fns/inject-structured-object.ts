import { assertInInjectionContext, computed, signal } from '@angular/core';
import type {
  AiCumulativeUsage,
  AiPromptInput,
  AiSchema,
  AiSession,
  AiStructuredObjectHandle,
  AiStructuredObjectOptions,
  AiStructuredObjectStatus,
  AiTurnUsage,
  DeepPartial,
  InferAiSchema,
} from '../models/ai.types';
import { invokeLifecycleCallback } from '../utils/ai-chat-helpers';
import { resolveJsonSchemaConstraint, validateAiSchema } from '@angular-helpers/ai/utils';
import { isAbortError } from '../utils/abort-utils';
import { createAiSessionController } from '../utils/ai-session-controller';
import { createAiTurnMetadata } from '../utils/ai-turn-metadata';

/**
 * Signal-first structured JSON output primitive backed by either the browser's
 * built-in Prompt API or a configured fallback provider.
 *
 * Accepts either a `const` JSON Schema or a Standard Schema v1 validator
 * (Zod, Valibot, ArkType), infers the output type automatically via `InferAiSchema`,
 * and validates the final payload at runtime before resolving.
 *
 * Streams progressive partial object updates when the active session supports
 * `promptStructuredStreaming`, and falls back seamlessly to `promptStructured` otherwise.
 *
 * Runs each submission in an isolated session by default (`sessionMode: 'stateless'`)
 * by cloning a pristine cached base session (or creating a fresh ephemeral session
 * when the provider omits `clone()`) and destroying it when the submission settles or aborts.
 * Set `sessionMode: 'stateful'` to opt in to retaining prior turns across submissions.
 *
 * Sessions are never auto-created in the constructor or an `effect()` so Chrome's
 * user-gesture requirement for `'downloadable'` models is always respected.
 */
export function injectStructuredObject<const Schema extends AiSchema>(
  options: AiStructuredObjectOptions<Schema>,
): AiStructuredObjectHandle<InferAiSchema<Schema>> {
  assertInInjectionContext(injectStructuredObject);

  type Output = InferAiSchema<Schema>;

  const sessionMode = options.sessionMode ?? 'stateless';

  const object = signal<DeepPartial<Output> | undefined>(options.initialValue);
  const status = signal<AiStructuredObjectStatus>('ready');
  const isLoading = computed(() => status() === 'submitted' || status() === 'streaming');
  const error = signal<unknown>(null);
  const lastTurnUsage = signal<AiTurnUsage | null>(null);
  const cumulativeUsage = signal<AiCumulativeUsage | null>(null);
  const turnMetadata = createAiTurnMetadata();

  let activeAbortController: AbortController | null = null;
  let submitEpoch = 0;
  const activeEphemeralCleanups = new Set<() => void>();

  function trackEphemeralSession(session: AiSession): () => void {
    let sessionDestroyed = false;
    const cleanup = (): void => {
      if (sessionDestroyed) {
        return;
      }
      sessionDestroyed = true;
      activeEphemeralCleanups.delete(cleanup);
      session.destroy();
    };
    activeEphemeralCleanups.add(cleanup);
    return cleanup;
  }

  function destroyAllEphemeralSessions(): void {
    for (const cleanup of Array.from(activeEphemeralCleanups)) {
      cleanup();
    }
  }

  function resetUsageMetrics(): void {
    lastTurnUsage.set(null);
    cumulativeUsage.set(null);
  }

  function syncUsageMetrics(session: AiSession): void {
    if (sessionMode === 'stateful') {
      lastTurnUsage.set(session.lastTurnUsage ? { ...session.lastTurnUsage } : null);
      cumulativeUsage.set(session.cumulativeUsage ? { ...session.cumulativeUsage } : null);
      return;
    }

    if (session.lastTurnUsage) {
      lastTurnUsage.set({ ...session.lastTurnUsage });
    }

    const turnUsage: AiCumulativeUsage | undefined =
      session.cumulativeUsage ??
      (session.lastTurnUsage
        ? {
            inputTokens: session.lastTurnUsage.inputTokens ?? 0,
            outputTokens: session.lastTurnUsage.outputTokens ?? 0,
            totalTokens:
              session.lastTurnUsage.totalTokens ??
              (session.lastTurnUsage.inputTokens ?? 0) + (session.lastTurnUsage.outputTokens ?? 0),
            turnCount: 1,
          }
        : undefined);

    if (turnUsage) {
      cumulativeUsage.update((prev) =>
        prev
          ? {
              inputTokens: prev.inputTokens + turnUsage.inputTokens,
              outputTokens: prev.outputTokens + turnUsage.outputTokens,
              totalTokens: prev.totalTokens + turnUsage.totalTokens,
              turnCount: prev.turnCount + turnUsage.turnCount,
            }
          : { ...turnUsage },
      );
    }
  }

  function stop(): void {
    submitEpoch += 1;
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    if (controller.hasPendingSession()) {
      controller.abortPendingSession();
    }
    const currentStatus = status();
    if (currentStatus === 'submitted' || currentStatus === 'streaming') {
      status.set('ready');
    }
  }

  const controller = createAiSessionController('injectStructuredObject', options, () => {
    stop();
    destroyAllEphemeralSessions();
  });

  function destroy(): void {
    resetUsageMetrics();
    turnMetadata.reset();
    controller.destroy();
  }

  function clearError(): void {
    error.set(null);
    if (status() === 'error') {
      status.set('ready');
    }
  }

  function clear(): void {
    stop();
    destroyAllEphemeralSessions();
    object.set(undefined);
    error.set(null);
    status.set('ready');
    resetUsageMetrics();
    turnMetadata.reset();
    controller.resetSession();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      await controller.ensureSession();
    } catch (err) {
      if (!isAbortError(err)) {
        error.set(err);
        status.set('error');
        await invokeLifecycleCallback(options.onError, err);
      }
      throw err;
    }
  }

  async function submit(input: AiPromptInput): Promise<Output | undefined> {
    error.set(null);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;
    const myEpoch = ++submitEpoch;
    const isStale = (): boolean =>
      abortController.signal.aborted || myEpoch !== submitEpoch || controller.isDestroyed();

    status.set('submitted');
    turnMetadata.reset();

    let session: AiSession | null = null;
    let cleanupEphemeralSession: (() => void) | null = null;
    let removeAbortListener: (() => void) | null = null;
    let usageSynced = false;

    const recordTurnUsage = (): void => {
      if (usageSynced || !session) {
        return;
      }
      if (sessionMode === 'stateless') {
        if (!isStale()) {
          usageSynced = true;
          syncUsageMetrics(session);
          turnMetadata.syncFromSession(session);
        }
      } else if (controller.getActiveSession() === session) {
        usageSynced = true;
        syncUsageMetrics(session);
        if (!isStale()) {
          turnMetadata.syncFromSession(session);
        }
      }
    };

    try {
      if (sessionMode === 'stateless') {
        session = await controller.acquireIsolatedSession(abortController.signal);
        const cleanup = trackEphemeralSession(session);
        cleanupEphemeralSession = cleanup;
        if (isStale()) {
          cleanup();
          return undefined;
        }
        const onAbort = (): void => {
          cleanup();
        };
        abortController.signal.addEventListener('abort', onAbort, { once: true });
        removeAbortListener = () => {
          abortController.signal.removeEventListener('abort', onAbort);
        };
      } else {
        session = await controller.ensureSession();
        if (isStale()) {
          return undefined;
        }
      }

      const responseConstraint = resolveJsonSchemaConstraint(options.schema);
      const promptOptions = turnMetadata.createPromptOptions(
        abortController.signal,
        () => !isStale(),
      );

      if (typeof session.promptStructuredStreaming === 'function') {
        let lastValue: DeepPartial<Output> | undefined;
        for await (const partial of session.promptStructuredStreaming<Output>(
          input,
          responseConstraint,
          promptOptions,
        )) {
          if (isStale()) {
            return undefined;
          }
          status.set('streaming');
          lastValue = partial;
          object.set(partial);
        }

        if (isStale()) {
          return undefined;
        }

        const validated = await validateAiSchema<Output>(options.schema, lastValue);
        if (isStale()) {
          return undefined;
        }

        object.set(validated as DeepPartial<Output>);
        status.set('ready');
        recordTurnUsage();
        await invokeLifecycleCallback(options.onFinish, {
          object: validated,
          error: undefined,
        });
        return validated;
      }

      const rawResult = await session.promptStructured<Output>(
        input,
        responseConstraint,
        promptOptions,
      );

      if (isStale()) {
        return undefined;
      }

      const validated = await validateAiSchema<Output>(options.schema, rawResult);
      if (isStale()) {
        return undefined;
      }

      object.set(validated as DeepPartial<Output>);
      status.set('ready');
      recordTurnUsage();
      await invokeLifecycleCallback(options.onFinish, {
        object: validated,
        error: undefined,
      });
      return validated;
    } catch (err) {
      if (isStale() || isAbortError(err)) {
        if (activeAbortController === abortController && myEpoch === submitEpoch) {
          status.set('ready');
        }
        return undefined;
      }
      error.set(err);
      status.set('error');
      await invokeLifecycleCallback(options.onError, err);
      throw err;
    } finally {
      recordTurnUsage();
      removeAbortListener?.();
      cleanupEphemeralSession?.();
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
    }
  }

  return {
    object: object.asReadonly(),
    isLoading,
    status: status.asReadonly(),
    reasoning: turnMetadata.reasoning,
    citations: turnMetadata.citations,
    error: error.asReadonly(),
    availability: controller.availability,
    availabilitySettled: controller.availabilitySettled,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    lastTurnUsage: lastTurnUsage.asReadonly(),
    cumulativeUsage: cumulativeUsage.asReadonly(),
    whenAvailabilitySettled: controller.whenAvailabilitySettled,
    prepare,
    submit,
    clearError,
    stop,
    clear,
    destroy,
  };
}
