import { isPlatformBrowser } from '@angular/common';
import type {
  AiAvailability,
  AiAvailabilityOptions,
  AiExpectedModality,
  AiPromptInput,
  AiPromptMessage,
  AiPromptOptions,
  AiProvider,
  AiSamplingMode,
  AiSession,
  AiSessionOptions,
  AnyAiToolDescriptor,
  DeepPartial,
} from '../models/ai.types';
import type { AiToolRegistry } from '../services/ai-tool-registry.service';
import { hasValidJsonPrefix, parsePartialJson } from '../utils/parse-partial-json';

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
    input: string,
    options?: { signal?: AbortSignal; responseConstraint?: object },
  ): Promise<string>;
  promptStreaming?(
    input: string,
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

interface NativeLanguageModelCreateOptions {
  systemPrompt?: string;
  initialPrompts?: readonly AiPromptMessage[];
  samplingMode?: AiSamplingMode;
  expectedInputs?: readonly AiExpectedModality[];
  expectedOutputs?: readonly AiExpectedModality[];
  tools?: readonly NativeLanguageModelTool[];
  signal?: AbortSignal;
  monitor?: (monitor: DownloadProgressMonitor) => void;
}

interface NativeLanguageModelApi {
  availability?(options?: AiAvailabilityOptions): Promise<string>;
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

function buildAvailabilityOptions(
  options?: AiAvailabilityOptions,
): AiAvailabilityOptions | undefined {
  if (!options) {
    return undefined;
  }

  const normalized: {
    samplingMode?: AiSamplingMode;
    expectedInputs?: readonly AiExpectedModality[];
    expectedOutputs?: readonly AiExpectedModality[];
  } = {};

  if (options.samplingMode !== undefined) {
    normalized.samplingMode = options.samplingMode;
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
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema ?? { type: 'object', properties: {} },
    execute: (args: unknown) => (executor ? executor(args) : tool.execute(args as never)),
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

function wrapNativeSession(nativeSession: NativeLanguageModelSession): AiSession {
  const measureFn =
    typeof nativeSession.measureContextUsage === 'function'
      ? nativeSession.measureContextUsage.bind(nativeSession)
      : typeof nativeSession.measureInputUsage === 'function'
        ? nativeSession.measureInputUsage.bind(nativeSession)
        : null;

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

    prompt(input: string, promptOptions?: AiPromptOptions): Promise<string> {
      return nativeSession.prompt(
        input,
        promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
      );
    },

    promptStreaming(input: string, promptOptions?: AiPromptOptions): AsyncIterable<string> {
      if (typeof nativeSession.promptStreaming === 'function') {
        return nativeSession.promptStreaming(
          input,
          promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
        );
      }
      return {
        async *[Symbol.asyncIterator]() {
          yield await nativeSession.prompt(
            input,
            promptOptions?.signal ? { signal: promptOptions.signal } : undefined,
          );
        },
      };
    },

    async promptStructured<T>(
      input: string,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): Promise<T> {
      const raw = await nativeSession.prompt(input, {
        responseConstraint,
        ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
      });
      return JSON.parse(raw) as T;
    },

    promptStructuredStreaming<T>(
      input: string,
      responseConstraint: object,
      promptOptions?: AiPromptOptions,
    ): AsyncIterable<DeepPartial<T>> {
      return {
        async *[Symbol.asyncIterator]() {
          if (typeof nativeSession.promptStreaming !== 'function') {
            const raw = await nativeSession.prompt(input, {
              responseConstraint,
              ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
            });
            yield JSON.parse(raw) as DeepPartial<T>;
            return;
          }

          const stream = nativeSession.promptStreaming(input, {
            responseConstraint,
            ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
          });

          let buffer = '';
          let lastYieldedRaw: string | null = null;
          let hasInvalidPrefix = false;

          for await (const chunk of stream) {
            if (promptOptions?.signal?.aborted) {
              return;
            }
            buffer += chunk;
            if (hasInvalidPrefix) {
              continue;
            }
            const trimmed = buffer.trim();
            if (!trimmed) {
              continue;
            }
            if (!hasValidJsonPrefix(trimmed)) {
              hasInvalidPrefix = true;
              continue;
            }
            const partial = parsePartialJson<DeepPartial<T>>(trimmed);
            if (partial !== undefined) {
              lastYieldedRaw = trimmed;
              yield partial;
            }
          }

          if (promptOptions?.signal?.aborted) {
            return;
          }

          const trimmed = buffer.trim();
          if (trimmed && trimmed !== lastYieldedRaw) {
            yield JSON.parse(trimmed) as DeepPartial<T>;
          } else if (trimmed) {
            // Validate the final accumulated payload is strict, valid JSON.
            JSON.parse(trimmed);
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

    async availability(options?: AiAvailabilityOptions): Promise<AiAvailability> {
      const resolved = resolveNativeLanguageModel(platformId);
      if (!resolved) {
        return 'unavailable';
      }

      const { api } = resolved;
      const availabilityOpts = buildAvailabilityOptions(options);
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
        ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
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
