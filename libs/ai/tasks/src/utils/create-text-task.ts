import { type InjectionToken, PLATFORM_ID, inject, signal } from '@angular/core';
import type { AiProvider } from '@angular-helpers/ai';
import type {
  AiTaskAdapter,
  AiTaskBaseOptions,
  AiTaskCallOptions,
  AiTaskSession,
  AiTaskSessionCallOptions,
  AiTextTaskHandle,
} from '../tasks.types';
import {
  type NativeDownloadProgressMonitor,
  createDownloadMonitor,
  probeNativeTaskAvailability,
  resolveNativeTaskApi,
  singleChunkStream,
  toAsyncStringIterable,
} from './native-task-utils';
import { createAiTaskController } from './task-session-controller';

type TextTaskStyleKey = 'tone' | 'type';

interface SharedTextTaskOptions extends AiTaskBaseOptions {
  readonly format?: string;
  readonly length?: string;
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
}

interface NativeTextTaskCreateOptions {
  readonly tone?: string;
  readonly type?: string;
  readonly format?: string;
  readonly length?: string;
  readonly sharedContext?: string;
  readonly expectedInputLanguages?: readonly string[];
  readonly expectedContextLanguages?: readonly string[];
  readonly outputLanguage?: string;
  readonly signal?: AbortSignal;
  readonly monitor?: (monitor: NativeDownloadProgressMonitor) => void;
}

type TextTaskSessionMethod = (input: string, options?: AiTaskSessionCallOptions) => Promise<string>;

type TextTaskSessionStreamingMethod = (
  input: string,
  options?: AiTaskSessionCallOptions,
) => AsyncIterable<string>;

type TextTaskSession<Method extends string, StreamMethod extends string> = AiTaskSession &
  Record<Method, TextTaskSessionMethod> &
  Partial<Record<StreamMethod, TextTaskSessionStreamingMethod>>;

type NativeTextTaskSession<Method extends string, StreamMethod extends string> = Record<
  Method,
  (
    input: string,
    options?: { readonly context?: string; readonly signal?: AbortSignal },
  ) => Promise<string>
> &
  Partial<
    Record<
      StreamMethod,
      (
        input: string,
        options?: { readonly context?: string; readonly signal?: AbortSignal },
      ) => AsyncIterable<string>
    >
  > & {
    destroy?(): void;
  };

type TextTaskHandle<Method extends string, StreamMethod extends string> = AiTextTaskHandle &
  Record<Method, (input: string, options?: AiTaskCallOptions) => Promise<string>> &
  Record<StreamMethod, (input: string, options?: AiTaskCallOptions) => Promise<string>>;

interface TextTaskConfig<
  StyleKey extends TextTaskStyleKey,
  Method extends string,
  StreamMethod extends string,
  Options extends SharedTextTaskOptions & Partial<Record<StyleKey, string>>,
  Session extends TextTaskSession<Method, StreamMethod>,
> {
  readonly callerName: string;
  readonly globalName: 'Summarizer' | 'Writer' | 'Rewriter';
  readonly legacyKey: 'summarizer' | 'writer' | 'rewriter';
  readonly styleOptionKey: StyleKey;
  readonly methodName: Method;
  readonly streamingMethodName: StreamMethod;
  readonly customAdapterToken: InjectionToken<AiTaskAdapter<Options, Session>>;
  readonly createPromptFallbackAdapter: (provider: AiProvider) => AiTaskAdapter<Options, Session>;
}

function buildNativeTextTaskOptions<
  StyleKey extends TextTaskStyleKey,
  Options extends SharedTextTaskOptions & Partial<Record<StyleKey, string>>,
