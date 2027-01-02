import { PLATFORM_ID, TransferState, makeStateKey } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { highlightCodeSync } from './code-highlighter-engine';
import {
  CODE_HIGHLIGHTER_LOADER,
  CodeHighlighterService,
  SERVER_CODE_HIGHLIGHTER,
  createCodeHighlightKey,
  escapeCodeHtml,
} from './code-highlighter.service';

describe('CodeHighlighterService', () => {
  it('escapes HTML special characters safely', () => {
    expect(escapeCodeHtml(`<div class="a">a & 'b'</div>`)).toBe(
      '&lt;div class=&quot;a&quot;&gt;a &amp; &#39;b&#39;&lt;/div&gt;',
    );
  });

  it('produces deterministic keys that distinguish language and code', () => {
    const key1 = createCodeHighlightKey('typescript', 'const a = 1;');
    const key2 = createCodeHighlightKey('typescript', 'const a = 1;');
    const key3 = createCodeHighlightKey('javascript', 'const a = 1;');
    const key4 = createCodeHighlightKey('typescript', 'const a = 2;');

    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
    expect(key1).not.toBe(key4);
  });

  it('highlights synchronously on the server, caches in memory, and populates TransferState', () => {
    const serverHighlightSpy = vi.fn(highlightCodeSync);
    const loaderSpy = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: SERVER_CODE_HIGHLIGHTER, useValue: serverHighlightSpy },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const service = TestBed.inject(CodeHighlighterService);
    const transferState = TestBed.inject(TransferState);

    const code = 'const answer: number = 42;';
    const first = service.getHighlightedSync(code, 'typescript');
    const second = service.getHighlightedSync(code, 'typescript');

    expect(first).toContain('hljs-keyword');
    expect(second).toBe(first);
    expect(serverHighlightSpy).toHaveBeenCalledTimes(1);
    expect(loaderSpy).not.toHaveBeenCalled();

    const stateKey = makeStateKey<string>(createCodeHighlightKey('typescript', code));
    expect(transferState.hasKey(stateKey)).toBe(true);
    expect(transferState.get(stateKey, null)).toBe(first);
  });

  it('falls back to escaped HTML on the server when no SERVER_CODE_HIGHLIGHTER is provided', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const service = TestBed.inject(CodeHighlighterService);
    expect(service.getHighlightedSync('const x = a < b;', 'typescript')).toBe(
      'const x = a &lt; b;',
    );
  });

  it('hydrates from TransferState on the browser without loading the lazy highlighter and caches repeat reads', async () => {
    const loaderSpy = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const transferState = TestBed.inject(TransferState);
    const code = 'const x = 1;';
    const transferredHtml = '<span class="hljs-keyword">const</span> x = 1;';
    const stateKey = makeStateKey<string>(createCodeHighlightKey('typescript', code));
    transferState.set(stateKey, transferredHtml);

    const service = TestBed.inject(CodeHighlighterService);

    expect(service.getHighlightedSync(code, 'typescript')).toBe(transferredHtml);
    expect(transferState.hasKey(stateKey)).toBe(false);
    // Repeat render of identical snippet hits in-memory cache synchronously.
    expect(service.getHighlightedSync(code, 'typescript')).toBe(transferredHtml);
    expect(await service.highlightAsync(code, 'typescript')).toBe(transferredHtml);
    expect(loaderSpy).not.toHaveBeenCalled();
  });

  it('loads the lazy engine once across concurrent misses and highlights subsequent snippets synchronously', async () => {
    let resolveLoader!: (mod: { highlightCodeSync: typeof highlightCodeSync }) => void;
    const loaderSpy = vi.fn(
      () =>
        new Promise<{ highlightCodeSync: typeof highlightCodeSync }>((resolve) => {
          resolveLoader = resolve;
        }),
    );

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const service = TestBed.inject(CodeHighlighterService);

    expect(service.getHighlightedSync('const a = 1;', 'typescript')).toBeNull();

    const p1 = service.highlightAsync('const a = 1;', 'typescript');
    const p2 = service.highlightAsync('const b = 2;', 'javascript');
    expect(loaderSpy).toHaveBeenCalledTimes(1);

    resolveLoader({ highlightCodeSync });
    const [html1, html2] = await Promise.all([p1, p2]);

    expect(html1).toContain('hljs-keyword');
    expect(html2).toContain('hljs-keyword');
    expect(loaderSpy).toHaveBeenCalledTimes(1);

    // Subsequent new snippets highlight synchronously once engine is loaded.
    const syncThird = service.getHighlightedSync('{"ok": true}', 'json');
    expect(syncThird).toContain('hljs-attr');
    expect(loaderSpy).toHaveBeenCalledTimes(1);
  });

  it('resets the in-flight loader promise after a failure so later calls can retry', async () => {
    const loaderSpy = vi
      .fn()
      .mockRejectedValueOnce(new Error('ChunkLoadError'))
      .mockResolvedValueOnce({ highlightCodeSync });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: CODE_HIGHLIGHTER_LOADER, useValue: loaderSpy },
      ],
    });

    const service = TestBed.inject(CodeHighlighterService);

    await expect(service.highlightAsync('const a = 1;', 'typescript')).rejects.toThrow(
      'ChunkLoadError',
    );
    const recovered = await service.highlightAsync('const a = 1;', 'typescript');
    expect(recovered).toContain('hljs-keyword');
    expect(loaderSpy).toHaveBeenCalledTimes(2);
  });
});
