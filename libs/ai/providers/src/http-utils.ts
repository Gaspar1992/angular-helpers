import { isPlatformBrowser } from '@angular/common';
import {
  createPartialJsonStreamParser,
  normalizeAiSamplingMode,
  promptInputToText,
  type AiPromptMessage,
  type AiSamplingMode,
  type AiSamplingPreset,
  type DeepPartial,
} from '@angular-helpers/ai';
import type { AiHeadersProvider, AiNormalizedSampling } from './providers.types';

/**
 * Error thrown by HTTP-backed `AiProvider` adapters when the remote endpoint responds
 * with a non-2xx HTTP status code.
 */
export class AiProviderHttpError extends Error {
  readonly status: number;
  readonly statusText: string;
  readonly body: string;

  constructor(status: number, statusText: string, body: string, message?: string) {
    super(
      message ??
        `AI provider request failed with HTTP ${status}${statusText ? ` ${statusText}` : ''}${body ? `: ${body.slice(0, 200)}` : ''}`,
    );
    this.name = 'AiProviderHttpError';
    this.status = status;
    this.statusText = statusText;
    this.body = body;
  }
}

const PRESET_TEMPERATURES: Readonly<Record<AiSamplingPreset, number>> = {
  'most-predictable': 0,
  predictable: 0.2,
  'slightly-predictable': 0.4,
  balanced: 0.7,
  'slightly-creative': 0.9,
  creative: 1.1,
  'most-creative': 1.4,
};

/**
 * Maps any W3C or legacy `AiSamplingMode` into a normalized preset plus optional
 * numeric `temperature` / `topP` parameters suitable for OpenAI-compatible and HTTP APIs.
 */
export function mapSamplingMode(mode: AiSamplingMode): AiNormalizedSampling {
  const preset = normalizeAiSamplingMode(mode);

  if (typeof mode !== 'string') {
    const hasTemp = typeof mode.temperature === 'number' && Number.isFinite(mode.temperature);
    const hasTopP = typeof mode.topP === 'number' && Number.isFinite(mode.topP);
    if (hasTemp || hasTopP) {
      return {
        preset,
        ...(hasTemp ? { temperature: mode.temperature } : {}),
        ...(hasTopP ? { topP: mode.topP } : {}),
      };
    }
    if (mode.mode === 'greedy') {
      return { preset, temperature: 0 };
    }
  }

  return {
    preset,
    temperature: PRESET_TEMPERATURES[preset],
  };
}

/**
 * Returns `true` when running on a server platform according to an Angular `PLATFORM_ID`.
 */
export function isServerPlatform(platformId?: object): boolean {
  return platformId !== undefined && !isPlatformBrowser(platformId);
}

/**
 * Safely resolves the `fetch` function without throwing when `globalThis.fetch` is unavailable.
 */
export function resolveFetch(customFetch?: typeof fetch): typeof fetch | null {
  if (typeof customFetch === 'function') {
    return customFetch;
  }
  if (typeof globalThis.fetch === 'function') {
    return globalThis.fetch.bind(globalThis);
  }
  return null;
}

/**
 * Resolves and merges static/async headers along with optional auth headers and bearer key.
 */
export async function resolveRequestHeaders(options: {
  readonly base?: Readonly<Record<string, string>>;
  readonly headers?: AiHeadersProvider;
  readonly getAuthHeaders?: () =>
    | Readonly<Record<string, string>>
    | Promise<Readonly<Record<string, string>>>;
  readonly apiKey?: string | (() => string | Promise<string>);
}): Promise<Record<string, string>> {
  const merged: Record<string, string> = { ...options.base };

  if (options.headers) {
    const resolved =
      typeof options.headers === 'function' ? await options.headers() : options.headers;
    Object.assign(merged, resolved);
  }

  if (options.getAuthHeaders) {
    const authHeaders = await options.getAuthHeaders();
    Object.assign(merged, authHeaders);
  }

  if (options.apiKey !== undefined) {
    const hasAuthHeader = Object.keys(merged).some((key) => key.toLowerCase() === 'authorization');
    if (!hasAuthHeader) {
      const token = typeof options.apiKey === 'function' ? await options.apiKey() : options.apiKey;
      if (token.trim().length > 0) {
        merged['Authorization'] = `Bearer ${token.trim()}`;
      }
    }
  }

  return merged;
}

/**
 * Converts `AiPromptMessage[]` into wire-safe `{ role, content }` objects.
 */
export function serializePromptMessages(
  messages: readonly AiPromptMessage[],
): readonly { readonly role: AiPromptMessage['role']; readonly content: string }[] {
  return messages.map((message) => ({
    role: message.role,
    content: typeof message.content === 'string' ? message.content : promptInputToText(message),
  }));
}

/**
 * Checks a `Response` for non-2xx status and throws a structured `AiProviderHttpError`.
 */
export async function assertOkResponse(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }

  let bodyText = '';
  try {
    bodyText = await response.text();
  } catch {
    bodyText = '';
  }

  throw new AiProviderHttpError(response.status, response.statusText, bodyText);
}

/**
 * Creates a progressive `DeepPartial<T>` async iterable over a text chunk stream using
 * `createPartialJsonStreamParser` and validates final JSON strictly via `JSON.parse`.
 */
export function createStructuredStreamingIterable<T>(
  streamText: () => AsyncIterable<string>,
  signal?: AbortSignal,
): AsyncIterable<DeepPartial<T>> {
  return {
    async *[Symbol.asyncIterator]() {
      const chunks: string[] = [];
      const parser = createPartialJsonStreamParser<DeepPartial<T>>();
      let lastYielded: DeepPartial<T> | undefined;
      let hasYielded = false;

      for await (const chunk of streamText()) {
        if (signal?.aborted) {
          return;
        }
        chunks.push(chunk);
        const partial = parser.push(chunk);
        if (partial !== undefined && (!hasYielded || !Object.is(partial, lastYielded))) {
          lastYielded = partial;
          hasYielded = true;
          yield partial;
        }
      }

      if (signal?.aborted) {
        return;
      }

      const trimmed = chunks.join('').trim();
      if (trimmed.length > 0) {
        const finalValue = JSON.parse(trimmed) as DeepPartial<T>;
        if (!hasYielded) {
          yield finalValue;
        }
      }
    },
  };
}
