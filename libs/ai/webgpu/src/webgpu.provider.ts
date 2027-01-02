import {
  type AiAvailability,
  type AiAvailabilityOptions,
  type AiCumulativeUsage,
  type AiFinishReason,
  type AiPromptInput,
  type AiPromptMessage,
  type AiPromptOptions,
  type AiProvider,
  type AiSamplingMode,
  type AiSession,
  type AiSessionOptions,
  type AiTurnUsage,
  type DeepPartial,
  createPartialJsonStreamParser,
  parsePartialJson,
  resolveJsonSchemaConstraint,
  validateAiSchema,
} from '@angular-helpers/ai';
import type {
  TransformersModuleLike,
  TransformersProgressInfo,
  TransformersTextGenerationPipelineLike,
  WebGpuNavigatorLike,
  WebGpuProviderConfig,
  WebLlmChatMessage,
  WebLlmCompletionChunk,
  WebLlmEngineLike,
  WebLlmModuleLike,
} from './webgpu.types';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function createAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }
  const message =
    typeof signal?.reason === 'string' && signal.reason.length > 0
      ? signal.reason
      : 'The WebGPU operation was aborted.';
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function resolveNavigator(config: WebGpuProviderConfig): WebGpuNavigatorLike | null {
  if (config.navigator !== undefined) {
    return config.navigator;
  }
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }
  return navigator as unknown as WebGpuNavigatorLike;
}

function promptInputToMessages(input: AiPromptInput): WebLlmChatMessage[] {
  if (typeof input === 'string') {
    return [{ role: 'user', content: input }];
  }
  const list = Array.isArray(input)
    ? (input as readonly AiPromptMessage[])
    : [input as AiPromptMessage];
  return list.map((msg) => ({
    role: msg.role,
    content:
      typeof msg.content === 'string'
        ? msg.content
        : msg.content
            .filter((part) => part.type === 'text')
            .map((part) => part.value)
            .join('\n'),
  }));
}

function buildInitialHistory(
  systemPrompt?: string,
  initialPrompts?: readonly AiPromptMessage[],
): WebLlmChatMessage[] {
  const history: WebLlmChatMessage[] = [];
  if (systemPrompt && systemPrompt.trim().length > 0) {
    history.push({ role: 'system', content: systemPrompt });
  }
  if (initialPrompts && initialPrompts.length > 0) {
    history.push(...promptInputToMessages(initialPrompts));
  }
  return history;
}

function resolveTemperature(mode?: AiSamplingMode): number | undefined {
  if (mode === undefined) {
    return undefined;
  }
  if (typeof mode === 'object') {
    if (mode.mode === 'greedy') {
      return 0;
    }
    return typeof mode.temperature === 'number' ? mode.temperature : undefined;
  }
  switch (mode) {
    case 'most-predictable':
    case 'greedy':
      return 0;
    case 'predictable':
      return 0.2;
    case 'slightly-predictable':
      return 0.45;
    case 'balanced':
    case 'default':
      return 0.7;
    case 'slightly-creative':
      return 0.9;
    case 'creative':
      return 1.1;
    case 'most-creative':
      return 1.3;
    default:
      return undefined;
  }
}

function mapFinishReason(raw: unknown): AiFinishReason | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  switch (raw) {
    case 'stop':
      return 'stop';
    case 'length':
      return 'length';
    case 'content_filter':
      return 'content-filter';
    default:
      return 'other';
  }
}

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Symbol.asyncIterator in value &&
    typeof (value as AsyncIterable<T>)[Symbol.asyncIterator] === 'function'
  );
}

