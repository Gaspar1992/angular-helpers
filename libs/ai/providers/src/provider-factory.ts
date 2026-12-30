import {
  createPartialJsonStreamParser,
  parsePartialJson,
  type AiAvailability,
  type AiPromptInput,
  type AiPromptOptions,
  type AiProvider,
  type AiSession,
  type AiSessionOptions,
  type DeepPartial,
} from '@angular-helpers/ai';
import { executeWireFetch } from './http-utils';
import type {
  AiBaseHttpProviderConfig,
  AiWireDriver,
  AiWireRequestContext,
} from './providers.types';
import { createAiSessionHistory, type AiSessionHistory } from './session-history';
import { parseWireStream } from './stream-parsers';

/**
 * Identity helper providing strict generic inference when defining custom `AiWireDriver` implementations.
 */
export function defineAiProviderDriver<TConfig>(
  driver: AiWireDriver<TConfig>,
): AiWireDriver<TConfig> {
  return driver;
}

function createDriverSession<TConfig extends AiBaseHttpProviderConfig>(
  driver: AiWireDriver<TConfig>,
  config: TConfig,
  sessionOptions: AiSessionOptions,
  history: AiSessionHistory,
): AiSession {
  const effectiveConfig: TConfig =
    typeof sessionOptions.model === 'string' && sessionOptions.model.trim().length > 0
      ? { ...config, model: sessionOptions.model }
      : config;

  let destroyed = false;
  let currentContextUsage: number | undefined;
  let currentContextWindow: number | undefined = effectiveConfig.contextWindow;

  const ensureAlive = (): void => {
    if (destroyed) {
      throw new Error(`AI session (${driver.id}) has been destroyed.`);
    }
  };

  async function* executeStream(
    input: AiPromptInput,
    promptOptions: AiPromptOptions | undefined,
    stream: boolean,
    responseConstraint?: object,
  ): AsyncIterable<string> {
    ensureAlive();
    const ctx: AiWireRequestContext<TConfig> = {
      config: effectiveConfig,
      messages: history.getMessages(input),
      options: sessionOptions,
      promptOptions,
      ...(responseConstraint ? { responseConstraint } : {}),
      stream,
    };

    const request = await driver.buildRequest(ctx);
    const response = await executeWireFetch(request, effectiveConfig, promptOptions?.signal);
    const format = stream ? driver.streamFormat : 'json';

    let accumulated = '';
    let turnInputTokens = 0;
    let turnOutputTokens = 0;
    for await (const frame of parseWireStream(response, format, promptOptions?.signal)) {
      if (promptOptions?.signal?.aborted) {
        return;
      }
      const parsed = driver.parseFrame(frame, effectiveConfig);
      if (!parsed) {
        continue;
      }
      if (parsed.usage) {
        const { contextUsage, contextWindow, inputTokens, outputTokens } = parsed.usage;
        const hasInputTokens = typeof inputTokens === 'number';
        const hasOutputTokens = typeof outputTokens === 'number';
        if (hasInputTokens) {
          turnInputTokens = inputTokens;
        }
        if (hasOutputTokens) {
          turnOutputTokens = outputTokens;
        }
        if (typeof contextUsage === 'number') {
          currentContextUsage = contextUsage;
        } else if (hasInputTokens || hasOutputTokens) {
          currentContextUsage = turnInputTokens + turnOutputTokens;
        }
        if (typeof contextWindow === 'number') {
          currentContextWindow = contextWindow;
        }
      }
      if (parsed.text && parsed.text.length > 0) {
        accumulated += parsed.text;
        yield parsed.text;
      }
    }

    if (!promptOptions?.signal?.aborted) {
      history.commitTurn(input, accumulated);
    }
  }

  const prompt = async (input: AiPromptInput, options?: AiPromptOptions): Promise<string> => {
    let result = '';
    for await (const chunk of executeStream(input, options, false)) {
      result += chunk;
    }
    return result;
  };

  const promptStreaming = (
    input: AiPromptInput,
    options?: AiPromptOptions,
  ): AsyncIterable<string> => executeStream(input, options, true);

  const promptStructured = async <T>(
    input: AiPromptInput,
    schema: object,
    options?: AiPromptOptions,
  ): Promise<T> => {
    let raw = '';
    for await (const chunk of executeStream(input, options, false, schema)) {
      raw += chunk;
    }
    try {
      return JSON.parse(raw) as T;
    } catch {
      const partial = parsePartialJson<T>(raw);
      if (partial !== undefined) {
        return partial;
      }
      throw new Error(`AI provider (${driver.id}) returned invalid JSON for structured prompt.`);
    }
  };

  const promptStructuredStreaming = async function* <T>(
    input: AiPromptInput,
    schema: object,
    options?: AiPromptOptions,
  ): AsyncIterable<DeepPartial<T>> {
    const parser = createPartialJsonStreamParser<DeepPartial<T>>();
    let lastSnapshot: DeepPartial<T> | undefined;

    for await (const chunk of executeStream(input, options, true, schema)) {
      const nextSnapshot = parser.push(chunk);
      if (nextSnapshot !== undefined && nextSnapshot !== lastSnapshot) {
        lastSnapshot = nextSnapshot;
        yield nextSnapshot;
      }
    }
  };

  return {
    get contextUsage() {
      return currentContextUsage;
    },
    get contextWindow() {
      return currentContextWindow;
    },
    prompt,
    promptStreaming,
    promptStructured,
    promptStructuredStreaming,
    append: async (input: AiPromptInput): Promise<void> => {
      ensureAlive();
      history.append(input);
    },
    clone: async (): Promise<AiSession> => {
      ensureAlive();
      return createDriverSession(driver, config, sessionOptions, history.clone());
    },
    destroy: (): void => {
      destroyed = true;
    },
  };
}

/**
 * Abstract Factory turning any `AiWireDriver<TConfig>` and typed config into a full
 * `@angular-helpers/ai` `AiProvider` with multi-turn history, streaming, abort rollback,
 * partial JSON parsing, token usage tracking, and SSR safety.
 */
export function createAiProvider<TConfig extends AiBaseHttpProviderConfig>(
  driver: AiWireDriver<TConfig>,
  config: TConfig,
): AiProvider {
  return {
    kind: 'fallback',
    availability: async (): Promise<AiAvailability> => {
      if (!driver.checkAvailability) {
        return 'available';
      }
      try {
        return await driver.checkAvailability(config);
      } catch {
        return 'unavailable';
      }
    },
    createSession: async (options: AiSessionOptions = {}): Promise<AiSession> => {
      const history = createAiSessionHistory(options.systemPrompt, options.initialPrompts);
      return createDriverSession(driver, config, options, history);
    },
  };
}
