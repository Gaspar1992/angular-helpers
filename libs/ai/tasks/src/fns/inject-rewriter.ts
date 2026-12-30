import { PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import { AI_REWRITER_ADAPTER } from '../tasks.providers';
import type {
  AiRewriterAdapter,
  AiRewriterHandle,
  AiRewriterOptions,
  AiRewriterSession,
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
import { createPromptRewriterAdapter } from '../utils/prompt-fallback-adapters';
import { createAiTaskController } from '../utils/task-session-controller';

interface NativeRewriterCreateOptions {
  readonly tone?: AiRewriterOptions['tone'];
  readonly format?: AiRewriterOptions['format'];
  readonly length?: AiRewriterOptions['length'];
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
  readonly signal?: AbortSignal;
  readonly monitor?: (monitor: NativeDownloadProgressMonitor) => void;
}

interface NativeRewriterSession {
  rewrite(
    input: string,
    options?: { readonly context?: string; readonly signal?: AbortSignal },
  ): Promise<string>;
  rewriteStreaming?(
    input: string,
    options?: { readonly context?: string; readonly signal?: AbortSignal },
  ): AsyncIterable<string>;
  destroy?(): void;
}

function buildNativeRewriterOptions(
  options: AiRewriterOptions,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): NativeRewriterCreateOptions {
  const monitor = createDownloadMonitor(onDownloadProgress);
  return {
    ...(options.tone !== undefined ? { tone: options.tone } : {}),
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

function createNativeRewriterAdapter(platformId: object): AiRewriterAdapter {
  return {
    kind: 'built-in',
    availability(options: AiRewriterOptions) {
      const api = resolveNativeTaskApi<NativeRewriterCreateOptions, NativeRewriterSession>(
        platformId,
        'Rewriter',
        'rewriter',
      );
      const nativeOpts = buildNativeRewriterOptions(options);
      return probeNativeTaskAvailability(
        api,
        Object.keys(nativeOpts).length > 0 ? nativeOpts : undefined,
      );
    },
    async createSession(
      options: AiRewriterOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiRewriterSession> {
      const api = resolveNativeTaskApi<NativeRewriterCreateOptions, NativeRewriterSession>(
        platformId,
        'Rewriter',
        'rewriter',
      );
      if (!api) {
        throw new Error('Built-in Rewriter API (window.Rewriter) is unavailable.');
      }

      const nativeSession = await api.create(
        buildNativeRewriterOptions(options, signal, onDownloadProgress),
      );

      return {
        rewrite(input: string, callOptions) {
          return nativeSession.rewrite(input, callOptions);
        },
        rewriteStreaming(input: string, callOptions) {
          if (typeof nativeSession.rewriteStreaming === 'function') {
            return toAsyncStringIterable(nativeSession.rewriteStreaming(input, callOptions));
          }
          return singleChunkStream(() => nativeSession.rewrite(input, callOptions));
        },
        destroy() {
          nativeSession.destroy?.();
        },
      };
    },
  };
}

/**
 * Signal-first, SSR-safe handle for the W3C Rewriter API (`window.Rewriter`)
 * with custom DI adapter (`AI_REWRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectRewriter(options: AiRewriterOptions = {}): AiRewriterHandle {
  assertInInjectionContext(injectRewriter);

  const platformId = inject(PLATFORM_ID);
  const text = signal('');

  const controller = createAiTaskController<AiRewriterOptions, AiRewriterSession>({
    callerName: 'injectRewriter',
    options,
    nativeAdapter: createNativeRewriterAdapter(platformId),
    customAdapterToken: AI_REWRITER_ADAPTER,
    createPromptFallbackAdapter: createPromptRewriterAdapter,
    onReset: () => text.set(''),
  });

  function rewrite(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTask(
      (session, signal) =>
        session.rewrite(input, {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        }),
      (result) => text.set(result),
    );
  }

  function rewriteStreaming(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTextStream(
      (session, signal) => {
        const opts = {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        };
        return typeof session.rewriteStreaming === 'function'
          ? session.rewriteStreaming(input, opts)
          : singleChunkStream(() => session.rewrite(input, opts));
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
    rewrite,
    rewriteStreaming,
    abort: controller.abort,
    reset: controller.reset,
    destroy: controller.destroy,
  };
}