function extractTransformersText(result: unknown): string {
  if (typeof result === 'string') {
    return result;
  }
  if (Array.isArray(result) && result.length > 0) {
    const first = result[0] as Record<string, unknown> | undefined;
    const generated = first?.['generated_text'];
    if (typeof generated === 'string') {
      return generated;
    }
    if (Array.isArray(generated) && generated.length > 0) {
      const last = generated[generated.length - 1] as Record<string, unknown> | undefined;
      if (typeof last?.['content'] === 'string') {
        return last['content'];
      }
    }
  }
  if (typeof result === 'object' && result !== null) {
    const rec = result as Record<string, unknown>;
    if (typeof rec['generated_text'] === 'string') {
      return rec['generated_text'];
    }
    if (typeof rec['text'] === 'string') {
      return rec['text'];
    }
  }
  return '';
}

async function dynamicImportOptionalPeer(specifier: string): Promise<unknown> {
  try {
    return await import(/* @vite-ignore */ specifier);
  } catch (err) {
    throw new Error(
      `Failed to load optional peer dependency "${specifier}" for @angular-helpers/ai/webgpu. Install "${specifier}" in your application to enable this runtime.`,
      { cause: err },
    );
  }
}

interface LoadedWebGpuRuntime {
  readonly kind: 'webllm' | 'transformers';
  readonly engine?: WebLlmEngineLike;
  readonly pipeline?: TransformersTextGenerationPipelineLike;
}

