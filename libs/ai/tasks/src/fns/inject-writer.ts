import { PLATFORM_ID, assertInInjectionContext, inject, signal } from '@angular/core';
import { AI_WRITER_ADAPTER } from '../tasks.providers';
import type {
  AiTaskCallOptions,
  AiWriterAdapter,
  AiWriterHandle,
  AiWriterOptions,
  AiWriterSession,
} from '../tasks.types';
import {
  type NativeDownloadProgressMonitor,
  createDownloadMonitor,
  probeNativeTaskAvailability,
  resolveNativeTaskApi,
  singleChunkStream,
  toAsyncStringIterable,
} from '../utils/native-task-utils';
import { createPromptWriterAdapter } from '../utils/prompt-fallback-adapters';
import { createAiTaskController } from '../utils/task-session-controller';

interface NativeWriterCreateOptions {
  readonly tone?: AiWriterOptions['tone'];
  readonly format?: AiWriterOptions['format'];
  readonly length?: AiWriterOptions['length'];
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
  readonly signal?: AbortSignal;
  readonly monitor?: (monitor: NativeDownloadProgressMonitor) => void;
}

interface NativeWriterSession {
  write(
    input: string,
    options?: { readonly context?: string; readonly signal?: AbortSignal },
  ): Promise<string>;
  writeStreaming?(
    input: string,
    options?: { readonly context?: string; readonly signal?: AbortSignal },
  ): AsyncIterable<string>;
  destroy?(): void;
}

function buildNativeWriterOptions(
  options: AiWriterOptions,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): NativeWriterCreateOptions {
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

function createNativeWriterAdapter(platformId: object): AiWriterAdapter {
  return {
    kind: 'built-in',
    availability(options: AiWriterOptions) {
      const api = resolveNativeTaskApi<NativeWriterCreateOptions, NativeWriterSession>(
        platformId,
        'Writer',
        'writer',
      );
      const nativeOpts = buildNativeWriterOptions(options);
      return probeNativeTaskAvailability(
        api,
        Object.keys(nativeOpts).length > 0 ? nativeOpts : undefined,
      );
    },
    async createSession(
      options: AiWriterOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiWriterSession> {
      const api = resolveNativeTaskApi<NativeWriterCreateOptions, NativeWriterSession>(
        platformId,
        'Writer',
        'writer',
      );
      if (!api) {
        throw new Error('Built-in Writer API (window.Writer) is unavailable.');
      }

      const nativeSession = await api.create(
        buildNativeWriterOptions(options, signal, onDownloadProgress),
      );

      return {
        write(input: string, callOptions) {
          return nativeSession.write(input, callOptions);
        },
        writeStreaming(input: string, callOptions) {
          if (typeof nativeSession.writeStreaming === 'function') {
            return toAsyncStringIterable(nativeSession.writeStreaming(input, callOptions));
          }
          return singleChunkStream(() => nativeSession.write(input, callOptions));
        },
        destroy() {
          nativeSession.destroy?.();
        },
      };
    },
  };
}

/**
 * Signal-first, SSR-safe handle for the W3C Writer API (`window.Writer`)
 * with custom DI adapter (`AI_WRITER_ADAPTER`) and opt-in `AiProvider` prompt fallback.
 *
 * Availability is probed passively without creating a session so Chrome's user-gesture
 * requirement for `'downloadable'` models is always respected.
 */
export function injectWriter(options: AiWriterOptions = {}): AiWriterHandle {
  assertInInjectionContext(injectWriter);

  const platformId = inject(PLATFORM_ID);
  const text = signal('');

  const controller = createAiTaskController<AiWriterOptions, AiWriterSession>({
    callerName: 'injectWriter',
    options,
    nativeAdapter: createNativeWriterAdapter(platformId),
    customAdapterToken: AI_WRITER_ADAPTER,
    createPromptFallbackAdapter: createPromptWriterAdapter,
    onReset: () => text.set(''),
  });

  function write(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTask(
      (session, signal) =>
        session.write(input, {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        }),
      (result) => text.set(result),
    );
  }

  function writeStreaming(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTextStream(
      (session, signal) => {
        const opts = {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        };
        return typeof session.writeStreaming === 'function'
          ? session.writeStreaming(input, opts)
          : singleChunkStream(() => session.write(input, opts));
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
    write,
    writeStreaming,
    abort: controller.abort,
    reset: controller.reset,
    destroy: controller.destroy,
  };
}
