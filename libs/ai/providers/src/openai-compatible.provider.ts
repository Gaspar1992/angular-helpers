import type {
  AiAvailability,
  AiPromptInput,
  AiPromptOptions,
  AiProvider,
  AiSession,
  AiSessionOptions,
  DeepPartial,
} from '@angular-helpers/ai';
import {
  assertOkResponse,
  createStructuredStreamingIterable,
  isServerPlatform,
  mapSamplingMode,
  resolveFetch,
  resolveRequestHeaders,
  serializePromptMessages,
} from './http-utils';
import type { AiSessionHistory, OpenAiCompatibleProviderOptions } from './providers.types';
import { createAiSessionHistory } from './session-history';
import { parseSseStream } from './stream-parsers';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}

function resolveCompletionsUrl(baseUrl?: string): string {
  const trimmed = stripTrailingSlashes((baseUrl ?? DEFAULT_OPENAI_BASE_URL).trim());
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

function extractContentField(content: unknown): string | undefined {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (part && typeof part === 'object') {
        const record = part as Record<string, unknown>;
        if (typeof record['text'] === 'string') {
          parts.push(record['text']);
        }
      }
    }
    return parts.length > 0 ? parts.join('') : undefined;
  }
  return undefined;
}

function extractOpenAiDeltaText(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') {
    return undefined;
  }
  const choices = (payload as Record<string, unknown>)['choices'];
  if (!Array.isArray(choices) || choices.length === 0) {
    return undefined;
  }
  const first = choices[0] as Record<string, unknown> | undefined;
  const delta = first?.['delta'] as Record<string, unknown> | undefined;
  if (delta) {
    return extractContentField(delta['content']);
  }
  const message = first?.['message'] as Record<string, unknown> | undefined;
  return message ? extractContentField(message['content']) : undefined;
}

function extractOpenAiCompletionText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return '';
  }
  const choices = (payload as Record<string, unknown>)['choices'];
  if (!Array.isArray(choices) || choices.length === 0) {
    return '';
  }
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = first?.['message'] as Record<string, unknown> | undefined;
  return extractContentField(message?.['content']) ?? '';
}

function buildResponseFormat(
  responseConstraint: object,
  options: OpenAiCompatibleProviderOptions,
): Record<string, unknown> {
  if (options.structuredOutputMode === 'json_object') {
    return { type: 'json_object' };
  }

  return {
    type: 'json_schema',
    json_schema: {
      name: options.schemaName ?? 'response',
      schema: responseConstraint,
      ...(options.strictSchema !== undefined ? { strict: options.strictSchema } : {}),
    },
  };
}

function createAbortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) {
    return signal.reason;
  }
  return new DOMException('The operation was aborted.', 'AbortError');
}

