import {
  type AiAvailability,
  type AiProvider,
  type AiSession,
  buildAiProbeAvailabilityOptions,
} from '@angular-helpers/ai';
import type {
  AiLanguageDetectionResult,
  AiLanguageDetectorAdapter,
  AiLanguageDetectorOptions,
  AiLanguageDetectorSession,
  AiRewriterAdapter,
  AiRewriterOptions,
  AiRewriterSession,
  AiSummarizerAdapter,
  AiSummarizerOptions,
  AiSummarizerSession,
  AiTaskAdapter,
  AiTaskBaseOptions,
  AiTaskSession,
  AiTaskSessionCallOptions,
  AiTranslatorAdapter,
  AiTranslatorOptions,
  AiTranslatorSession,
  AiWriterAdapter,
  AiWriterOptions,
  AiWriterSession,
} from '../tasks.types';

function formatContextPrompt(input: string, context?: string): string {
  return context ? `Context:\n${context}\n\nInput:\n${input}` : input;
}

interface TextTaskSystemPromptConfig {
  readonly intro: string;
  readonly styleLabel: string;
  readonly styleValue?: string;
  readonly lengthLabel: string;
  readonly length?: string;
  readonly format?: string;
  readonly outputLanguage?: string;
  readonly sharedContext?: string;
}

function buildTextTaskSystemPrompt(config: TextTaskSystemPromptConfig): string {
  const parts: string[] = [config.intro];
  if (config.styleValue) {
    parts.push(`${config.styleLabel}: ${config.styleValue}.`);
  }
  if (config.length) {
    parts.push(`${config.lengthLabel}: ${config.length}.`);
  }
  if (config.format) {
    parts.push(`Output format: ${config.format}.`);
  }
  if (config.outputLanguage) {
    parts.push(`Respond in language: ${config.outputLanguage}.`);
  }
  if (config.sharedContext) {
    parts.push(`Shared context: ${config.sharedContext}`);
  }
  return parts.join(' ');
}

function buildTranslatorSystemPrompt(options: AiTranslatorOptions): string {
  return `You are a precise translator. Translate the user input from "${options.sourceLanguage}" to "${options.targetLanguage}". Return only the translated text without explanations.`;
}

const LANGUAGE_DETECTION_SCHEMA = {
  type: 'object',
  properties: {
    detections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          detectedLanguage: { type: 'string' },
          confidence: { type: 'number' },
        },
        required: ['detectedLanguage', 'confidence'],
      },
    },
  },
  required: ['detections'],
} as const;

interface StructuredLanguageDetectionResponse {
  readonly detections?: readonly AiLanguageDetectionResult[];
}

function probePromptAvailability(
  provider: AiProvider,
  options: AiTaskBaseOptions,
  signal?: AbortSignal,
): Promise<AiAvailability> {
  const baseOptions = options.model !== undefined ? { model: options.model } : undefined;
  const availabilityOptions = buildAiProbeAvailabilityOptions(baseOptions, signal);
  return availabilityOptions ? provider.availability(availabilityOptions) : provider.availability();
}

function createAbortError(abortSignal: AbortSignal): unknown {
  return abortSignal.reason ?? new Error('The operation was aborted.');
}

function createPromptSession(
  provider: AiProvider,
  systemPrompt: string,
  model?: string,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): Promise<AiSession> {
  return provider.createSession(
    {
      systemPrompt,
      ...(model !== undefined ? { model } : {}),
      ...(signal ? { signal } : {}),
    },
    onDownloadProgress,
  );
}

interface IsolatedPromptSession {
  prompt(input: string, signal?: AbortSignal): Promise<string>;
  promptStreaming(input: string, signal?: AbortSignal): AsyncIterable<string>;
  promptStructured<T>(input: string, schema: object, signal?: AbortSignal): Promise<T>;
  destroy(): void;
}

