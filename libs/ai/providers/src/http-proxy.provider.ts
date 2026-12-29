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
import type {
  AiHttpStreamFormat,
  AiSessionHistory,
  HttpProxyProviderOptions,
  HttpProxyRequestContext,
} from './providers.types';
import { createAiSessionHistory } from './session-history';
import { parseNdjsonStream, parseSseStream, parseTextStream } from './stream-parsers';

function extractDefaultProxyText(payload: unknown): string | undefined {
  if (typeof payload === 'string') {
    return payload;
  }
  if (!payload || typeof payload !== 'object') {
    return undefined;
  }

  const record = payload as Record<string, unknown>;
  for (const key of ['delta', 'content', 'text', 'token'] as const) {
    if (typeof record[key] === 'string') {
      return record[key];
    }
  }

  const message = record['message'];
  if (message && typeof message === 'object') {
    const msgContent = (message as Record<string, unknown>)['content'];
    if (typeof msgContent === 'string') {
      return msgContent;
    }
  }

  const choices = record['choices'];
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as Record<string, unknown> | undefined;
    const delta = first?.['delta'] as Record<string, unknown> | undefined;
    if (typeof delta?.['content'] === 'string') {
      return delta['content'];
    }
    const choiceMsg = first?.['message'] as Record<string, unknown> | undefined;
    if (typeof choiceMsg?.['content'] === 'string') {
      return choiceMsg['content'];
    }
  }

  return undefined;
}

function resolveStreamFormat(
  configured: AiHttpStreamFormat,
  response: Response,
): 'sse' | 'ndjson' | 'json' | 'text' {
  if (configured !== 'auto') {
    return configured;
  }

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (contentType.includes('text/event-stream')) {
    return 'sse';
  }
  if (
    contentType.includes('application/x-ndjson') ||
    contentType.includes('application/ndjson') ||
    contentType.includes('application/jsonl')
  ) {
    return 'ndjson';
  }
  if (contentType.includes('application/json')) {
    return 'json';
  }
  return 'text';
}

function extractChunkText(
  rawChunk: string,
  customExtractor?: (payload: unknown) => string | undefined,
): string | undefined {
  try {
    const parsed = JSON.parse(rawChunk) as unknown;
    const extracted = customExtractor ? customExtractor(parsed) : extractDefaultProxyText(parsed);
    if (extracted !== undefined) {
      return extracted;
    }
    return undefined;
  } catch {
    return rawChunk;
  }
}

function createAbortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) {
    return signal.reason;
  }
  return new DOMException('The operation was aborted.', 'AbortError');
}