function createOpenAiSession(
  providerOptions: OpenAiCompatibleProviderOptions,
  sessionOptions: AiSessionOptions,
  fetchFn: typeof fetch,
  history: AiSessionHistory,
): AiSession {
  const endpoint = resolveCompletionsUrl(providerOptions.baseUrl);
  const sampling =
    sessionOptions.samplingMode !== undefined
      ? mapSamplingMode(sessionOptions.samplingMode)
      : undefined;

  let destroyed = false;

  function ensureActive(): void {
    if (destroyed) {
      throw new Error('OpenAI-compatible AI session has been destroyed.');
    }
  }

  function buildBody(
    input: AiPromptInput,
    stream: boolean,
    responseConstraint?: object,
  ): Record<string, unknown> {
    const requestMessages = history.buildRequestMessages(input);
    return {
      ...providerOptions.extraBody,
      model: providerOptions.model,
      messages: serializePromptMessages(requestMessages),
      stream,
      ...(sampling?.temperature !== undefined ? { temperature: sampling.temperature } : {}),
      ...(sampling?.topP !== undefined ? { top_p: sampling.topP } : {}),
      ...(providerOptions.maxTokens !== undefined ? { max_tokens: providerOptions.maxTokens } : {}),
      ...(responseConstraint
        ? { response_format: buildResponseFormat(responseConstraint, providerOptions) }
        : {}),
    };
  }

  async function executeFetch(
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Response> {
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    const headers = await resolveRequestHeaders({
      base: { 'Content-Type': 'application/json' },
      headers: providerOptions.headers,
      apiKey: providerOptions.apiKey,
    });

    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      ...(providerOptions.credentials ? { credentials: providerOptions.credentials } : {}),
      ...(signal ? { signal } : {}),
    });

    await assertOkResponse(response);
    return response;
  }

  function streamText(
    input: AiPromptInput,
    promptOptions?: AiPromptOptions,
    responseConstraint?: object,
  ): AsyncIterable<string> {
    return {
      async *[Symbol.asyncIterator]() {
        ensureActive();
        const signal = promptOptions?.signal;
        const body = buildBody(input, true, responseConstraint);
        const response = await executeFetch(body, signal);

        if (signal?.aborted) {
          return;
        }

        let accumulated = '';
        if (!response.body) {
          const text = await response.text();
          if (signal?.aborted) {
            return;
          }
          const trimmed = text.trim();
          if (trimmed.length > 0) {
            let parsedText = trimmed;
            try {
              const parsed = JSON.parse(trimmed) as unknown;
              parsedText = extractOpenAiCompletionText(parsed) || trimmed;
            } catch {
              // Plain text fallback
            }
            accumulated = parsedText;
            yield parsedText;
          }
          history.commitTurn(input, accumulated);
          return;
        }

        for await (const rawEvent of parseSseStream(response.body, signal)) {
          if (signal?.aborted) {
            return;
          }
          let parsed: unknown;
          try {
            parsed = JSON.parse(rawEvent);
          } catch {
            continue;
          }
          const delta = extractOpenAiDeltaText(parsed);
          if (delta !== undefined && delta.length > 0) {
            accumulated += delta;
            yield delta;
          }
        }

        if (!signal?.aborted && !destroyed) {
          history.commitTurn(input, accumulated);
        }
      },
    };
  }

  return {
    async prompt(input: AiPromptInput, promptOptions?: AiPromptOptions): Promise<string> {
      ensureActive();
      const body = buildBody(input, false);
      const response = await executeFetch(body, promptOptions?.signal);
      const payload = (await response.json()) as unknown;
      const text = extractOpenAiCompletionText(payload);
      if (!promptOptions?.signal?.aborted && !destroyed) {
        history.commitTurn(input, text);
      }
      return text;
    },

    promptStreaming(input: AiPromptInput, promptOptions?: AiPromptOptions): AsyncIterable<string> {
      return streamText(input, promptOptions);
    },

    async promptStructured<T>(
      input: AiPromptInput,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): Promise<T> {
      ensureActive();
      const body = buildBody(input, false, responseConstraint);
      const response = await executeFetch(body, promptOptions?.signal);
      const payload = (await response.json()) as unknown;
      const raw = extractOpenAiCompletionText(payload);
      const parsed = JSON.parse(raw) as T;
      if (!promptOptions?.signal?.aborted && !destroyed) {
        history.commitTurn(input, raw);
      }
      return parsed;
    },

    promptStructuredStreaming<T>(
      input: AiPromptInput,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): AsyncIterable<DeepPartial<T>> {
      return createStructuredStreamingIterable<T>(
        () => streamText(input, promptOptions, responseConstraint),
        promptOptions?.signal,
      );
    },

    async append(input: AiPromptInput, promptOptions?: AiPromptOptions): Promise<void> {
      ensureActive();
      if (promptOptions?.signal?.aborted) {
        throw createAbortError(promptOptions.signal);
      }
      history.append(input);
    },

    async clone(promptOptions?: AiPromptOptions): Promise<AiSession> {
      ensureActive();
      if (promptOptions?.signal?.aborted) {
        throw createAbortError(promptOptions.signal);
      }
      return createOpenAiSession(providerOptions, sessionOptions, fetchFn, history.clone());
    },

    destroy(): void {
      destroyed = true;
      history.clear();
    },
  };
}

/**
 * Creates a zero-dependency `AiProvider` adapter for OpenAI-compatible Chat Completions APIs
 * (OpenAI, Ollama `/v1`, LM Studio, OpenRouter, vLLM, etc.) using standard Web `fetch` and
 * `ReadableStream` Server-Sent Events parsing.
 *
 * Security warning: Never embed secret cloud API keys in client-side Angular bundles.
 * For production browser applications, route requests through your own backend proxy with
 * `createHttpProxyProvider()`.
 */
export function createOpenAiCompatibleProvider(
  options: OpenAiCompatibleProviderOptions,
): AiProvider {
  if (!options.model || options.model.trim().length === 0) {
    throw new Error('createOpenAiCompatibleProvider: "model" must be a non-empty string.');
  }

  return {
    kind: 'fallback',

    async availability(): Promise<AiAvailability> {
      if (isServerPlatform(options.platformId)) {
        return 'unavailable';
      }
      if (!resolveFetch(options.fetch)) {
        return 'unavailable';
      }
      if (options.availability) {
        return options.availability();
      }
      return 'available';
    },

    async createSession(sessionOptions: AiSessionOptions): Promise<AiSession> {
      if (isServerPlatform(options.platformId)) {
        throw new Error('OpenAI-compatible AI provider is unavailable on the server platform.');
      }
      if (sessionOptions.signal?.aborted) {
        throw createAbortError(sessionOptions.signal);
      }
      const fetchFn = resolveFetch(options.fetch);
      if (!fetchFn) {
        throw new Error('Fetch API is unavailable in the current environment.');
      }

      const history = createAiSessionHistory({
        systemPrompt: sessionOptions.systemPrompt,
        initialPrompts: sessionOptions.initialPrompts,
      });

      return createOpenAiSession(options, sessionOptions, fetchFn, history);
    },
  };
}
