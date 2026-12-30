import { PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import { AI_SUMMARIZER_ADAPTER } from '../tasks.providers';
import type {
  AiSummarizerAdapter,
  AiSummarizerHandle,
  AiSummarizerOptions,
  AiSummarizerSession,
  AiTaskCallOptions,
} from '../tasks.types';
import {
  type NativeDownloadProgressMonitor,
  createDownloadMonitor,
  probeNativeTaskAvailability,
  resolveNativeTaskApi,
  singleChunkStream,
  toAsyncStringIterable,
} from '../utils/native-task-utils';
import { createPromptSummarizerAdapter } from '../utils/prompt-fallback-adapters';
import { createAiTaskController } from '../utils/task-session-controller';

interface NativeSummarizerCreateOptions {
  readonly type?: AiSummarizerOptions['type'];
  readonly format?: AiSummarizerOptions['format'];
  readonly length?: AiSummarizerOptions['length'];
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
  readonly signal?: AbortSignal;
  readonly monitor?: (monitor: NativeDownloadProgressMonitor) => void;
}

interface NativeSummarizerSession {
  summarize(
    input: string,
    options?: { readonly context?: string; readonly signal?: AbortSignal },
  ): Promise<string>;
  summarizeStreaming?(
    input: string,
    options?: { readonly context?: string; readonly signal?: AbortSignal },
  ): AsyncIterable<string>;
  destroy?(): void;
}

function buildNativeSummarizerOptions(
  options: AiSummarizerOptions,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): NativeSummarizerCreateOptions {
  const monitor = createDownloadMonitor(onDownloadProgress);
  return {
    ...(options.type !== undefined ? { type: options.type } : {}),
    ...(options.format !== undefined ? { format: options.format } : {}),
    ...(options.length !== undefined ? { length: options.length } : {}),
    ...(options.sharedContext !== undefined ? { sharedContext: options.sharedContext } : {}),
    ...(options.expectedInputLanguages !== undefined
      ? { expectedInputLanguages: options.expectedInputLanguages }
      : {}),
    ...(options.expectedContextLanguages !== undefined
      ? { expectedContextLanguages: options.expectedContextLanguages }
      : {}),
    ...(options.outputLanguage !== undefined ? { outputLanguage: options.outputLanguage } : {}),
    ...(signal ? { signal } : {}),
    ...(monitor ? { monitor } : {}),
  };
}

function createNativeSummarizerAdapter(platformId: object): AiSummarizerAdapter {
  return {
    kind: 'built-in',
    availability(options: AiSummarizerOptions) {
      const api = resolveNativeTaskApi<NativeSummarizerCreateOptions, NativeSummarizerSession>(
        platformId,
        'Summarizer',
        'summarizer',
      );
      const nativeOpts = buildNativeSummarizerOptions(options);
      return probeNativeTaskAvailability(
        api,
        Object.keys(nativeOpts).length > 0 ? nativeOpts : undefined,
      );
    },
    async createSession(
      options: AiSummarizerOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSummarizerSession> {
      const api = resolveNativeTaskApi<NativeSummarizerCreateOptions, NativeSummarizerSession>(
        platformId,
        'Summarizer',
        'summarizer',
      );
      if (!api) {
        throw new Error('Built-in Summarizer API (window.Summarizer) is unavailable.');
      }

      const nativeSession = await api.create(
        buildNativeSummarizerOptions(options, signal, onDownloadProgress),
      );

      return {
        summarize(input: string, callOptions) {
          return nativeSession.summarize(input, callOptions);
        },
        summarizeStreaming(input: string, callOptions) {
          if (typeof nativeSession.summarizeStreaming === 'function') {
            return toAsyncStringIterable(nativeSession.summarizeStreaming(input, callOptions));
          }
          return singleChunkStream(() => nativeSession.summarize(input, callOptions));
        },
        destroy() {
          nativeSession.destroy?.();
        },
      };
    },
  };
}

/**
 * Signal-first, SSR-safe handle for the W3C Summarizer API (`window.Summarizer`)
 * with custom DI adapter (`AI_SUMMARIZER_ADAPTER`) and opt-in `AiProvider` prompt fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectSummarizer(options: AiSummarizerOptions = {}): AiSummarizerHandle {
  assertInInjectionContext(injectSummarizer);

  const platformId = inject(PLATFORM_ID);
  const text = signal('');

  const controller = createAiTaskController<AiSummarizerOptions, AiSummarizerSession>({
    callerName: 'injectSummarizer',
    options,
    nativeAdapter: createNativeSummarizerAdapter(platformId),
    customAdapterToken: AI_SUMMARIZER_ADAPTER,
    createPromptFallbackAdapter: createPromptSummarizerAdapter,
    onReset: () => text.set(''),
  });

  function summarize(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTask(
      (session, signal) =>
        session.summarize(input, {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        }),
      (result) => text.set(result),
    );
  }

  function summarizeStreaming(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTextStream(
      (session, signal) => {
        const opts = {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        };
        return typeof session.summarizeStreaming === 'function'
          ? session.summarizeStreaming(input, opts)
          : singleChunkStream(() => session.summarize(input, opts));
      },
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
    summarize,
    summarizeStreaming,
    abort: controller.abort,
    reset: controller.reset,
    destroy: controller.destroy,
  };
}
