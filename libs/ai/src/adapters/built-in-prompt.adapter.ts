import { isPlatformBrowser } from '@angular/common';
import type {
  AiAvailability,
  AiPromptOptions,
  AiProvider,
  AiSession,
  AiSessionOptions,
  DeepPartial,
} from '../models/ai.types';
import { parsePartialJson } from '../utils/parse-partial-json';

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

interface NativeLanguageModelSession {
  prompt(input: string, options?: { signal?: AbortSignal }): Promise<string>;
  promptStreaming?(
    input: string,
    options?: { signal?: AbortSignal; responseConstraint?: object },
  ): AsyncIterable<string>;
  destroy?(): void;
}

interface NativeLanguageModelApi {
  availability?(): Promise<string>;
  capabilities?(): Promise<{ available?: string }>;
  create(options: {
    systemPrompt?: string;
    initialPrompts?: readonly { role: 'system'; content: string }[];
    signal?: AbortSignal;
    monitor?: (monitor: DownloadProgressMonitor) => void;
  }): Promise<NativeLanguageModelSession>;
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

function resolveNativeLanguageModel(platformId: object): NativeLanguageModelApi | null {
  if (!isPlatformBrowser(platformId)) {
    return null;
  }

  const g = globalThis as unknown as {
    LanguageModel?: NativeLanguageModelApi;
    window?: { LanguageModel?: NativeLanguageModelApi };
    ai?: { languageModel?: NativeLanguageModelApi };
  };

  return g.LanguageModel ?? g.window?.LanguageModel ?? g.ai?.languageModel ?? null;
}

/**
 * Creates an `AiProvider` adapter over the browser's built-in Prompt API
 * (`window.LanguageModel`, falling back to legacy `globalThis.ai.languageModel`).
 * Returns `'unavailable'` on SSR or unsupported browsers without throwing.
 */
export function createBuiltInPromptProvider(platformId: object): AiProvider {
  return {
    kind: 'built-in',

    async availability(): Promise<AiAvailability> {
      const api = resolveNativeLanguageModel(platformId);
      if (!api) {
        return 'unavailable';
      }

      try {
        if (typeof api.availability === 'function') {
          return normalizeAiAvailability(await api.availability());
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
      const api = resolveNativeLanguageModel(platformId);
      if (!api) {
        throw new Error('Built-in Prompt API (window.LanguageModel) is unavailable.');
      }

      const nativeSession = await api.create({
        ...(options.systemPrompt
          ? {
              systemPrompt: options.systemPrompt,
              initialPrompts: [{ role: 'system', content: options.systemPrompt }],
            }
          : {}),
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
      });

      return {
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
          const nativePrompt = nativeSession.prompt as (
            text: string,
            opts?: { signal?: AbortSignal; responseConstraint?: object },
          ) => Promise<string>;
          const raw = await nativePrompt(input, {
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
          const nativePromptStreaming = nativeSession.promptStreaming;
          const nativePrompt = nativeSession.prompt as (
            text: string,
            opts?: { signal?: AbortSignal; responseConstraint?: object },
          ) => Promise<string>;

          return {
            async *[Symbol.asyncIterator]() {
              if (typeof nativePromptStreaming !== 'function') {
                const raw = await nativePrompt(input, {
                  responseConstraint,
                  ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
                });
                yield JSON.parse(raw) as DeepPartial<T>;
                return;
              }

              const stream = nativePromptStreaming(input, {
                responseConstraint,
                ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
              });

              let buffer = '';
              let lastYieldedRaw: string | null = null;

              for await (const chunk of stream) {
                if (promptOptions?.signal?.aborted) {
                  return;
                }
                buffer += chunk;
                const partial = parsePartialJson<DeepPartial<T>>(buffer);
                if (partial !== undefined) {
                  lastYieldedRaw = buffer.trim();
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

        destroy(): void {
          nativeSession.destroy?.();
        },
      };
    },
  };
}
