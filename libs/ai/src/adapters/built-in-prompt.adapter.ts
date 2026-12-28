import { isPlatformBrowser } from '@angular/common';
import type {
  AiAvailability,
  AiPromptOptions,
  AiProvider,
  AiSession,
  AiSessionOptions,
} from '../models/ai.types';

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
  prompt(
    input: string,
    options?: { signal?: AbortSignal; responseConstraint?: object },
  ): Promise<string>;
  promptStreaming?(input: string, options?: { signal?: AbortSignal }): AsyncIterable<string>;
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

/**
 * Creates an `AiProvider` adapter over the browser's built-in Prompt API
 * (`window.LanguageModel`, falling back to legacy `globalThis.ai.languageModel`).
 * Returns `'unavailable'` on SSR or unsupported browsers without throwing.
 */
export function createBuiltInPromptProvider(platformId: object): AiProvider {
  return {
    kind: 'built-in',

    async availability(): Promise<AiAvailability> {
      const resolved = resolveNativeLanguageModel(platformId);
      if (!resolved) {
        return 'unavailable';
      }

      const { api } = resolved;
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
      const resolved = resolveNativeLanguageModel(platformId);
      if (!resolved) {
        throw new Error('Built-in Prompt API (window.LanguageModel) is unavailable.');
      }

      const { api, generation } = resolved;
      const createOptions: Parameters<NativeLanguageModelApi['create']>[0] = {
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

      if (options.systemPrompt) {
        if (generation === 'modern') {
          createOptions.initialPrompts = [{ role: 'system', content: options.systemPrompt }];
        } else {
          createOptions.systemPrompt = options.systemPrompt;
        }
      }

      const nativeSession = await api.create(createOptions);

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
          const raw = await nativeSession.prompt(input, {
            responseConstraint,
            ...(promptOptions?.signal ? { signal: promptOptions.signal } : {}),
          });
          return JSON.parse(raw) as T;
        },

        destroy(): void {
          nativeSession.destroy?.();
        },
      };
    },
  };
}
