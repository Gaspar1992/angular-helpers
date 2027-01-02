import { isPlatformBrowser } from '@angular/common';
import type {
  AiAvailability,
  AiAvailabilityOptions,
  AiCumulativeUsage,
  AiExpectedModality,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
  AiProvider,
  AiSamplingMode,
  AiSamplingPreset,
  AiSession,
  AiSessionOptions,
  AiTurnUsage,
  AnyAiToolDescriptor,
  DeepPartial,
} from '../models/ai.types';
import type { AiToolRegistry } from '../services/ai-tool-registry.service';
import { resolveJsonSchemaConstraint, validateAiSchema } from '@angular-helpers/ai/utils';
import { wrapValidatedToolExecutor } from '../utils/ai-tool-execution';
import { createPartialJsonStreamParser } from '../utils/parse-partial-json';

interface DownloadProgressEvent {
  readonly loaded?: number;
  readonly total?: number;
}

interface DownloadProgressMonitor {
  addEventListener(
    type: 'downloadprogress',
    listener: (event: DownloadProgressEvent) => void,
  ): void;
}

interface NativeLanguageModelTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: object;
  execute(args: unknown): unknown;
}

interface NativeLanguageModelSession {
  readonly contextUsage?: number;
  readonly contextWindow?: number;
  readonly inputUsage?: number;
  readonly inputQuota?: number;
  prompt(
    input: AiPromptInput,
    options?: { signal?: AbortSignal; responseConstraint?: object },
  ): Promise<string>;
  promptStreaming?(
    input: AiPromptInput,
    options?: { signal?: AbortSignal; responseConstraint?: object },
  ): AsyncIterable<string>;
  measureContextUsage?(input: AiPromptInput, options?: { signal?: AbortSignal }): Promise<number>;
  measureInputUsage?(input: AiPromptInput, options?: { signal?: AbortSignal }): Promise<number>;
  append?(input: AiPromptInput, options?: { signal?: AbortSignal }): Promise<void>;
  addEventListener?(type: 'contextoverflow', listener: () => void): void;
  removeEventListener?(type: 'contextoverflow', listener: () => void): void;
  clone?(options?: { signal?: AbortSignal }): Promise<NativeLanguageModelSession>;
  destroy?(): void;
}

interface NativeLanguageModelAvailabilityOptions {
  samplingMode?: AiSamplingPreset;
  expectedInputs?: readonly AiExpectedModality[];
  expectedOutputs?: readonly AiExpectedModality[];
}

interface NativeLanguageModelCreateOptions {
  systemPrompt?: string;
  initialPrompts?: readonly AiPromptMessage[];
  samplingMode?: AiSamplingPreset;
  expectedInputs?: readonly AiExpectedModality[];
  expectedOutputs?: readonly AiExpectedModality[];
  tools?: readonly NativeLanguageModelTool[];
  signal?: AbortSignal;
  monitor?: (monitor: DownloadProgressMonitor) => void;
}

interface NativeLanguageModelApi {
  availability?(options?: NativeLanguageModelAvailabilityOptions): Promise<string>;
  capabilities?(): Promise<{ available?: string }>;
  create(options: NativeLanguageModelCreateOptions): Promise<NativeLanguageModelSession>;
}

/**
 * Normalizes both modern Chrome Prompt API availability literals
 * (`'unavailable' | 'downloadable' | 'downloading' | 'available'`) and legacy literals
 * (`'no' | 'after-download' | 'readily'`) to `AiAvailability`.
 */
export function normalizeAiAvailability(raw: unknown): AiAvailability {
  switch (raw) {
    case 'available':
    case 'readily':
      return 'available';
    case 'downloadable':
    case 'after-download':
      return 'downloadable';
    case 'downloading':
      return 'downloading';
    case 'unavailable':
    case 'no':
    default:
      return 'unavailable';
  }
}

type NativeLanguageModelGeneration = 'modern' | 'legacy';

interface ResolvedNativeLanguageModel {
  readonly api: NativeLanguageModelApi;
  readonly generation: NativeLanguageModelGeneration;
}

