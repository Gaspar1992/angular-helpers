import { assertInInjectionContext, computed, signal } from '@angular/core';
import type {
  AiPromptInput,
  AiSchema,
  AiSession,
  AiStructuredObjectHandle,
  AiStructuredObjectOptions,
  AiStructuredObjectStatus,
  DeepPartial,
  InferAiSchema,
} from '../models/ai.types';
import { createContextMetrics, invokeLifecycleCallback } from '../utils/ai-chat-helpers';
import { resolveJsonSchemaConstraint, validateAiSchema } from '../utils/ai-schema';
import { createAiSessionController, isAbortError } from '../utils/ai-session-controller';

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
 * Sessions are never auto-created in the constructor or an `effect()` so Chrome's
 * user-gesture requirement for `'downloadable'` models is always respected.
 */
export function injectStructuredObject<const Schema extends AiSchema>(
  options: AiStructuredObjectOptions<Schema>,
): AiStructuredObjectHandle<InferAiSchema<Schema>> {
  assertInInjectionContext(injectStructuredObject);

  type Output = InferAiSchema<Schema>;

  const object = signal<DeepPartial<Output> | undefined>(options.initialValue);
  const status = signal<AiStructuredObjectStatus>('ready');
  const isLoading = computed(() => status() === 'submitted' || status() === 'streaming');
  const error = signal<unknown>(null);
  const { lastTurnUsage, cumulativeUsage, syncContextMetrics } = createContextMetrics();

  let activeAbortController: AbortController | null = null;
  let submitEpoch = 0;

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

  const controller = createAiSessionController('injectStructuredObject', options, stop);

  function destroy(): void {
    syncContextMetrics(null);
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
    object.set(undefined);
    error.set(null);
    status.set('ready');
    syncContextMetrics(null);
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

    let session: AiSession | null = null;

    try {
      session = await controller.ensureSession();
      if (isStale()) {
        return undefined;
      }

      const responseConstraint = resolveJsonSchemaConstraint(options.schema);

      if (typeof session.promptStructuredStreaming === 'function') {
        let lastValue: DeepPartial<Output> | undefined;
        for await (const partial of session.promptStructuredStreaming<Output>(
          input,
          responseConstraint,
          { signal: abortController.signal },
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
        await invokeLifecycleCallback(options.onFinish, {
          object: validated,
          error: undefined,
        });
        return validated;
      }

      const rawResult = await session.promptStructured<Output>(input, responseConstraint, {
        signal: abortController.signal,
      });

      if (isStale()) {
        return undefined;
      }

      const validated = await validateAiSchema<Output>(options.schema, rawResult);
      if (isStale()) {
        return undefined;
      }

      object.set(validated as DeepPartial<Output>);
      status.set('ready');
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
      if (session && controller.getActiveSession() === session) {
        syncContextMetrics(session);
      }
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
    }
  }

  return {
    object: object.asReadonly(),
    isLoading,
    status: status.asReadonly(),
    error: error.asReadonly(),
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    lastTurnUsage,
    cumulativeUsage,
    prepare,
    submit,
    clearError,
    stop,
    clear,
    destroy,
  };
}
