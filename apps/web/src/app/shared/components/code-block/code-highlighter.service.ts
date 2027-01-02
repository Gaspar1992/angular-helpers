import { isPlatformServer } from '@angular/common';
import {
  Injectable,
  InjectionToken,
  PLATFORM_ID,
  TransferState,
  inject,
  makeStateKey,
} from '@angular/core';

export type SyncCodeHighlighter = (code: string, normalizedLanguage: string) => string;

export type CodeHighlighterLoader = () => Promise<{ highlightCodeSync: SyncCodeHighlighter }>;

export const SERVER_CODE_HIGHLIGHTER = new InjectionToken<SyncCodeHighlighter>(
  'SERVER_CODE_HIGHLIGHTER',
);

export const CODE_HIGHLIGHTER_LOADER = new InjectionToken<CodeHighlighterLoader>(
  'CODE_HIGHLIGHTER_LOADER',
  {
    providedIn: 'root',
    factory: () => () => import('./code-highlighter-engine'),
  },
);

export function escapeCodeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function createCodeHighlightKey(normalizedLanguage: string, code: string): string {
  const payload = `${normalizedLanguage}\0${code}`;
  const hashA = fnv1a32(payload, 0x811c9dc5);
  const hashB = fnv1a32(payload, 0x9e3779b9);
  return `code-hl:${normalizedLanguage}:${hashA}${hashB}:${code.length}`;
}

@Injectable({ providedIn: 'root' })
export class CodeHighlighterService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly transferState = inject(TransferState, { optional: true });
  private readonly serverHighlighter = inject(SERVER_CODE_HIGHLIGHTER, { optional: true });
  private readonly loadEngine = inject(CODE_HIGHLIGHTER_LOADER);

  private readonly cache = new Map<string, string>();
  private enginePromise: Promise<SyncCodeHighlighter> | null = null;
  private loadedEngine: SyncCodeHighlighter | null = null;

  getHighlightedSync(code: string, normalizedLanguage: string): string | null {
    const cacheKey = createCodeHighlightKey(normalizedLanguage, code);
    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    if (isPlatformServer(this.platformId)) {
      if (!this.serverHighlighter) {
        return escapeCodeHtml(code);
      }
      const html = this.serverHighlighter(code, normalizedLanguage);
      this.cache.set(cacheKey, html);
      this.transferState?.set(makeStateKey<string>(cacheKey), html);
      return html;
    }

    const stateKey = makeStateKey<string>(cacheKey);
    if (this.transferState?.hasKey(stateKey)) {
      const transferred = this.transferState.get(stateKey, null);
      this.transferState.remove(stateKey);
      if (transferred !== null) {
        this.cache.set(cacheKey, transferred);
        return transferred;
      }
    }

    if (this.loadedEngine) {
      const html = this.loadedEngine(code, normalizedLanguage);
      this.cache.set(cacheKey, html);
      return html;
    }

    return null;
  }

  async highlightAsync(code: string, normalizedLanguage: string): Promise<string> {
    const syncHtml = this.getHighlightedSync(code, normalizedLanguage);
    if (syncHtml !== null) {
      return syncHtml;
    }

    const cacheKey = createCodeHighlightKey(normalizedLanguage, code);
    const highlight = await this.ensureEngineLoaded();
    const html = highlight(code, normalizedLanguage);
    this.cache.set(cacheKey, html);
    return html;
  }

  private ensureEngineLoaded(): Promise<SyncCodeHighlighter> {
    if (this.loadedEngine) {
      return Promise.resolve(this.loadedEngine);
    }
    if (!this.enginePromise) {
      this.enginePromise = this.loadEngine()
        .then((mod) => {
          this.loadedEngine = mod.highlightCodeSync;
          return mod.highlightCodeSync;
        })
        .catch((error: unknown) => {
          this.enginePromise = null;
          throw error;
        });
    }
    return this.enginePromise;
  }
}
