import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBuiltInPromptProvider, normalizeAiAvailability } from './built-in-prompt.adapter';

function setGlobalLanguageModel(value: unknown): void {
  Object.defineProperty(globalThis, 'LanguageModel', {
    value,
    configurable: true,
    writable: true,
  });
}

function setGlobalAi(value: unknown): void {
  Object.defineProperty(globalThis, 'ai', {
    value,
    configurable: true,
    writable: true,
  });
}

describe('normalizeAiAvailability', () => {
  it('normalizes both modern and legacy Chrome Prompt API literals', () => {
    expect(normalizeAiAvailability('available')).toBe('available');
    expect(normalizeAiAvailability('readily')).toBe('available');
    expect(normalizeAiAvailability('downloadable')).toBe('downloadable');
    expect(normalizeAiAvailability('after-download')).toBe('downloadable');
    expect(normalizeAiAvailability('downloading')).toBe('downloading');
    expect(normalizeAiAvailability('unavailable')).toBe('unavailable');
    expect(normalizeAiAvailability('no')).toBe('unavailable');
    expect(normalizeAiAvailability('something-else')).toBe('unavailable');
  });
});

describe('createBuiltInPromptProvider', () => {
  afterEach(() => {
    setGlobalLanguageModel(undefined);
    setGlobalAi(undefined);
  });

  it('returns unavailable on server platform even if LanguageModel exists', async () => {
    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn(),
    });

    const provider = createBuiltInPromptProvider('server');
    await expect(provider.availability()).resolves.toBe('unavailable');
    await expect(provider.createSession({})).rejects.toThrow(/unavailable/);
  });

  it('returns unavailable when browser has no Prompt API or availability throws', async () => {
    const provider = createBuiltInPromptProvider('browser');
    await expect(provider.availability()).resolves.toBe('unavailable');

    setGlobalLanguageModel({
      availability: vi.fn().mockRejectedValue(new Error('GPU blocked')),
      create: vi.fn(),
    });
    await expect(provider.availability()).resolves.toBe('unavailable');

    setGlobalLanguageModel({ create: vi.fn() });
    await expect(provider.availability()).resolves.toBe('unavailable');
  });

  it('falls back to legacy capabilities() via globalThis.ai.languageModel', async () => {
    setGlobalAi({
      languageModel: {
        capabilities: vi.fn().mockResolvedValue({ available: 'after-download' }),
        create: vi.fn(),
      },
    });

    const provider = createBuiltInPromptProvider('browser');
    await expect(provider.availability()).resolves.toBe('downloadable');
  });

  it('creates sessions, emits download progress, streams, parses structured JSON, and destroys cleanly', async () => {
    const destroySpy = vi.fn();
    const promptSpy = vi
      .fn()
      .mockResolvedValueOnce('Hello user')
      .mockResolvedValueOnce('{"budget":250}');
    const createSpy = vi
      .fn()
      .mockImplementation(async (opts: { monitor?: (m: unknown) => void }) => {
        if (opts.monitor) {
          opts.monitor({
            addEventListener: (
              _type: string,
              cb: (e: { loaded: number; total: number }) => void,
            ) => {
              cb({ loaded: 50, total: 100 });
              cb({ loaded: 100, total: 100 });
            },
          });
        }
        return {
          prompt: promptSpy,
          destroy: destroySpy,
        };
      });

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: createSpy,
    });

    const progressValues: number[] = [];
    const provider = createBuiltInPromptProvider('browser');
    await expect(provider.availability()).resolves.toBe('available');

    const controller = new AbortController();
    const session = await provider.createSession(
      { systemPrompt: 'Be concise', signal: controller.signal },
      (pct) => progressValues.push(pct),
    );

    expect(progressValues).toEqual([50, 100]);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        systemPrompt: 'Be concise',
        initialPrompts: [{ role: 'system', content: 'Be concise' }],
        signal: controller.signal,
      }),
    );

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Hi', { signal: controller.signal })) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['Hello user']);

    const structured = await session.promptStructured<{ budget: number }>(
      'Extract budget',
      { type: 'object', properties: { budget: { type: 'number' } } },
      { signal: controller.signal },
    );
    expect(structured).toEqual({ budget: 250 });

    session.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('uses native promptStreaming when present on session', async () => {
    const createSpy = vi.fn().mockResolvedValue({
      prompt: vi.fn(),
      promptStreaming: async function* () {
        yield 'chunk-1 ';
        yield 'chunk-2';
      },
      destroy: vi.fn(),
    });

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: createSpy,
    });

    const provider = createBuiltInPromptProvider('browser');
    const session = await provider.createSession({});
    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Stream please')) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['chunk-1 ', 'chunk-2']);
  });
});
