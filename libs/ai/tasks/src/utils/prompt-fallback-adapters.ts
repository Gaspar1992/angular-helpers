import type { AiAvailability, AiProvider, AiSession } from '@angular-helpers/ai';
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
  AiTaskBaseOptions,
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

function probePromptAvailability(
  provider: AiProvider,
  options: AiTaskBaseOptions,
): Promise<AiAvailability> {
  return options.model !== undefined
    ? provider.availability({ model: options.model })
    : provider.availability();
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

/** Creates an opt-in `AiProvider` prompt fallback adapter for `injectSummarizer()`. */
export function createPromptSummarizerAdapter(provider: AiProvider): AiSummarizerAdapter {
  return {
    kind: provider.kind,
    availability: (options) => probePromptAvailability(provider, options),
    async createSession(
      options: AiSummarizerOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSummarizerSession> {
      const session = await createPromptSession(
        provider,
        buildSummarizerSystemPrompt(options),
        options.model,
        signal,
        onDownloadProgress,
      );
      return {
        summarize(input: string, callOptions?: AiTaskSessionCallOptions): Promise<string> {
          return session.prompt(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
          );
        },
        summarizeStreaming(
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): AsyncIterable<string> {
          return session.promptStreaming(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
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
    availability: (options) => probePromptAvailability(provider, options),
    async createSession(
      options: AiTranslatorOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiTranslatorSession> {
      const session = await createPromptSession(
        provider,
        buildTranslatorSystemPrompt(options),
        options.model,
        signal,
        onDownloadProgress,
      );
      return {
        translate(input: string, callOptions?: { readonly signal?: AbortSignal }): Promise<string> {
          return session.prompt(
            input,
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
          );
        },
        translateStreaming(
          input: string,
          callOptions?: { readonly signal?: AbortSignal },
        ): AsyncIterable<string> {
          return session.promptStreaming(
            input,
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
          );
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
    availability: (options) => probePromptAvailability(provider, options),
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

      const session = await createPromptSession(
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
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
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
    availability: (options) => probePromptAvailability(provider, options),
    async createSession(
      options: AiWriterOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiWriterSession> {
      const session = await createPromptSession(
        provider,
        buildWriterSystemPrompt(options),
        options.model,
        signal,
        onDownloadProgress,
      );
      return {
        write(input: string, callOptions?: AiTaskSessionCallOptions): Promise<string> {
          return session.prompt(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
          );
        },
        writeStreaming(
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): AsyncIterable<string> {
          return session.promptStreaming(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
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
    availability: (options) => probePromptAvailability(provider, options),
    async createSession(
      options: AiRewriterOptions,
      signal?: AbortSignal,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiRewriterSession> {
      const session = await createPromptSession(
        provider,
        buildRewriterSystemPrompt(options),
        options.model,
        signal,
        onDownloadProgress,
      );
      return {
        rewrite(input: string, callOptions?: AiTaskSessionCallOptions): Promise<string> {
          return session.prompt(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
          );
        },
        rewriteStreaming(
          input: string,
          callOptions?: AiTaskSessionCallOptions,
        ): AsyncIterable<string> {
          return session.promptStreaming(
            formatContextPrompt(input, callOptions?.context),
            callOptions?.signal ? { signal: callOptions.signal } : undefined,
          );
        },
        destroy: () => session.destroy(),
      };
    },
  };
}