function createWebGpuSession(
  loaded: LoadedWebGpuRuntime,
  config: WebGpuProviderConfig,
  sessionOptions: AiSessionOptions,
  initialHistory: WebLlmChatMessage[],
): AiSession {
  const history = [...initialHistory];
  let destroyed = false;
  let currentInputTokens: number | undefined;
  let currentOutputTokens: number | undefined;
  let currentTotalTokens: number | undefined;
  let currentFinishReason: AiFinishReason | undefined;
  let lastTurnUsage: AiTurnUsage | undefined;
  let cumulativeInputTokens = 0;
  let cumulativeOutputTokens = 0;
  let cumulativeTotalTokens = 0;
  let cumulativeTurnCount = 0;
  let cumulativeUsage: AiCumulativeUsage | undefined;

  const ensureAlive = (): void => {
    if (destroyed) {
      throw new Error('WebGPU AI session has been destroyed.');
    }
  };

  const recordTurn = (startMs: number, firstTokenMs: number | undefined): void => {
    const durationMs = Math.max(0, nowMs() - startMs);
    lastTurnUsage = {
      ...(currentInputTokens !== undefined ? { inputTokens: currentInputTokens } : {}),
      ...(currentOutputTokens !== undefined ? { outputTokens: currentOutputTokens } : {}),
      ...(currentTotalTokens !== undefined ? { totalTokens: currentTotalTokens } : {}),
      durationMs,
      ...(firstTokenMs !== undefined ? { timeToFirstTokenMs: firstTokenMs } : {}),
    };
    cumulativeInputTokens += currentInputTokens ?? 0;
    cumulativeOutputTokens += currentOutputTokens ?? 0;
    cumulativeTotalTokens += currentTotalTokens ?? 0;
    cumulativeTurnCount += 1;
    cumulativeUsage = {
      inputTokens: cumulativeInputTokens,
      outputTokens: cumulativeOutputTokens,
      totalTokens: cumulativeTotalTokens,
      turnCount: cumulativeTurnCount,
    };
  };

  async function* runTurn(
    input: AiPromptInput,
    promptOptions: AiPromptOptions | undefined,
    stream: boolean,
    responseConstraint?: object,
  ): AsyncIterable<string> {
    ensureAlive();
    const signal = promptOptions?.signal;
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    const incoming = promptInputToMessages(input);
    const requestMessages: WebLlmChatMessage[] = [...history, ...incoming];
    const resolvedSchema = responseConstraint
      ? resolveJsonSchemaConstraint(responseConstraint)
      : undefined;

    if (resolvedSchema && loaded.kind === 'transformers') {
      requestMessages.push({
        role: 'system',
        content: `Respond ONLY with valid JSON conforming to this schema: ${JSON.stringify(resolvedSchema)}`,
      });
    }

    currentInputTokens = undefined;
    currentOutputTokens = undefined;
    currentTotalTokens = undefined;
    currentFinishReason = undefined;

    const turnStartMs = nowMs();
    let firstTokenMs: number | undefined;
    let accumulated = '';

    const onAbort = (): void => {
      loaded.engine?.interruptGenerate?.();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      if (loaded.kind === 'webllm' && loaded.engine) {
        const temperature = resolveTemperature(sessionOptions.samplingMode);
        const req: Record<string, unknown> = {
          messages: requestMessages,
          stream,
          ...(stream ? { stream_options: { include_usage: true } } : {}),
          ...(temperature !== undefined ? { temperature } : {}),
          ...(resolvedSchema
            ? {
                response_format: {
                  type: 'json_object',
                  schema: JSON.stringify(resolvedSchema),
                },
              }
            : {}),
        };

        const response = await loaded.engine.chat.completions.create(req);

        if (isAsyncIterable<WebLlmCompletionChunk>(response)) {
          for await (const chunk of response) {
            if (signal?.aborted) {
              return;
            }
            const choice = chunk.choices?.[0];
            const deltaText = choice?.delta?.content ?? choice?.message?.content ?? '';
            if (choice?.finish_reason) {
              currentFinishReason = mapFinishReason(choice.finish_reason);
            }
            if (chunk.usage) {
              currentInputTokens = chunk.usage.prompt_tokens;
              currentOutputTokens = chunk.usage.completion_tokens;
              currentTotalTokens =
                chunk.usage.total_tokens ??
                (chunk.usage.prompt_tokens ?? 0) + (chunk.usage.completion_tokens ?? 0);
            }
            if (typeof deltaText === 'string' && deltaText.length > 0) {
              if (firstTokenMs === undefined) {
                firstTokenMs = Math.max(0, nowMs() - turnStartMs);
              }
              accumulated += deltaText;
              yield deltaText;
            }
          }
        } else {
          if (signal?.aborted) {
            return;
          }
          const choice = response.choices?.[0];
          const text = choice?.message?.content ?? choice?.delta?.content ?? '';
          if (choice?.finish_reason) {
            currentFinishReason = mapFinishReason(choice.finish_reason);
          }
          if (response.usage) {
            currentInputTokens = response.usage.prompt_tokens;
            currentOutputTokens = response.usage.completion_tokens;
            currentTotalTokens =
              response.usage.total_tokens ??
              (response.usage.prompt_tokens ?? 0) + (response.usage.completion_tokens ?? 0);
          }
          if (typeof text === 'string' && text.length > 0) {
            firstTokenMs = Math.max(0, nowMs() - turnStartMs);
            accumulated += text;
            yield text;
          }
        }
      } else if (loaded.pipeline) {
        const temperature = resolveTemperature(sessionOptions.samplingMode);
        const genOptions: Record<string, unknown> = {
          max_new_tokens: config.maxNewTokens ?? 512,
          ...(temperature !== undefined ? { temperature, do_sample: temperature > 0 } : {}),
          ...(signal ? { signal } : {}),
        };

        const rawOutput = await loaded.pipeline(requestMessages, genOptions);
        if (isAsyncIterable<string>(rawOutput)) {
          for await (const piece of rawOutput) {
            if (signal?.aborted) {
              return;
            }
            if (typeof piece === 'string' && piece.length > 0) {
              if (firstTokenMs === undefined) {
                firstTokenMs = Math.max(0, nowMs() - turnStartMs);
              }
              accumulated += piece;
              yield piece;
            }
          }
        } else {
          if (signal?.aborted) {
            return;
          }
          const text = extractTransformersText(rawOutput);
          if (text.length > 0) {
            firstTokenMs = Math.max(0, nowMs() - turnStartMs);
            accumulated += text;
            yield text;
          }
        }
        currentFinishReason = 'stop';
      }

      if (!signal?.aborted) {
        recordTurn(turnStartMs, firstTokenMs);
        history.push(...incoming, { role: 'assistant', content: accumulated });
      }
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    get contextUsage() {
      return currentTotalTokens;
    },
    get contextWindow() {
      return config.contextWindow;
    },
    get lastTurnUsage() {
      return lastTurnUsage;
    },
    get cumulativeUsage() {
      return cumulativeUsage;
    },
    get inputTokens() {
      return currentInputTokens;
    },
    get outputTokens() {
      return currentOutputTokens;
    },
    get totalTokens() {
      return currentTotalTokens;
    },
    get finishReason() {
      return currentFinishReason;
    },
    async prompt(input: AiPromptInput, options?: AiPromptOptions): Promise<string> {
      let result = '';
      for await (const chunk of runTurn(input, options, false)) {
        result += chunk;
      }
      return result;
    },
    promptStreaming(input: AiPromptInput, options?: AiPromptOptions): AsyncIterable<string> {
      return runTurn(input, options, true);
    },
    async promptStructured<T>(
      input: AiPromptInput,
      responseConstraint: object,
      options?: AiPromptOptions,
    ): Promise<T> {
      let raw = '';
      for await (const chunk of runTurn(input, options, false, responseConstraint)) {
        raw += chunk;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        const partial = parsePartialJson<T>(raw);
        if (partial === undefined) {
          throw new Error('WebGPU provider returned invalid JSON for structured prompt.');
        }
        parsed = partial;
      }
      return validateAiSchema<T>(responseConstraint, parsed);
    },
    async *promptStructuredStreaming<T>(
      input: AiPromptInput,
      responseConstraint: object,
      options?: AiPromptOptions,
    ): AsyncIterable<DeepPartial<T>> {
      const parser = createPartialJsonStreamParser<DeepPartial<T>>();
      let lastSnapshot: DeepPartial<T> | undefined;
      for await (const chunk of runTurn(input, options, true, responseConstraint)) {
        const nextSnapshot = parser.push(chunk);
        if (nextSnapshot !== undefined && nextSnapshot !== lastSnapshot) {
          lastSnapshot = nextSnapshot;
          yield nextSnapshot;
        }
      }
    },
    async append(input: AiPromptInput): Promise<void> {
      ensureAlive();
      history.push(...promptInputToMessages(input));
    },
    async clone(): Promise<AiSession> {
      ensureAlive();
      return createWebGpuSession(loaded, config, sessionOptions, history);
    },
    destroy(): void {
      destroyed = true;
    },
  };
}

/**
 * Creates a tree-shakeable, SSR-safe `AiProvider` backed by local WebGPU inference
 * (`@mlc-ai/web-llm` or `@huggingface/transformers`).
 *
 * Enables cross-browser zero-server local inference on Firefox, Safari, and Chrome
 * whenever WebGPU (`navigator.gpu`) is available. Optional peer runtimes are loaded
 * dynamically on demand so standard installs incur zero bundle bloat.
 */
export function createWebGpuProvider(config: WebGpuProviderConfig): AiProvider {
  const runtime = config.runtime ?? 'webllm';
  const id = config.id ?? 'webgpu';
  const kind = config.kind ?? 'fallback';

  let cachedRuntime: LoadedWebGpuRuntime | null = config.engine
    ? { kind: 'webllm', engine: config.engine }
    : config.pipeline
      ? { kind: 'transformers', pipeline: config.pipeline }
      : null;
  let pendingLoad: Promise<LoadedWebGpuRuntime> | null = null;
  const progressListeners = new Set<(percent: number) => void>();

  const emitProgress = (percent: number): void => {
    const clamped = clampPercent(percent);
    for (const listener of progressListeners) {
      listener(clamped);
    }
  };

  async function isWebGpuSupported(signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) {
      return false;
    }
    const nav = resolveNavigator(config);
    const gpu = nav?.gpu;
    if (!gpu || typeof gpu.requestAdapter !== 'function') {
      return false;
    }
    if (config.checkAdapter === false) {
      return true;
    }
    try {
      const adapter = await gpu.requestAdapter();
      return adapter !== null && adapter !== undefined;
    } catch {
      return false;
    }
  }

  async function loadRuntimeInstance(
    signal?: AbortSignal,
    onDownloadProgress?: (percent: number) => void,
  ): Promise<LoadedWebGpuRuntime> {
    if (cachedRuntime) {
      onDownloadProgress?.(100);
      return cachedRuntime;
    }

    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    if (onDownloadProgress) {
      progressListeners.add(onDownloadProgress);
    }

    if (!pendingLoad) {
      pendingLoad = (async (): Promise<LoadedWebGpuRuntime> => {
        if (runtime === 'webllm') {
          const mod = (
            config.loadRuntime
              ? await config.loadRuntime()
              : await dynamicImportOptionalPeer('@mlc-ai/web-llm')
          ) as WebLlmModuleLike;

          if (typeof mod?.CreateMLCEngine !== 'function') {
            throw new Error('Invalid @mlc-ai/web-llm runtime: expected CreateMLCEngine() export.');
          }

          const engine = await mod.CreateMLCEngine(config.model, {
            initProgressCallback: (report) => {
              if (typeof report?.progress === 'number') {
                emitProgress(report.progress * 100);
              }
            },
          });
          emitProgress(100);
          return { kind: 'webllm', engine };
        }

        const mod = (
          config.loadRuntime
            ? await config.loadRuntime()
            : await dynamicImportOptionalPeer('@huggingface/transformers')
        ) as TransformersModuleLike;

        if (typeof mod?.pipeline !== 'function') {
          throw new Error('Invalid @huggingface/transformers runtime: expected pipeline() export.');
        }

        const pipe = await mod.pipeline('text-generation', config.model, {
          device: config.device ?? 'webgpu',
          ...(config.dtype !== undefined ? { dtype: config.dtype } : {}),
          progress_callback: (info: TransformersProgressInfo) => {
            if (typeof info?.progress === 'number') {
              emitProgress(info.progress);
            } else if (
              typeof info?.loaded === 'number' &&
              typeof info?.total === 'number' &&
              info.total > 0
            ) {
              emitProgress((info.loaded / info.total) * 100);
            }
          },
        });
        emitProgress(100);
        return { kind: 'transformers', pipeline: pipe };
      })();

      pendingLoad.then(
        (resolved) => {
          cachedRuntime = resolved;
          pendingLoad = null;
        },
        () => {
          pendingLoad = null;
        },
      );
    }

    try {
      const loaded = await pendingLoad;
      if (signal?.aborted) {
        throw createAbortError(signal);
      }
      return loaded;
    } finally {
      if (onDownloadProgress) {
        progressListeners.delete(onDownloadProgress);
      }
    }
  }

  return {
    kind,
    id,
    model: config.model,

    async availability(options?: AiAvailabilityOptions): Promise<AiAvailability> {
      if (options?.expectedInputs?.length) {
        for (const expected of options.expectedInputs) {
          if (expected.type !== 'text') {
            return 'unavailable';
          }
        }
      }

      const supported = await isWebGpuSupported(options?.signal);
      if (!supported) {
        return 'unavailable';
      }

      if (cachedRuntime) {
        return 'available';
      }
      if (pendingLoad) {
        return 'downloading';
      }
      return 'downloadable';
    },

    async createSession(
      options: AiSessionOptions = {},
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSession> {
      if (options.signal?.aborted) {
        throw createAbortError(options.signal);
      }

      const supported = await isWebGpuSupported(options.signal);
      if (!supported) {
        throw new Error('WebGPU (navigator.gpu) is unavailable in the current environment.');
      }

      const loaded = await loadRuntimeInstance(options.signal, onDownloadProgress);
      const history = buildInitialHistory(options.systemPrompt, options.initialPrompts);
      return createWebGpuSession(loaded, config, options, history);
    },
  };
}
