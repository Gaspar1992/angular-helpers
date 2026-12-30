import type { AiProvider, AiSession } from '@angular-helpers/ai';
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

function buildSummarizerSystemPrompt(options: AiSummarizerOptions): string {
  const parts: string[] = [
    'You are a precise text summarization engine. Return only the summary without preamble.',
  ];
  if (options.type) {
    parts.push(`Summary style: ${options.type}.`);
  }
  if (options.length) {
    parts.push(`Target length: ${options.length}.`);
  }
  if (options.format) {
    parts.push(`Output format: ${options.format}.`);
  }
  if (options.outputLanguage) {
    parts.push(`Respond in language: ${options.outputLanguage}.`);
  }
  if (options.sharedContext) {
    parts.push(`Shared context: ${options.sharedContext}`);
  }
  return parts.join(' ');
}

function buildTranslatorSystemPrompt(options: AiTranslatorOptions): string {
  return `You are a precise translator. Translate the user input from "${options.sourceLanguage}" to "${options.targetLanguage}". Return only the translated text without explanations.`;
}

function buildWriterSystemPrompt(options: AiWriterOptions): string {
  const parts: string[] = [
    'You are a writing assistant. Generate the requested text directly without preamble.',
  ];
  if (options.tone) {
    parts.push(`Tone: ${options.tone}.`);
  }
  if (options.length) {
    parts.push(`Target length: ${options.length}.`);
  }
  if (options.format) {
    parts.push(`Output format: ${options.format}.`);
  }
  if (options.outputLanguage) {
    parts.push(`Respond in language: ${options.outputLanguage}.`);
  }
  if (options.sharedContext) {
    parts.push(`Shared context: ${options.sharedContext}`);
  }
  return parts.join(' ');
}

function buildRewriterSystemPrompt(options: AiRewriterOptions): string {
  const parts: string[] = [
    'You are a text rewriting assistant. Rewrite the provided text directly without preamble.',
  ];
  if (options.tone) {
    parts.push(`Tone adjustment: ${options.tone}.`);
  }
  if (options.length) {
    parts.push(`Length adjustment: ${options.length}.`);
  }
  if (options.format) {
    parts.push(`Output format: ${options.format}.`);
  }
  if (options.outputLanguage) {
    parts.push(`Respond in language: ${options.outputLanguage}.`);
  }
  if (options.sharedContext) {
    parts.push(`Shared context: ${options.sharedContext}`);
  }
  return parts.join(' ');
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

function createAbortError(abortSignal: AbortSignal): unknown {
  return abortSignal.reason ?? new Error('The operation was aborted.');
}

function createPromptSession(
  provider: AiProvider,
  systemPrompt: string,
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): Promise<AiSession> {
  return provider.createSession(
    {
      systemPrompt,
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
  signal?: AbortSignal,
  onDownloadProgress?: (percent: number) => void,
): Promise<IsolatedPromptSession> {
  const baseSession = await createPromptSession(provider, systemPrompt, signal, onDownloadProgress);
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
    return createPromptSession(provider, systemPrompt, callSignal);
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

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectSummarizer()`. */
export function createPromptSummarizerAdapter(provider: AiProvider): AiSummarizerAdapter {
  return {
    kind: provider.kind,
    availability: () => provider.availability(),
    async createSession(
      options: AiSummarizerOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSummarizerSession> {
      const session = await createIsolatedPromptSession(
        provider,
        buildSummarizerSystemPrompt(options),
        signal,
        onDownloadProgress,
      );
      return {
        summarize(input: string, callOptions?: AiTaskSessionCallOptions): Promise<string> {
          return session.prompt(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        summarizeStreaming(
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): AsyncIterable<string> {
          return session.promptStreaming(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        destroy: () => session.destroy(),
      };
    },
  };
}

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectTranslator()`. */
export function createPromptTranslatorAdapter(provider: AiProvider): AiTranslatorAdapter {
  return {
    kind: provider.kind,
    availability: () => provider.availability(),
    async createSession(
      options: AiTranslatorOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiTranslatorSession> {
      const session = await createIsolatedPromptSession(
        provider,
        buildTranslatorSystemPrompt(options),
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
    availability: () => provider.availability(),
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
  return {
    kind: provider.kind,
    availability: () => provider.availability(),
    async createSession(
      options: AiWriterOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiWriterSession> {
      const session = await createIsolatedPromptSession(
        provider,
        buildWriterSystemPrompt(options),
        signal,
        onDownloadProgress,
      );
      return {
        write(input: string, callOptions?: AiTaskSessionCallOptions): Promise<string> {
          return session.prompt(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        writeStreaming(
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): AsyncIterable<string> {
          return session.promptStreaming(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        destroy: () => session.destroy(),
      };
    },
  };
}

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectRewriter()`. */
export function createPromptRewriterAdapter(provider: AiProvider): AiRewriterAdapter {
  return {
    kind: provider.kind,
    availability: () => provider.availability(),
    async createSession(
      options: AiRewriterOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiRewriterSession> {
      const session = await createIsolatedPromptSession(
        provider,
        buildRewriterSystemPrompt(options),
        signal,
        onDownloadProgress,
      );
      return {
        rewrite(input: string, callOptions?: AiTaskSessionCallOptions): Promise<string> {
          return session.prompt(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        rewriteStreaming(
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): AsyncIterable<string> {
          return session.promptStreaming(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal,
          );
        },
        destroy: () => session.destroy(),
      };
    },
  };
}