function createHttpProxySession(
  providerOptions: HttpProxyProviderOptions,
  sessionOptions: AiSessionOptions,
  fetchFn: typeof fetch,
  history: AiSessionHistory,
): AiSession {
  const method = providerOptions.method ?? 'POST';
  const configuredFormat = providerOptions.streamFormat ?? 'auto';
  const sampling =
    sessionOptions.samplingMode !== undefined
      ? mapSamplingMode(sessionOptions.samplingMode)
      : undefined;

  let destroyed = false;

  function ensureActive(): void {
    if (destroyed) {
      throw new Error('HTTP proxy AI session has been destroyed.');
    }
  }

  async function buildBody(
    input: AiPromptInput,
    stream: boolean,
    responseConstraint?: object,
  ): Promise<unknown> {
    const messages = history.buildRequestMessages(input);
    const context: HttpProxyRequestContext = {
      messages,
      ...(sessionOptions.systemPrompt ? { systemPrompt: sessionOptions.systemPrompt } : {}),
      ...(sessionOptions.samplingMode !== undefined
        ? { samplingMode: sessionOptions.samplingMode }
        : {}),
      ...(sampling ? { sampling } : {}),
      ...(responseConstraint ? { responseConstraint } : {}),
      stream,
      sessionOptions,
    };

    if (providerOptions.mapRequest) {
      return providerOptions.mapRequest(context);
    }

    return {
      messages: serializePromptMessages(messages),
      stream,
      ...(sessionOptions.systemPrompt ? { systemPrompt: sessionOptions.systemPrompt } : {}),
      ...(sessionOptions.samplingMode !== undefined
        ? { samplingMode: sessionOptions.samplingMode }
        : {}),
      ...(responseConstraint ? { responseConstraint } : {}),
    };
  }

  async function executeFetch(body: unknown, signal?: AbortSignal): Promise<Response> {
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    const headers = await resolveRequestHeaders({
      base: { 'Content-Type': 'application/json' },
      headers: providerOptions.headers,
      getAuthHeaders: providerOptions.getAuthHeaders,
    });

    const response = await fetchFn(providerOptions.endpoint, {
      method,
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
      ...(providerOptions.credentials ? { credentials: providerOptions.credentials } : {}),
      ...(signal ? { signal } : {}),
    });

    await assertOkResponse(response);
    return response;
  }

  async function readNonStreamingResponse(
    response: Response,
    hasResponseConstraint: boolean,
  ): Promise<string> {
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    const rawText = await response.text();

    if (contentType.includes('application/json')) {
      try {
        const parsed = JSON.parse(rawText) as unknown;
        const extracted = providerOptions.extractText
          ? providerOptions.extractText(parsed)
          : extractDefaultProxyText(parsed);
        if (extracted !== undefined) {
          return extracted;
        }
        if (hasResponseConstraint) {
          return rawText;
        }
      } catch {
        return rawText;
      }
    }

    return rawText;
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
        const body = await buildBody(input, true, responseConstraint);
        const response = await executeFetch(body, signal);

        if (signal?.aborted) {
          return;
        }

        const format = resolveStreamFormat(configuredFormat, response);
        if (format === 'json' || !response.body) {
          const text = await readNonStreamingResponse(response, Boolean(responseConstraint));
          if (signal?.aborted) {
            return;
          }
          if (text.length > 0) {
            yield text;
          }
          if (!destroyed) {
            history.commitTurn(input, text);
          }
          return;
        }

        let accumulated = '';
        if (format === 'sse') {
          for await (const rawEvent of parseSseStream(response.body, signal)) {
            if (signal?.aborted) {
              return;
            }
            const chunk = extractChunkText(rawEvent, providerOptions.extractText);
            if (chunk !== undefined && chunk.length > 0) {
              accumulated += chunk;
              yield chunk;
            }
          }
        } else if (format === 'ndjson') {
          for await (const rawLine of parseNdjsonStream(response.body, signal)) {
            if (signal?.aborted) {
              return;
            }
            const chunk = extractChunkText(rawLine, providerOptions.extractText);
            if (chunk !== undefined && chunk.length > 0) {
              accumulated += chunk;
              yield chunk;
            }
          }
        } else {
          for await (const chunk of parseTextStream(response.body, signal)) {
            if (signal?.aborted) {
              return;
            }
            accumulated += chunk;
            yield chunk;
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
      const body = await buildBody(input, false);
      const response = await executeFetch(body, promptOptions?.signal);
      const text = await readNonStreamingResponse(response, false);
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
      const body = await buildBody(input, false, responseConstraint);
      const response = await executeFetch(body, promptOptions?.signal);
      const raw = await readNonStreamingResponse(response, true);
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
      return createHttpProxySession(providerOptions, sessionOptions, fetchFn, history.clone());
    },

    destroy(): void {
      destroyed = true;
      history.clear();
    },
  };
}

/**
 * Creates a zero-dependency `AiProvider` adapter for calling your own backend AI proxy
 * endpoint with custom headers, async auth header resolvers, request body mappers,
 * per-session conversation history, and SSE, NDJSON, or plain-text streaming.
 *
 * Recommended for production browser applications so secret LLM API keys remain on the server.
 */
export function createHttpProxyProvider(options: HttpProxyProviderOptions): AiProvider {
  if (!options.endpoint || options.endpoint.trim().length === 0) {
    throw new Error('createHttpProxyProvider: "endpoint" must be a non-empty string.');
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
        throw new Error('HTTP proxy AI provider is unavailable on the server platform.');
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

      return createHttpProxySession(options, sessionOptions, fetchFn, history);
    },
  };
}