function resolveNativeLanguageModel(platformId: object): ResolvedNativeLanguageModel | null {
  if (!isPlatformBrowser(platformId)) {
    return null;
  }

  const g = globalThis as unknown as {
    LanguageModel?: NativeLanguageModelApi;
    window?: { LanguageModel?: NativeLanguageModelApi };
    ai?: { languageModel?: NativeLanguageModelApi };
  };

  const modernApi = g.LanguageModel ?? g.window?.LanguageModel;
  if (modernApi) {
    return { api: modernApi, generation: 'modern' };
  }

  if (g.ai?.languageModel) {
    return { api: g.ai.languageModel, generation: 'legacy' };
  }

  return null;
}

const W3C_SAMPLING_PRESETS: ReadonlySet<AiSamplingPreset> = new Set<AiSamplingPreset>([
  'most-predictable',
  'predictable',
  'slightly-predictable',
  'balanced',
  'slightly-creative',
  'creative',
  'most-creative',
]);

/**
 * Normalizes both W3C `LanguageModelSamplingMode` presets and deprecated legacy
 * `AiSamplingMode` values (`'default'`, `'greedy'`, or `{ mode, topK, topP, temperature }`)
 * into a W3C `AiSamplingPreset` string before forwarding to `window.LanguageModel`.
 */
export function normalizeAiSamplingMode(mode: AiSamplingMode): AiSamplingPreset {
  if (typeof mode === 'string') {
    if (W3C_SAMPLING_PRESETS.has(mode as AiSamplingPreset)) {
      return mode as AiSamplingPreset;
    }
    if (mode === 'greedy') {
      return 'most-predictable';
    }
    return 'balanced';
  }

  if (mode.mode === 'greedy') {
    return 'most-predictable';
  }

  if (typeof mode.temperature === 'number' && Number.isFinite(mode.temperature)) {
    if (mode.temperature <= 0) {
      return 'most-predictable';
    }
    if (mode.temperature <= 0.3) {
      return 'predictable';
    }
    if (mode.temperature <= 0.55) {
      return 'slightly-predictable';
    }
    if (mode.temperature <= 0.85) {
      return 'balanced';
    }
    if (mode.temperature <= 1.05) {
      return 'slightly-creative';
    }
    if (mode.temperature <= 1.3) {
      return 'creative';
    }
    return 'most-creative';
  }

  if (typeof mode.topK === 'number' && Number.isFinite(mode.topK)) {
    if (mode.topK <= 1) {
      return 'most-predictable';
    }
    if (mode.topK <= 3) {
      return 'predictable';
    }
    if (mode.topK <= 8) {
      return 'slightly-predictable';
    }
    if (mode.topK <= 20) {
      return 'balanced';
    }
    if (mode.topK <= 40) {
      return 'slightly-creative';
    }
    if (mode.topK <= 80) {
      return 'creative';
    }
    return 'most-creative';
  }

  if (typeof mode.topP === 'number' && Number.isFinite(mode.topP)) {
    if (mode.topP <= 0.1) {
      return 'most-predictable';
    }
    if (mode.topP <= 0.35) {
      return 'predictable';
    }
    if (mode.topP <= 0.6) {
      return 'slightly-predictable';
    }
    if (mode.topP <= 0.8) {
      return 'balanced';
    }
    if (mode.topP <= 0.9) {
      return 'slightly-creative';
    }
    if (mode.topP <= 0.95) {
      return 'creative';
    }
    return 'most-creative';
  }

  return 'balanced';
}