async function createIsolatedPromptSession(
  provider: AiProvider,
  systemPrompt: string,
  model?: string,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): Promise<IsolatedPromptSession> {
  const baseSession = await createPromptSession(
    provider,
    systemPrompt,
    model,
    signal,
    onDownloadProgress,
  );
  let destroyed = false;

  const ensureAlive = (callSignal?: AbortSignal): void => {
    if (destroyed) {
      throw new Error('AI task prompt fallback session has been destroyed.');
    }
    if (callSignal?.aborted) {
      throw createAbortError(callSignal);
    }
  };

  const acquireCallSession = (callSignal?: AbortSignal): Promise<AiSession> => {
    if (typeof baseSession.clone === 'function') {
      return baseSession.clone(callSignal ? { signal: callSignal } : undefined);
    }
    return createPromptSession(provider, systemPrompt, model, callSignal);
  };

  const withCallSession = async <R>(
    callSignal: AbortSignal | undefined,
    operation: (session: AiSession) => Promise<R>,
  ): Promise<R> => {
    ensureAlive(callSignal);
    const callSession = await acquireCallSession(callSignal);
    let callDestroyed = false;
    const destroyCallSession = (): void => {
      if (!callDestroyed) {
        callDestroyed = true;
        callSession.destroy();
      }
    };
    const onAbort = (): void => {
      destroyCallSession();
    };
    callSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      ensureAlive(callSignal);
      return await operation(callSession);
    } finally {
      callSignal?.removeEventListener('abort', onAbort);
      destroyCallSession();
    }
  };

  const streamWithCallSession = async function* (
    input: string,
    callSignal?: AbortSignal,
  ): AsyncIterable<string> {
    ensureAlive(callSignal);
    const callSession = await acquireCallSession(callSignal);
    let callDestroyed = false;
    const destroyCallSession = (): void => {
      if (!callDestroyed) {
        callDestroyed = true;
        callSession.destroy();
      }
    };
    const onAbort = (): void => {
      destroyCallSession();
    };
    callSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      ensureAlive(callSignal);
      for await (const chunk of callSession.promptStreaming(
        input,
        callSignal ? { signal: callSignal } : undefined,
      )) {
        yield chunk;
      }
    } finally {
      callSignal?.removeEventListener('abort', onAbort);
      destroyCallSession();
    }
  };

  return {
    prompt(input: string, callSignal?: AbortSignal): Promise<string> {
      return withCallSession(callSignal, (session) =>
        session.prompt(input, callSignal ? { signal: callSignal } : undefined),
      );
    },
    promptStreaming(input: string, callSignal?: AbortSignal): AsyncIterable<string> {
      return streamWithCallSession(input, callSignal);
    },
    promptStructured<T>(input: string, schema: object, callSignal?: AbortSignal): Promise<T> {
      return withCallSession(callSignal, (session) =>
        session.promptStructured<T>(input, schema, callSignal ? { signal: callSignal } : undefined),
      );
    },
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      baseSession.destroy();
    },
  };
}

type ContextAwarePromptSession<Method extends string, StreamMethod extends string> = AiTaskSession &
  Record<Method, (input: string, callOptions?: AiTaskSessionCallOptions) => Promise<string>> &
  Partial<
    Record<
      StreamMethod,
      (input: string, callOptions?: AiTaskSessionCallOptions) => AsyncIterable<string>
    >
  >;

function createContextAwarePromptAdapter<
  Options extends AiTaskBaseOptions,
  Method extends string,
  StreamMethod extends string,
  Session extends ContextAwarePromptSession<Method, StreamMethod>,