>(
  options: Options,
  styleOptionKey: StyleKey,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): NativeTextTaskCreateOptions {
  const monitor = createDownloadMonitor(onDownloadProgress);
  const styleValue = options[styleOptionKey];
  return {
    ...(styleValue !== undefined ? { [styleOptionKey]: styleValue } : {}),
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

function createNativeTextTaskAdapter<
  StyleKey extends TextTaskStyleKey,
  Method extends string,
  StreamMethod extends string,
  Options extends SharedTextTaskOptions & Partial<Record<StyleKey, string>>,
  Session extends TextTaskSession<Method, StreamMethod>,
>(
  platformId: object,
  config: TextTaskConfig<StyleKey, Method, StreamMethod, Options, Session>,
): AiTaskAdapter<Options, Session> {
  const { globalName, legacyKey, styleOptionKey, methodName, streamingMethodName } = config;

  return {
    kind: 'built-in',
    availability(options: Options) {
      const api = resolveNativeTaskApi<
        NativeTextTaskCreateOptions,
        NativeTextTaskSession<Method, StreamMethod>
      >(platformId, globalName, legacyKey);
      const nativeOpts = buildNativeTextTaskOptions(options, styleOptionKey);
      return probeNativeTaskAvailability(
        api,
        Object.keys(nativeOpts).length > 0 ? nativeOpts : undefined,
      );
    },
    async createSession(
      options: Options,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<Session> {
      const api = resolveNativeTaskApi<
        NativeTextTaskCreateOptions,
        NativeTextTaskSession<Method, StreamMethod>
      >(platformId, globalName, legacyKey);
      if (!api) {
        throw new Error(`Built-in ${globalName} API (window.${globalName}) is unavailable.`);
      }

      const nativeSession = await api.create(
        buildNativeTextTaskOptions(options, styleOptionKey, signal, onDownloadProgress),
      );

      return {
        [methodName](input: string, callOptions?: AiTaskSessionCallOptions) {
          return nativeSession[methodName](input, callOptions);
        },
        [streamingMethodName](input: string, callOptions?: AiTaskSessionCallOptions) {
          const streamFn = nativeSession[streamingMethodName];
          if (typeof streamFn === 'function') {
            return toAsyncStringIterable(streamFn.call(nativeSession, input, callOptions));
          }
          return singleChunkStream(() => nativeSession[methodName](input, callOptions));
        },
        destroy() {
          nativeSession.destroy?.();
        },
      } as unknown as Session;
    },
  };
}

/**
 * Shared internal factory for context-aware text generation tasks
 * (`injectWriter`, `injectRewriter`, `injectSummarizer`).
 */
export function createTextTaskHandle<
  StyleKey extends TextTaskStyleKey,
  Method extends string,
  StreamMethod extends string,
  Options extends SharedTextTaskOptions & Partial<Record<StyleKey, string>>,
  Session extends TextTaskSession<Method, StreamMethod>,
>(
  config: TextTaskConfig<StyleKey, Method, StreamMethod, Options, Session>,
  options: Options,
): TextTaskHandle<Method, StreamMethod> {
  const platformId = inject(PLATFORM_ID);
  const text = signal('');

  const controller = createAiTaskController<Options, Session>({
    callerName: config.callerName,
    options,
    nativeAdapter: createNativeTextTaskAdapter(platformId, config),
    customAdapterToken: config.customAdapterToken,
    createPromptFallbackAdapter: config.createPromptFallbackAdapter,
    onReset: () => text.set(''),
  });

  function run(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTask(
      (session, signal) =>
        session[config.methodName](input, {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        }),
      (result) => text.set(result),
    );
  }

  function runStreaming(input: string, callOptions?: AiTaskCallOptions): Promise<string> {
    return controller.runTextStream(
      (session, signal) => {
        const opts = {
          ...(callOptions?.context !== undefined ? { context: callOptions.context } : {}),
          signal,
        };
        const streamFn = session[config.streamingMethodName];
        return typeof streamFn === 'function'
          ? streamFn.call(session, input, opts)
          : singleChunkStream(() => session[config.methodName](input, opts));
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
    [config.methodName]: run,
    [config.streamingMethodName]: runStreaming,
    abort: controller.abort,
    reset: controller.reset,
    destroy: controller.destroy,
  } as TextTaskHandle<Method, StreamMethod>;
}
