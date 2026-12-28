import { assertInInjectionContext, signal } from '@angular/core';
import type {
  InferJsonSchema,
  LanguageModelHandle,
  LanguageModelOptions,
} from '../models/ai.types';
import { createAiSessionController } from '../utils/ai-session-controller';

/**
 * Signal-first handle for inbound LLM inference backed by either the browser's
 * built-in Prompt API or a configured fallback provider.
 *
 * Sessions are never auto-created in the constructor or an `effect()` so Chrome's
 * user-gesture requirement for `'downloadable'` models is always respected.
 * Call `prepare()` or a prompt method from a user interaction.
 */
export function injectLanguageModel(options: LanguageModelOptions = {}): LanguageModelHandle {
  assertInInjectionContext(injectLanguageModel);

  const isGenerating = signal(false);
  const text = signal('');
  const error = signal<unknown>(null);

  let activeAbortController: AbortController | null = null;

  function abort(): void {
    activeAbortController?.abort();
    activeAbortController = null;
    isGenerating.set(false);
  }

  const controller = createAiSessionController('injectLanguageModel', options, abort);

  function destroy(): void {
    controller.destroy();
  }

  async function prepare(): Promise<void> {
    error.set(null);
    try {
      await controller.ensureSession();
    } catch (err) {
      error.set(err);
      throw err;
    }
  }

  async function prompt(input: string): Promise<string> {
    error.set(null);
    isGenerating.set(true);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;

    try {
      const session = await controller.ensureSession();
      const result = await session.prompt(input, { signal: abortController.signal });
      text.set(result);
      return result;
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
      isGenerating.set(false);
    }
  }

  async function promptStreaming(input: string): Promise<string> {
    error.set(null);
    text.set('');
    isGenerating.set(true);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;

    try {
      const session = await controller.ensureSession();
      let accumulated = '';
      for await (const chunk of session.promptStreaming(input, {
        signal: abortController.signal,
      })) {
        accumulated += chunk;
        text.set(accumulated);
      }
      return accumulated;
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
      isGenerating.set(false);
    }
  }

  async function promptStructured<T = never, const Schema extends object = object>(
    input: string,
    responseConstraint: Schema,
  ): Promise<[T] extends [never] ? InferJsonSchema<Schema> : T> {
    error.set(null);
    isGenerating.set(true);
    activeAbortController?.abort();
    const abortController = new AbortController();
    activeAbortController = abortController;

    try {
      const session = await controller.ensureSession();
      return await session.promptStructured<[T] extends [never] ? InferJsonSchema<Schema> : T>(
        input,
        responseConstraint,
        { signal: abortController.signal },
      );
    } catch (err) {
      error.set(err);
      throw err;
    } finally {
      if (activeAbortController === abortController) {
        activeAbortController = null;
      }
      isGenerating.set(false);
    }
  }

  return {
    availability: controller.availability,
    providerKind: controller.providerKind,
    downloadProgress: controller.downloadProgress,
    isGenerating: isGenerating.asReadonly(),
    text: text.asReadonly(),
    error: error.asReadonly(),
    prepare,
    prompt,
    promptStreaming,
    promptStructured,
    abort,
    destroy,
  };
}
