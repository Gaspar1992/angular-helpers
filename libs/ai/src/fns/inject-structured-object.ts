import { assertInInjectionContext, computed, signal } from '@angular/core';
import type {
  AiPromptInput,
  AiStructuredObjectHandle,
  AiStructuredObjectOptions,
  AiStructuredObjectStatus,
  DeepPartial,
  InferJsonSchema,
} from '../models/ai.types';
import { createAiSessionController } from '../utils/ai-session-controller';

/**
 * Signal-first structured JSON output primitive backed by either the browser's
 * built-in Prompt API or a configured fallback provider.
 *
 * Accepts a `const` JSON Schema and infers the output type automatically via
 * `InferJsonSchema`. Streams progressive partial object updates when the active
 * session supports `promptStructuredStreaming`, and falls back seamlessly to
 * `promptStructured` otherwise.
 *
 * Sessions are never auto-created in the constructor or an `effect()` so Chrome's
 * user-gesture requirement for `'downloadable'` models is always respected.
 */
export function injectStructuredObject<const Schema extends object>(
  options: AiStructuredObjectOptions<Schema>,
): AiStructuredObjectHandle<InferJsonSchema<Schema>> {
  assertInInjectionContext(injectStructuredObject);

  type Output = InferJsonSchema<Schema>;

  const object = signal<DeepPartial<Output> | undefined>(undefined);
  const status = signal<AiStructuredObjectStatus>('ready');
  const isLoading = computed(() => status() === 'submitted' || status() === 'streaming');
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

  const controller = createAiSessionController('injectStructuredObject', options, stop);

  function destroy(): void {
    controller.destroy();
  }

  function clear(): void {
    stop();
    object.set(undefined);
    error.set(null);
    status.set('ready');
    controller.resetSession();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      await controller.ensureSession();
    } catch (err) {
      error.set(err);
      status.set('error');
      throw err;
    }
  }

  async function submit(input: AiPromptInput): Promise<Output | undefined> {
    error.set(null);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;
    status.set('submitted');

    try {
      const session = await controller.ensureSession();
      if (abortController.signal.aborted) {
        return undefined;
      }

      if (typeof session.promptStructuredStreaming === 'function') {
        let lastValue: DeepPartial<Output> | undefined;
        for await (const partial of session.promptStructuredStreaming<Output>(
          input,
          options.schema,
          { signal: abortController.signal },
        )) {
          if (abortController.signal.aborted) {
            return undefined;
          }
          status.set('streaming');
          lastValue = partial;
          object.set(partial);
        }

        if (abortController.signal.aborted) {
          return undefined;
        }

        status.set('ready');
        return lastValue as Output | undefined;
      }

      const result = await session.promptStructured<Output>(input, options.schema, {
        signal: abortController.signal,
      });

      if (abortController.signal.aborted) {
        return undefined;
      }

      object.set(result as DeepPartial<Output>);
      status.set('ready');
      return result;
    } catch (err) {
      if (abortController.signal.aborted) {
        if (activeAbortController === abortController) {
          status.set('ready');
        }
        return undefined;
      }
      error.set(err);
      status.set('error');
      throw err;
    } finally {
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
    prepare,
    submit,
    stop,
    clear,
    destroy,
  };
}