>(
  provider: AiProvider,
  config: {
    readonly methodName: Method;
    readonly streamingMethodName: StreamMethod;
    readonly buildSystemPrompt: (options: Options) => string;
  },
): AiTaskAdapter<Options, Session> {
  return {
    kind: provider.kind,
    availability: (options, signal) => probePromptAvailability(provider, options, signal),
    async createSession(
      options: Options,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<Session> {
      const session = await createIsolatedPromptSession(
        provider,
        config.buildSystemPrompt(options),
        options.model,
        signal,
        onDownloadProgress,
      );
      return {
        [config.methodName](
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): Promise<string> {
          return session.prompt(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        [config.streamingMethodName](
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): AsyncIterable<string> {
          return session.promptStreaming(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        destroy: () => session.destroy(),
      } as unknown as Session;
    },
  };
}

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectSummarizer()`. */
export function createPromptSummarizerAdapter(provider: AiProvider): AiSummarizerAdapter {
  return createContextAwarePromptAdapter<
    AiSummarizerOptions,
    'summarize',
    'summarizeStreaming',
    AiSummarizerSession
  >(provider, {
    methodName: 'summarize',
    streamingMethodName: 'summarizeStreaming',
    buildSystemPrompt: (options) =>
      buildTextTaskSystemPrompt({
        intro:
          'You are a precise text summarization engine. Return only the summary without preamble.',
        styleLabel: 'Summary style',
        styleValue: options.type,
        lengthLabel: 'Target length',
        length: options.length,
        format: options.format,
        outputLanguage: options.outputLanguage,
        sharedContext: options.sharedContext,
      }),
  });
}

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectTranslator()`. */
export function createPromptTranslatorAdapter(provider: AiProvider): AiTranslatorAdapter {
  return {
    kind: provider.kind,
    availability: (options, signal) => probePromptAvailability(provider, options, signal),
    async createSession(
      options: AiTranslatorOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiTranslatorSession> {
      const session = await createIsolatedPromptSession(
        provider,
        buildTranslatorSystemPrompt(options),
        options.model,
        signal,
        onDownloadProgress,
      );
      return {
        translate(input: string, callOptions?: { readonly signal?: AbortSignal }): Promise<string> {
          return session.prompt(input, callOptions?.signal);
        },
        translateStreaming(
          input: string,
          callOptions?: { readonly signal?: AbortSignal },
        ): AsyncIterable<string> {
          return session.promptStreaming(input, callOptions?.signal);
        },
        destroy: () => session.destroy(),
      };
    },
  };
}

/** Creates an opt-in `AiProvider` structured-prompt fallback adapter for `injectLanguageDetector()`. */
export function createPromptLanguageDetectorAdapter(
  provider: AiProvider,
): AiLanguageDetectorAdapter {
  return {
    kind: provider.kind,
    availability: (options, signal) => probePromptAvailability(provider, options, signal),
    async createSession(
      options: AiLanguageDetectorOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiLanguageDetectorSession> {
      const expectedHint =
        options.expectedInputLanguages && options.expectedInputLanguages.length > 0
          ? ` Expected candidate BCP-47 languages: ${options.expectedInputLanguages.join(', ')}.`
          : '';
      const systemPrompt =
        'Detect the language(s) of the input text. Return JSON matching the schema with BCP-47 language codes and confidence scores between 0 and 1 sorted descending.' +
        expectedHint;

      const session = await createIsolatedPromptSession(
        provider,
        systemPrompt,
        options.model,
        signal,
        onDownloadProgress,
      );
      return {
        async detect(
          input: string,
          callOptions?: { readonly signal?: AbortSignal },
        ): Promise<readonly AiLanguageDetectionResult[]> {
          const response = await session.promptStructured<StructuredLanguageDetectionResponse>(
            input,
            LANGUAGE_DETECTION_SCHEMA,
            callOptions?.signal,
          );

          const rawList = Array.isArray(response?.detections) ? response.detections : [];
          return rawList
            .filter(
              (item): item is AiLanguageDetectionResult =>
                typeof item?.detectedLanguage === 'string' &&
                item.detectedLanguage.length > 0 &&
                typeof item?.confidence === 'number' &&
                Number.isFinite(item.confidence),
            )
            .map((item) => ({
              detectedLanguage: item.detectedLanguage,
              confidence: Math.max(0, Math.min(1, item.confidence)),
            }))
            .sort((a, b) => b.confidence - a.confidence);
        },
        destroy: () => session.destroy(),
      };
    },
  };
}

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectWriter()`. */
export function createPromptWriterAdapter(provider: AiProvider): AiWriterAdapter {
  return createContextAwarePromptAdapter<
    AiWriterOptions,
    'write',
    'writeStreaming',
    AiWriterSession
  >(provider, {
    methodName: 'write',
    streamingMethodName: 'writeStreaming',
    buildSystemPrompt: (options) =>
      buildTextTaskSystemPrompt({
        intro:
          'You are a writing assistant. Generate the requested text directly without preamble.',
        styleLabel: 'Tone',
        styleValue: options.tone,
        lengthLabel: 'Target length',
        length: options.length,
        format: options.format,
        outputLanguage: options.outputLanguage,
        sharedContext: options.sharedContext,
      }),
  });
}

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectRewriter()`. */
export function createPromptRewriterAdapter(provider: AiProvider): AiRewriterAdapter {
  return createContextAwarePromptAdapter<
    AiRewriterOptions,
    'rewrite',
    'rewriteStreaming',
    AiRewriterSession
  >(provider, {
    methodName: 'rewrite',
    streamingMethodName: 'rewriteStreaming',
    buildSystemPrompt: (options) =>
      buildTextTaskSystemPrompt({
        intro:
          'You are a text rewriting assistant. Rewrite the provided text directly without preamble.',
        styleLabel: 'Tone adjustment',
        styleValue: options.tone,
        lengthLabel: 'Length adjustment',
        length: options.length,
        format: options.format,
        outputLanguage: options.outputLanguage,
        sharedContext: options.sharedContext,
      }),
  });
}
