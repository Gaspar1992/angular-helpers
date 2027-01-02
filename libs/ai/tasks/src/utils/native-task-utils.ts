import { isPlatformBrowser } from '@angular/common';
import { type AiAvailability, normalizeAiAvailability } from '@angular-helpers/ai';

export interface NativeDownloadProgressEvent {
  readonly loaded?: number;
  readonly total?: number;
}

export interface NativeDownloadProgressMonitor {
  addEventListener(
    type: 'downloadprogress',
    listener: (event: NativeDownloadProgressEvent) => void,
  ): void;
}

export interface NativeTaskApi<CreateOpts, NativeSession> {
  availability?(options?: CreateOpts): Promise<unknown>;
  capabilities?(): Promise<{ readonly available?: unknown }>;
  create(options?: CreateOpts): Promise<NativeSession>;
}

/**
 * Resolves a W3C Built-in AI global (`window.<GlobalName>` / `globalThis.<GlobalName>`)
 * or its legacy `globalThis.ai.<legacyKey>` namespace safely on browser platforms only.
 * Never touches `window`, `self`, or `globalThis` during SSR.
 */
export function resolveNativeTaskApi<CreateOpts, NativeSession>(
  platformId: object,
  globalName:
    | 'Summarizer'
    | 'Translator'
    | 'LanguageDetector'
    | 'Writer'
    | 'Rewriter'
    | 'Proofreader',
  legacyKey:
    | 'summarizer'
    | 'translator'
    | 'languageDetector'
    | 'writer'
    | 'rewriter'
    | 'proofreader',
): NativeTaskApi<CreateOpts, NativeSession> | null {
  if (!isPlatformBrowser(platformId)) {
    return null;
  }

  const g = globalThis as unknown as Record<string, unknown> & {
    window?: Record<string, unknown>;
    ai?: Record<string, unknown>;
  };

  const modern = (g[globalName] ?? g.window?.[globalName]) as
    | NativeTaskApi<CreateOpts, NativeSession>
    | undefined;
  if (modern && typeof modern.create === 'function') {
    return modern;
  }

  const legacy = g.ai?.[legacyKey] as NativeTaskApi<CreateOpts, NativeSession> | undefined;
  if (legacy && typeof legacy.create === 'function') {
    return legacy;
  }

  return null;
}

/**
 * Probes availability on a native W3C Built-in AI global without creating a session,
 * normalizing both modern and legacy availability strings to `AiAvailability`.
 */
export async function probeNativeTaskAvailability<CreateOpts, NativeSession>(
  api: NativeTaskApi<CreateOpts, NativeSession> | null,
  options?: CreateOpts,
): Promise<AiAvailability> {
  if (!api) {
    return 'unavailable';
  }

  try {
    if (typeof api.availability === 'function') {
      const raw =
        options !== undefined ? await api.availability(options) : await api.availability();
      return normalizeAiAvailability(raw);
    }
    if (typeof api.capabilities === 'function') {
      const caps = await api.capabilities();
      return normalizeAiAvailability(caps?.available);
    }
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/**
 * Builds a W3C `monitor` callback that translates `downloadprogress` events into
 * clamped `0..100` integer percentages.
 */
export function createDownloadMonitor(
  onDownloadProgress?: (percent: number) => void,
): ((monitor: NativeDownloadProgressMonitor) => void) | undefined {
  if (!onDownloadProgress) {
    return undefined;
  }

  return (monitor: NativeDownloadProgressMonitor) => {
    monitor.addEventListener('downloadprogress', (event) => {
      const loaded = event.loaded ?? 0;
      const total = event.total;
      const ratio = total && total > 0 ? loaded / total : loaded;
      const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
      onDownloadProgress(percent);
    });
  };
}

interface ReadableStreamLike<T> {
  getReader(): {
    read(): Promise<{ readonly done: boolean; readonly value?: T }>;
    releaseLock?(): void;
  };
}

/**
 * Normalizes both `AsyncIterable<string>` and `ReadableStream<string>` streams
 * returned by W3C Built-in AI `*Streaming()` methods into an `AsyncIterable<string>`.
 */
export function toAsyncStringIterable(
  stream: AsyncIterable<string> | ReadableStreamLike<string>,
): AsyncIterable<string> {
  if (Symbol.asyncIterator in stream && typeof stream[Symbol.asyncIterator] === 'function') {
    return stream;
  }

  const readable = stream as ReadableStreamLike<string>;
  return {
    async *[Symbol.asyncIterator]() {
      const reader = readable.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (typeof value === 'string') {
            yield value;
          }
        }
      } finally {
        reader.releaseLock?.();
      }
    },
  };
}

/**
 * Wraps a non-streaming promise call as a single-chunk `AsyncIterable<string>`
 * when a native session does not implement `*Streaming()`.
 */
export function singleChunkStream(factory: () => Promise<string>): AsyncIterable<string> {
  return {
    async *[Symbol.asyncIterator]() {
      yield await factory();
    },
  };
}