function buildNativeAvailabilityOptions(
  options?: AiAvailabilityOptions,
): NativeLanguageModelAvailabilityOptions | undefined {
  if (!options) {
    return undefined;
  }

  const normalized: NativeLanguageModelAvailabilityOptions = {};

  if (options.samplingMode !== undefined) {
    normalized.samplingMode = normalizeAiSamplingMode(options.samplingMode);
  }
  if (options.expectedInputs !== undefined) {
    normalized.expectedInputs = options.expectedInputs;
  }
  if (options.expectedOutputs !== undefined) {
    normalized.expectedOutputs = options.expectedOutputs;
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function buildInitialPrompts(
  systemPrompt?: string,
  initialPrompts?: readonly AiPromptMessage[],
): readonly AiPromptMessage[] | undefined {
  const hasInitial = Boolean(initialPrompts && initialPrompts.length > 0);
  if (systemPrompt && hasInitial && initialPrompts) {
    const hasSystemMessage = initialPrompts[0]?.role === 'system';
    return hasSystemMessage
      ? initialPrompts
      : [{ role: 'system', content: systemPrompt }, ...initialPrompts];
  }
  if (hasInitial && initialPrompts) {
    return initialPrompts;
  }
  if (systemPrompt) {
    return [{ role: 'system', content: systemPrompt }];
  }
  return undefined;
}

function mapToolToNative(
  tool: AnyAiToolDescriptor,
  executor?: (args: unknown) => unknown,
): NativeLanguageModelTool {
  const validatedExecute = executor ?? wrapValidatedToolExecutor(tool);
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema
      ? resolveJsonSchemaConstraint(tool.inputSchema)
      : { type: 'object', properties: {} },
    execute: (args: unknown) => validatedExecute(args as never),
  };
}

function mapToolsToNative(
  tools: AiSessionOptions['tools'],
  toolRegistry?: AiToolRegistry,
): readonly NativeLanguageModelTool[] | undefined {
  if (!tools) {
    return undefined;
  }

  if (tools === 'registered') {
    if (!toolRegistry) {
      return undefined;
    }
    const registered = toolRegistry.tools();
    return registered.length > 0
      ? registered.map((tool) =>
          mapToolToNative(tool, (args) => toolRegistry.execute(tool.name, args)),
        )
      : undefined;
  }

  return tools.length > 0 ? tools.map((tool) => mapToolToNative(tool)) : undefined;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function wrapNativeSession(nativeSession: NativeLanguageModelSession): AiSession {
  const measureFn =
    typeof nativeSession.measureContextUsage === 'function'
      ? nativeSession.measureContextUsage.bind(nativeSession)
      : typeof nativeSession.measureInputUsage === 'function'
        ? nativeSession.measureInputUsage.bind(nativeSession)
        : null;

  let lastTurnUsage: AiTurnUsage | undefined;
  let turnCount = 0;
  let cumulativeUsage: AiCumulativeUsage | undefined;

  const recordTiming = (startMs: number, firstTokenMs: number | undefined): void => {
    const durationMs = Math.max(0, nowMs() - startMs);
    lastTurnUsage = {
      durationMs,
      ...(firstTokenMs !== undefined ? { timeToFirstTokenMs: firstTokenMs } : {}),
    };
    turnCount += 1;
    cumulativeUsage = {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      turnCount,
    };
  };

  return {
    get contextUsage(): number | undefined {
      if (typeof nativeSession.contextUsage === 'number') {
        return nativeSession.contextUsage;
      }
      if (typeof nativeSession.inputUsage === 'number') {
        return nativeSession.inputUsage;
      }
      return undefined;
    },

    get contextWindow(): number | undefined {
      if (typeof nativeSession.contextWindow === 'number') {
        return nativeSession.contextWindow;
      }
      if (typeof nativeSession.inputQuota === 'number') {
        return nativeSession.inputQuota;
      }
      return undefined;
    },

    get lastTurnUsage(): AiTurnUsage | undefined {
      return lastTurnUsage;
    },

    get cumulativeUsage(): AiCumulativeUsage | undefined {
      return cumulativeUsage;
    },

    async prompt(input: AiPromptInput, promptOptions?: AiPromptOptions): Promise<string> {
      const startMs = nowMs();
      const result = await nativeSession.prompt(
        input,
        promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
      );
      if (!promptOptions?.signal?.aborted) {
        const elapsed = Math.max(0, nowMs() - startMs);
        recordTiming(startMs, elapsed);
      }
      return result;
    },

    promptStreaming(input: AiPromptInput, promptOptions?: AiPromptOptions): AsyncIterable<string> {
      return {
        async *[Symbol.asyncIterator]() {
          const startMs = nowMs();
          let firstTokenMs: number | undefined;
          if (typeof nativeSession.promptStreaming === 'function') {
            const stream = nativeSession.promptStreaming(
              input,
              promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
            );
            for await (const chunk of stream) {
              if (promptOptions?.signal?.aborted) {
                return;
              }
              if (firstTokenMs === undefined && chunk.length > 0) {
                firstTokenMs = Math.max(0, nowMs() - startMs);
              }
              yield chunk;
            }
          } else {
            const result = await nativeSession.prompt(
              input,
              promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
            );
            if (promptOptions?.signal?.aborted) {
              return;
            }
            if (result.length > 0) {
              firstTokenMs = Math.max(0, nowMs() - startMs);
            }
            yield result;
          }
          if (!promptOptions?.signal?.aborted) {
            recordTiming(startMs, firstTokenMs);
          }
        },
      };
    },

    async promptStructured<T>(
      input: AiPromptInput,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): Promise<T> {
      const startMs = nowMs();
      const jsonConstraint = resolveJsonSchemaConstraint(responseConstraint);
      const raw = await nativeSession.prompt(input, {
        responseConstraint: jsonConstraint,
        ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
      });
      const parsed: unknown = JSON.parse(raw);
      const validated = await validateAiSchema<T>(responseConstraint, parsed);
      if (!promptOptions?.signal?.aborted) {
        const elapsed = Math.max(0, nowMs() - startMs);
        recordTiming(startMs, elapsed);
      }
      return validated;
    },

    promptStructuredStreaming<T>(
      input: AiPromptInput,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): AsyncIterable<DeepPartial<T>> {
      const jsonConstraint = resolveJsonSchemaConstraint(responseConstraint);
      return {
        async *[Symbol.asyncIterator]() {
          const startMs = nowMs();
          let firstTokenMs: number | undefined;
          if (typeof nativeSession.promptStreaming !== 'function') {
            const raw = await nativeSession.prompt(input, {
              responseConstraint: jsonConstraint,
              ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
            });
            const parsed: unknown = JSON.parse(raw);
            const validated = await validateAiSchema<T>(responseConstraint, parsed);
            firstTokenMs = Math.max(0, nowMs() - startMs);
            if (!promptOptions?.signal?.aborted) {
              recordTiming(startMs, firstTokenMs);
            }
            yield validated as DeepPartial<T>;
            return;
          }

          const stream = nativeSession.promptStreaming(input, {
            responseConstraint: jsonConstraint,
            ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
          });

          const chunks: string[] = [];
          const parser = createPartialJsonStreamParser<DeepPartial<T>>();
          let lastYielded: DeepPartial<T> | undefined;
          let hasYielded = false;

          for await (const chunk of stream) {
            if (promptOptions?.signal?.aborted) {
              return;
            }
            if (firstTokenMs === undefined && chunk.length > 0) {
              firstTokenMs = Math.max(0, nowMs() - startMs);
            }
            chunks.push(chunk);
            const partial = parser.push(chunk);
            if (partial !== undefined && (!hasYielded || !Object.is(partial, lastYielded))) {
              lastYielded = partial;
              hasYielded = true;
              yield partial;
            }
          }

          if (promptOptions?.signal?.aborted) {
            return;
          }

          const trimmed = chunks.join('').trim();
          if (trimmed) {
            // Validate the final accumulated payload is strict JSON and matches the schema.
            const finalValue: unknown = JSON.parse(trimmed);
            const validated = await validateAiSchema<T>(responseConstraint, finalValue);
            recordTiming(startMs, firstTokenMs);
            if (!hasYielded || !Object.is(validated, finalValue)) {
              yield validated as DeepPartial<T>;
            }
          } else {
            recordTiming(startMs, firstTokenMs);
          }
        },
      };
    },

    ...(measureFn
      ? {
          measureContextUsage(
            input: AiPromptInput,
            promptOptions?: AiPromptOptions,
          ): Promise<number> {
            return measureFn(
              input,
              promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
            );
          },
        }
      : {}),

    ...(typeof nativeSession.append === 'function'
      ? {
          append(input: AiPromptInput, promptOptions?: AiPromptOptions): Promise<void> {
            return nativeSession.append!(
              input,
              promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
            );
          },
        }
      : {}),

    ...(typeof nativeSession.addEventListener === 'function'
      ? {
          onContextOverflow(listener: () => void): () => void {
            nativeSession.addEventListener!('contextoverflow', listener);
            return () => {
              nativeSession.removeEventListener?.('contextoverflow', listener);
            };
          },
        }
      : {}),

    ...(typeof nativeSession.clone === 'function'
      ? {
          async clone(promptOptions?: AiPromptOptions): Promise<AiSession> {
            const clonedNative = await nativeSession.clone!(
              promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
            );
            return wrapNativeSession(clonedNative);
          },
        }
      : {}),

    destroy(): void {
      nativeSession.destroy?.();
    },
  };
}

/**
 * Creates an `AiProvider` adapter over the browser's built-in Prompt API
 * (`window.LanguageModel`, falling back to legacy `globalThis.ai.languageModel`).
 * Returns `'unavailable'` on SSR or unsupported browsers without throwing.
 */
export function createBuiltInPromptProvider(
  platformId: object,
  toolRegistry?: AiToolRegistry,
): AiProvider {
  return {
    kind: 'built-in',
    id: 'built-in',

    async availability(options?: AiAvailabilityOptions): Promise<AiAvailability> {
      const resolved = resolveNativeLanguageModel(platformId);
      if (!resolved) {
        return 'unavailable';
      }

      const { api } = resolved;
      const availabilityOpts = buildNativeAvailabilityOptions(options);
      try {
        if (typeof api.availability === 'function') {
          return normalizeAiAvailability(
            availabilityOpts ? await api.availability(availabilityOpts) : await api.availability(),
          );
        }
        if (typeof api.capabilities === 'function') {
          const caps = await api.capabilities();
          return normalizeAiAvailability(caps?.available);
        }
        return 'unavailable';
      } catch {
        return 'unavailable';
      }
    },

    async createSession(
      options: AiSessionOptions,
      onDownloadProgress?: (percent: number) => void,
    ): Promise<AiSession> {
      const resolved = resolveNativeLanguageModel(platformId);
      if (!resolved) {
        throw new Error('Built-in Prompt API (window.LanguageModel) is unavailable.');
      }

      const { api, generation } = resolved;
      const nativeTools = mapToolsToNative(options.tools, toolRegistry);
      const createOptions: NativeLanguageModelCreateOptions = {
        ...(options.samplingMode !== undefined
          ? { samplingMode: normalizeAiSamplingMode(options.samplingMode) }
          : {}),
        ...(options.expectedInputs ? { expectedInputs: options.expectedInputs } : {}),
        ...(options.expectedOutputs ? { expectedOutputs: options.expectedOutputs } : {}),
        ...(nativeTools ? { tools: nativeTools } : {}),
        ...(options.signal ? { signal: options.signal } : {}),
        ...(onDownloadProgress
          ? {
              monitor: (monitor: DownloadProgressMonitor) => {
                monitor.addEventListener('downloadprogress', (event) => {
                  const loaded = event.loaded ?? 0;
                  const total = event.total;
                  const ratio = total && total > 0 ? loaded / total : loaded;
                  const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
                  onDownloadProgress(percent);
                });
              },
            }
          : {}),
      };

      if (generation === 'modern') {
        const initialPrompts = buildInitialPrompts(options.systemPrompt, options.initialPrompts);
        if (initialPrompts) {
          createOptions.initialPrompts = initialPrompts;
        }
      } else {
        if (options.systemPrompt) {
          createOptions.systemPrompt = options.systemPrompt;
        }
        if (options.initialPrompts && options.initialPrompts.length > 0) {
          createOptions.initialPrompts = options.initialPrompts;
        }
      }

      const nativeSession = await api.create(createOptions);

      return wrapNativeSession(nativeSession);
    },
  };
}
