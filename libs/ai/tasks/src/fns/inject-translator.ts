import { PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import { AI_TRANSLATOR_ADAPTER } from '../tasks.providers';
import type {
  AiTranslatorAdapter,
  AiTranslatorHandle,
  AiTranslatorOptions,
  AiTranslatorSession,
} from '../tasks.types';
import {
  type NativeDownloadProgressMonitor,
  createDownloadMonitor,
  probeNativeTaskAvailability,
  resolveNativeTaskApi,
  singleChunkStream,
  toAsyncStringIterable,
} from '../utils/native-task-utils';
import { createPromptTranslatorAdapter } from '../utils/prompt-fallback-adapters';
import { createAiTaskController } from '../utils/task-session-controller';

interface NativeTranslatorCreateOptions {
  readonly sourceLanguage: string;
  readonly targetLanguage: string;
  readonly signal?: AbortSignal;
  readonly monitor?: (monitor: NativeDownloadProgressMonitor) => void;
}

interface NativeTranslatorSession {
  translate(input: string, options?: { readonly signal?: AbortSignal }): Promise<string>;
  translateStreaming?(
    input: string,
    options?: { readonly signal?: AbortSignal },
  ): AsyncIterable<string>;
  destroy?(): void;
}

function createNativeTranslatorAdapter(platformId: object): AiTranslatorAdapter {
  return {
    kind: 'built-in',
    availability(options: AiTranslatorOptions) {
      const api = resolveNativeTaskApi<NativeTranslatorCreateOptions, NativeTranslatorSession>(
        platformId,
        'Translator',
        'translator',
      );
      return probeNativeTaskAvailability(api, {
        sourceLanguage: options.sourceLanguage,
        targetLanguage: options.targetLanguage,
      });
    },
    async createSession(
      options: AiTranslatorOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiTranslatorSession> {
      const api = resolveNativeTaskApi<NativeTranslatorCreateOptions, NativeTranslatorSession>(
        platformId,
        'Translator',
        'translator',
      );
      if (!api) {
        throw new Error('Built-in Translator API (window.Translator) is unavailable.');
      }

      const monitor = createDownloadMonitor(onDownloadProgress);
      const nativeSession = await api.create({
        sourceLanguage: options.sourceLanguage,
        targetLanguage: options.targetLanguage,
        ...(signal ? { signal } : {}),
        ...(monitor ? { monitor } : {}),
      });

      return {
        translate(input: string, callOptions) {
          return nativeSession.translate(input, callOptions);
        },
        translateStreaming(input: string, callOptions) {
          if (typeof nativeSession.translateStreaming === 'function') {
            return toAsyncStringIterable(nativeSession.translateStreaming(input, callOptions));
          }
          return singleChunkStream(() => nativeSession.translate(input, callOptions));
        },
        destroy() {
          nativeSession.destroy?.();
        },
      };
    },
  };
}

/**
 * Signal-first, SSR-safe handle for the W3C Translator API (`window.Translator`)
 * with custom DI adapter (`AI_TRANSLATOR_ADAPTER`) and opt-in `AiProvider` prompt fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectTranslator(options: AiTranslatorOptions): AiTranslatorHandle {
  assertInInjectionContext(injectTranslator);

  const platformId = inject(PLATFORM_ID);
  const text = signal('');

  const controller = createAiTaskController<AiTranslatorOptions, AiTranslatorSession>({
    callerName: 'injectTranslator',
    options,
    nativeAdapter: createNativeTranslatorAdapter(platformId),
    customAdapterToken: AI_TRANSLATOR_ADAPTER,
    createPromptFallbackAdapter: createPromptTranslatorAdapter,
    onReset: () => text.set(''),
  });

  function translate(input: string): Promise<string> {
    return controller.runTask(
      (session, signal) => session.translate(input, { signal }),
      (result) => text.set(result),
    );
  }

  function translateStreaming(input: string): Promise<string> {
    return controller.runTextStream(
      (session, signal) =>
        typeof session.translateStreaming === 'function'
          ? session.translateStreaming(input, { signal })
          : singleChunkStream(() => session.translate(input, { signal })),
      (accumulated) => text.set(accumulated),
      () => text.set(''),
    );
  }

  return {
    availability: controller.availability,
    providerKind: controller.providerKind,
    activeProviderId: controller.activeProviderId,
    downloadProgress: controller.downloadProgress,
    isGenerating: controller.isGenerating,
    text: text.asReadonly(),
    error: controller.error,
    prepare: controller.prepare,
    translate,
    translateStreaming,
    abort: controller.abort,
    reset: controller.reset,
    destroy: controller.destroy,
  };
}
