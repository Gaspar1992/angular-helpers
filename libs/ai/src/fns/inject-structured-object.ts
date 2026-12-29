import { assertInInjectionContext, computed, signal } from '@angular/core';
import type {
  AiStructuredObjectHandle,
  AiStructuredObjectOptions,
  DeepPartial,
  InferJsonSchema,
} from '../models/ai.types';
import { createAiStreamController } from '../utils/ai-stream-controller';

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
  const stream = createAiStreamController('injectStructuredObject', options);
  const isLoading = computed(() => {
    const current = stream.status();
    return current === 'submitted' || current === 'streaming';
  });

  function clear(): void {
    stream.reset();
    object.set(undefined);
  }

  async function submit(input: string): Promise<Output | undefined> {
    return stream.run(
      async (session, signal, markStreaming) => {
        if (typeof session.promptStructuredStreaming === 'function') {
          let lastValue: DeepPartial<Output> | undefined;
          for await (const partial of session.promptStructuredStreaming<Output>(
            input,
            options.schema,
            { signal },
          )) {
            if (signal.aborted) {
              return undefined;
            }
            markStreaming();
            lastValue = partial;
            object.set(partial);
          }

          if (signal.aborted) {
            return undefined;
          }

          return lastValue as Output | undefined;
        }

        const result = await session.promptStructured<Output>(input, options.schema, {
          signal,
        });

        if (signal.aborted) {
          return undefined;
        }

        object.set(result as DeepPartial<Output>);
        return result;
      },
      () => undefined,
    );
  }

  return {
    object: object.asReadonly(),
    isLoading,
    status: stream.status,
    error: stream.error,
    availability: stream.availability,
    providerKind: stream.providerKind,
    downloadProgress: stream.downloadProgress,
    prepare: stream.prepare,
    submit,
    stop: stream.stop,
    clear,
    destroy: stream.destroy,
  };
}
