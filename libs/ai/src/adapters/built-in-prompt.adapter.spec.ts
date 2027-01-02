import { Injectable, Injector, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiPromptInput, AiSamplingPreset, AnyAiToolDescriptor } from '../models/ai.types';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { AiSchemaValidationError, type StandardSchemaV1 } from '@angular-helpers/ai/utils';
import { defineAiTool } from '../utils/define-ai-tool';
import {
  createBuiltInPromptProvider,
  normalizeAiAvailability,
  normalizeAiSamplingMode,
} from './built-in-prompt.adapter';

@Injectable({ providedIn: 'root' })
class PricingService {
  readonly currency = 'USD';
}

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

describe('normalizeAiSamplingMode', () => {
  it('passes all seven W3C LanguageModelSamplingMode presets through unchanged', () => {
    const presets: readonly AiSamplingPreset[] = [
      'most-predictable',
      'predictable',
      'slightly-predictable',
      'balanced',
      'slightly-creative',
      'creative',
      'most-creative',
    ];

    for (const preset of presets) {
      expect(normalizeAiSamplingMode(preset)).toBe(preset);
    }
  });

  it('maps legacy string and object sampling configurations to the closest W3C preset', () => {
    expect(normalizeAiSamplingMode('default')).toBe('balanced');
    expect(normalizeAiSamplingMode('greedy')).toBe('most-predictable');
    expect(normalizeAiSamplingMode({ mode: 'greedy' })).toBe('most-predictable');
    expect(normalizeAiSamplingMode({ mode: 'default' })).toBe('balanced');
    expect(normalizeAiSamplingMode({})).toBe('balanced');

    expect(normalizeAiSamplingMode({ temperature: 0 })).toBe('most-predictable');
    expect(normalizeAiSamplingMode({ temperature: 0.2 })).toBe('predictable');
    expect(normalizeAiSamplingMode({ temperature: 0.5 })).toBe('slightly-predictable');
    expect(normalizeAiSamplingMode({ temperature: 0.7 })).toBe('balanced');
    expect(normalizeAiSamplingMode({ temperature: 1.0 })).toBe('slightly-creative');
    expect(normalizeAiSamplingMode({ temperature: 1.2 })).toBe('creative');
    expect(normalizeAiSamplingMode({ temperature: 1.5 })).toBe('most-creative');

    expect(normalizeAiSamplingMode({ topK: 1 })).toBe('most-predictable');
    expect(normalizeAiSamplingMode({ topK: 3 })).toBe('predictable');
    expect(normalizeAiSamplingMode({ topK: 6 })).toBe('slightly-predictable');
    expect(normalizeAiSamplingMode({ topK: 16 })).toBe('balanced');
    expect(normalizeAiSamplingMode({ topK: 32 })).toBe('slightly-creative');
    expect(normalizeAiSamplingMode({ topK: 64 })).toBe('creative');
    expect(normalizeAiSamplingMode({ topK: 100 })).toBe('most-creative');

    expect(normalizeAiSamplingMode({ topP: 0.05 })).toBe('most-predictable');
    expect(normalizeAiSamplingMode({ topP: 0.3 })).toBe('predictable');
    expect(normalizeAiSamplingMode({ topP: 0.55 })).toBe('slightly-predictable');
    expect(normalizeAiSamplingMode({ topP: 0.75 })).toBe('balanced');
    expect(normalizeAiSamplingMode({ topP: 0.88 })).toBe('slightly-creative');
    expect(normalizeAiSamplingMode({ topP: 0.94 })).toBe('creative');
    expect(normalizeAiSamplingMode({ topP: 0.99 })).toBe('most-creative');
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
    const nativeSession = {
      prompt(
        this: unknown,
        input: string,
        opts?: { signal?: AbortSignal; responseConstraint?: object },
      ): Promise<string> {
        if (this !== nativeSession) {
          throw new TypeError('Illegal invocation');
        }
        return promptSpy(input, opts);
      },
      destroy: destroySpy,
    };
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
        return nativeSession;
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
    expect(createSpy).toHaveBeenCalledTimes(1);
    const createArgs = createSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(createArgs).toEqual(
      expect.objectContaining({
        initialPrompts: [{ role: 'system', content: 'Be concise' }],
        signal: controller.signal,
      }),
    );
    expect(createArgs).not.toHaveProperty('systemPrompt');

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Hi', { signal: controller.signal })) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['Hello user']);

    const schema = { type: 'object', properties: { budget: { type: 'number' } } };
    const structured = await session.promptStructured<{ budget: number }>(
      'Extract budget',
      schema,
      { signal: controller.signal },
    );
    expect(structured).toEqual({ budget: 250 });
    expect(promptSpy).toHaveBeenLastCalledWith('Extract budget', {
      responseConstraint: schema,
      signal: controller.signal,
    });

    session.destroy();
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it('passes only systemPrompt to legacy globalThis.ai.languageModel.create()', async () => {
    const createSpy = vi.fn().mockResolvedValue({
      prompt: vi.fn().mockResolvedValue('ok'),
      destroy: vi.fn(),
    });

    setGlobalAi({
      languageModel: {
        capabilities: vi.fn().mockResolvedValue({ available: 'readily' }),
        create: createSpy,
      },
    });

    const provider = createBuiltInPromptProvider('browser');
    await provider.createSession({ systemPrompt: 'Legacy assistant' });

    expect(createSpy).toHaveBeenCalledTimes(1);
    const createArgs = createSpy.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(createArgs).toEqual({ systemPrompt: 'Legacy assistant' });
    expect(createArgs).not.toHaveProperty('initialPrompts');
  });

  it('passes neither systemPrompt nor initialPrompts when systemPrompt is omitted or empty', async () => {
    const createSpy = vi.fn().mockResolvedValue({
      prompt: vi.fn().mockResolvedValue('ok'),
      destroy: vi.fn(),
    });

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: createSpy,
    });

    const provider = createBuiltInPromptProvider('browser');
    await provider.createSession({});
    await provider.createSession({ systemPrompt: '' });

    expect(createSpy).toHaveBeenNthCalledWith(1, {});
    expect(createSpy).toHaveBeenNthCalledWith(2, {});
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

  it('forwards initialPrompts, samplingMode, expectedInputs, and expectedOutputs to availability() and create()', async () => {
    const availabilitySpy = vi.fn().mockResolvedValue('available');
    const createSpy = vi.fn().mockResolvedValue({
      prompt: vi.fn().mockResolvedValue('ok'),
      destroy: vi.fn(),
    });

    setGlobalLanguageModel({
      availability: availabilitySpy,
      create: createSpy,
    });

    const provider = createBuiltInPromptProvider('browser');
    const samplingMode = { mode: 'top-k' as const, topK: 5, temperature: 0.7 };
    const expectedInputs = [{ type: 'text' as const, languages: ['en'] }];
    const expectedOutputs = [{ type: 'text' as const, languages: ['en'] }];

    await expect(
      provider.availability({ samplingMode, expectedInputs, expectedOutputs }),
    ).resolves.toBe('available');
    expect(availabilitySpy).toHaveBeenCalledWith({
      samplingMode: 'balanced',
      expectedInputs,
      expectedOutputs,
    });

    await provider.createSession({
      systemPrompt: 'System instructions',
      initialPrompts: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: 'Hi there' },
      ],
      samplingMode,
      expectedInputs,
      expectedOutputs,
    });

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        initialPrompts: [
          { role: 'system', content: 'System instructions' },
          { role: 'user', content: 'Hello' },
          { role: 'assistant', content: 'Hi there' },
        ],
        samplingMode: 'balanced',
        expectedInputs,
        expectedOutputs,
      }),
    );
    expect(createSpy.mock.calls[0]?.[0]).not.toHaveProperty('systemPrompt');

    // Does not duplicate leading system message when initialPrompts already starts with one.
    await provider.createSession({
      systemPrompt: 'Fallback system',
      initialPrompts: [
        { role: 'system', content: 'Explicit system' },
        { role: 'user', content: 'Question' },
      ],
    });

    expect(createSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        initialPrompts: [
          { role: 'system', content: 'Explicit system' },
          { role: 'user', content: 'Question' },
        ],
      }),
    );
  });

  it('maps explicit and registered tools to native Prompt API declarations and runs registered tools inside DI', async () => {
    interface CapturedTool {
      name: string;
      description: string;
      inputSchema: object;
      execute: (args: unknown) => unknown;
    }

    let capturedTools: CapturedTool[] = [];
    const createSpy = vi.fn().mockImplementation(async (opts: { tools?: CapturedTool[] }) => {
      capturedTools = opts.tools ?? [];
      return {
        prompt: vi.fn().mockResolvedValue('done'),
        destroy: vi.fn(),
      };
    });

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: createSpy,
    });

    TestBed.configureTestingModule({});
    const registry = TestBed.inject(AiToolRegistry);
    const injector = TestBed.inject(Injector);
    registry.clear();

    const priceTool = defineAiTool({
      name: 'format_price',
      description: 'Formats an amount with the injected currency',
      inputSchema: {
        type: 'object',
        properties: { amount: { type: 'number' } },
        required: ['amount'],
      } as const,
      execute: ({ amount }) => `${amount} ${inject(PricingService).currency}`,
    }) as unknown as AnyAiToolDescriptor;

    registry.register(priceTool, injector);

    const provider = createBuiltInPromptProvider('browser', registry);
    await provider.createSession({ tools: 'registered' });

    expect(capturedTools).toHaveLength(1);
    expect(capturedTools[0]).toMatchObject({
      name: 'format_price',
      description: 'Formats an amount with the injected currency',
      inputSchema: {
        type: 'object',
        properties: { amount: { type: 'number' } },
        required: ['amount'],
      },
    });
    await expect(capturedTools[0].execute({ amount: 99 })).resolves.toBe('99 USD');

    const explicitTool = defineAiTool({
      name: 'ping',
      description: 'Returns pong',
      execute: () => 'pong',
    }) as unknown as AnyAiToolDescriptor;

    await provider.createSession({ tools: [explicitTool] });
    expect(capturedTools).toHaveLength(1);
    expect(capturedTools[0].inputSchema).toEqual({ type: 'object', properties: {} });
    expect(capturedTools[0].execute({})).toBe('pong');
  });

  it('wraps contextUsage, contextWindow, measureContextUsage, append, contextoverflow, and clone with feature checks', async () => {
    const overflowListeners = new Set<() => void>();
    const clonedDestroySpy = vi.fn();
    const clonedNativeSession = {
      contextUsage: 120,
      contextWindow: 4096,
      prompt: vi.fn().mockResolvedValue('Cloned reply'),
      destroy: clonedDestroySpy,
    };

    const nativeSession = {
      contextUsage: 50,
      contextWindow: 4096,
      prompt: vi.fn().mockImplementation(async () => {
        nativeSession.contextUsage = 120;
        return 'Main reply';
      }),
      measureContextUsage: vi.fn().mockResolvedValue(35),
      append: vi.fn().mockImplementation(async () => {
        nativeSession.contextUsage = 155;
      }),
      addEventListener: vi.fn((type: string, listener: () => void) => {
        if (type === 'contextoverflow') {
          overflowListeners.add(listener);
        }
      }),
      removeEventListener: vi.fn((type: string, listener: () => void) => {
        if (type === 'contextoverflow') {
          overflowListeners.delete(listener);
        }
      }),
      clone: vi.fn().mockResolvedValue(clonedNativeSession),
      destroy: vi.fn(),
    };

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue(nativeSession),
    });

    const provider = createBuiltInPromptProvider('browser');
    const session = await provider.createSession({});

    expect(session.contextUsage).toBe(50);
    expect(session.contextWindow).toBe(4096);

    await expect(session.measureContextUsage?.('Check length')).resolves.toBe(35);
    await session.prompt('Hello');
    expect(session.contextUsage).toBe(120);

    await session.append?.([{ role: 'user', content: 'Extra context' }]);
    expect(session.contextUsage).toBe(155);

    const overflowSpy = vi.fn();
    const unsubscribe = session.onContextOverflow?.(overflowSpy);
    expect(overflowListeners.size).toBe(1);
    for (const listener of overflowListeners) {
      listener();
    }
    expect(overflowSpy).toHaveBeenCalledTimes(1);

    unsubscribe?.();
    expect(overflowListeners.size).toBe(0);

    const cloned = await session.clone?.();
    expect(cloned).toBeDefined();
    expect(cloned?.contextUsage).toBe(120);
    expect(cloned?.contextWindow).toBe(4096);
    await expect(cloned?.prompt('Branch')).resolves.toBe('Cloned reply');
    cloned?.destroy();
    expect(clonedDestroySpy).toHaveBeenCalledTimes(1);
  });

  it('gracefully omits unsupported optional methods on older Chrome builds and falls back to legacy quota properties', async () => {
    const legacySession = {
      inputUsage: 10,
      inputQuota: 1024,
      measureInputUsage: vi.fn().mockResolvedValue(12),
      prompt: vi.fn().mockResolvedValue('Legacy ok'),
      destroy: vi.fn(),
    };

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue(legacySession),
    });

    const provider = createBuiltInPromptProvider('browser');
    const session = await provider.createSession({});

    expect(session.contextUsage).toBe(10);
    expect(session.contextWindow).toBe(1024);
    await expect(session.measureContextUsage?.('Legacy input')).resolves.toBe(12);
    expect(session.append).toBeUndefined();
    expect(session.onContextOverflow).toBeUndefined();
    expect(session.clone).toBeUndefined();
  });

  it('forwards responseConstraint and AbortSignal in promptStructuredStreaming and yields partial objects', async () => {
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      yield '{"title":"Ang';
      yield 'ular","count":2';
      yield '2}';
    });
    const createSpy = vi.fn().mockResolvedValue({
      prompt: vi.fn(),
      promptStreaming: promptStreamingSpy,
      destroy: vi.fn(),
    });

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: createSpy,
    });

    const schema = {
      type: 'object',
      properties: { title: { type: 'string' }, count: { type: 'number' } },
      required: ['title'],
    } as const;
    const provider = createBuiltInPromptProvider('browser');
    const session = await provider.createSession({});
    const controller = new AbortController();

    const results: unknown[] = [];
    if (session.promptStructuredStreaming) {
      for await (const item of session.promptStructuredStreaming('Extract', schema, {
        signal: controller.signal,
      })) {
        results.push(item);
      }
    }

    expect(promptStreamingSpy).toHaveBeenCalledWith('Extract', {
      responseConstraint: schema,
      signal: controller.signal,
    });
    expect(results).toEqual([
      { title: 'Ang' },
      { title: 'Angular', count: 2 },
      { title: 'Angular', count: 22 },
    ]);
  });

  it('falls back to native prompt in promptStructuredStreaming when native promptStreaming is absent', async () => {
    const promptSpy = vi.fn().mockResolvedValue('{"title":"Fallback","count":1}');
    const createSpy = vi.fn().mockResolvedValue({
      prompt: promptSpy,
      destroy: vi.fn(),
    });

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: createSpy,
    });

    const schema = { type: 'object', properties: { title: { type: 'string' } } } as const;
    const provider = createBuiltInPromptProvider('browser');
    const session = await provider.createSession({});
    const controller = new AbortController();

    const results: unknown[] = [];
    if (session.promptStructuredStreaming) {
      for await (const item of session.promptStructuredStreaming('Extract', schema, {
        signal: controller.signal,
      })) {
        results.push(item);
      }
    }

    expect(promptSpy).toHaveBeenCalledWith('Extract', {
      responseConstraint: schema,
      signal: controller.signal,
    });
    expect(results).toEqual([{ title: 'Fallback', count: 1 }]);
  });

  it('skips unchanged snapshots, runs at most 1 strict JSON.parse at stream end, and throws on malformed output', async () => {
    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      const promptStreamingSpy = vi
        .fn()
        .mockImplementationOnce(async function* () {
          yield '{"title":"Ang';
          yield '",';
          yield '"cou';
          yield 'nt":';
          yield '42';
          yield '}  ';
        })
        .mockImplementationOnce(async function* () {
          yield '```json\n';
          yield '{"title":"Fenced"}';
          yield '\n```';
        });

      setGlobalLanguageModel({
        availability: vi.fn().mockResolvedValue('available'),
        create: vi.fn().mockResolvedValue({
          prompt: vi.fn(),
          promptStreaming: promptStreamingSpy,
          destroy: vi.fn(),
        }),
      });

      const provider = createBuiltInPromptProvider('browser');
      const session = await provider.createSession({});
      const schema = {
        type: 'object',
        properties: { title: { type: 'string' }, count: { type: 'number' } },
      } as const;

      const results: Array<Record<string, unknown>> = [];
      for await (const item of session.promptStructuredStreaming!<Record<string, unknown>>(
        'Extract',
        schema,
      )) {
        results.push(item);
      }

      // Only yields when the partial snapshot actually changes, with immutable snapshots.
      expect(results).toEqual([{ title: 'Ang' }, { title: 'Ang', count: 42 }]);
      expect(results[0]).not.toBe(results[1]);
      // Exactly 1 strict JSON.parse call at stream completion.
      expect(parseSpy).toHaveBeenCalledTimes(1);

      parseSpy.mockClear();
      const fencedResults: unknown[] = [];
      await expect(async () => {
        for await (const item of session.promptStructuredStreaming!('Extract fenced', schema)) {
          fencedResults.push(item);
        }
      }).rejects.toThrow(SyntaxError);
      expect(fencedResults).toEqual([]);
      // Zero retries during streaming; only the single final strict validation throws.
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('forwards multimodal AiPromptInput (image, audio, assistant prefix) and W3C samplingMode presets to native API', async () => {
    const availabilitySpy = vi.fn().mockResolvedValue('available');
    const promptSpy = vi
      .fn()
      .mockResolvedValueOnce('A red square')
      .mockResolvedValueOnce('{"label":"square"}');
    const promptStreamingSpy = vi
      .fn()
      .mockImplementationOnce(async function* () {
        yield 'Transcribed ';
        yield 'audio';
      })
      .mockImplementationOnce(async function* () {
        yield '{"label":"sq';
        yield 'uare"}';
      });
    const createSpy = vi.fn().mockResolvedValue({
      prompt: promptSpy,
      promptStreaming: promptStreamingSpy,
      destroy: vi.fn(),
    });

    setGlobalLanguageModel({
      availability: availabilitySpy,
      create: createSpy,
    });

    const provider = createBuiltInPromptProvider('browser');
    const expectedInputs = [{ type: 'image' as const }, { type: 'audio' as const }];

    await expect(
      provider.availability({ samplingMode: 'predictable', expectedInputs }),
    ).resolves.toBe('available');
    expect(availabilitySpy).toHaveBeenCalledWith({
      samplingMode: 'predictable',
      expectedInputs,
    });

    const session = await provider.createSession({
      samplingMode: 'predictable',
      expectedInputs,
    });
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        samplingMode: 'predictable',
        expectedInputs,
      }),
    );

    const imageBytes = new Uint8Array([137, 80, 78, 71]);
    const audioBlob = new Blob(['RIFF'], { type: 'audio/wav' });
    const multimodalPrompt: AiPromptInput = [
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Describe the image and audio' },
          { type: 'image', value: imageBytes },
          { type: 'audio', value: audioBlob },
        ],
      },
      { role: 'assistant', content: '{', prefix: true },
    ];

    await expect(session.prompt(multimodalPrompt)).resolves.toBe('A red square');
    expect(promptSpy).toHaveBeenNthCalledWith(1, multimodalPrompt, undefined);

    const streamedChunks: string[] = [];
    for await (const chunk of session.promptStreaming(multimodalPrompt)) {
      streamedChunks.push(chunk);
    }
    expect(streamedChunks).toEqual(['Transcribed ', 'audio']);
    expect(promptStreamingSpy).toHaveBeenNthCalledWith(1, multimodalPrompt, undefined);

    const schema = { type: 'object', properties: { label: { type: 'string' } } } as const;
    await expect(session.promptStructured(multimodalPrompt, schema)).resolves.toEqual({
      label: 'square',
    });
    expect(promptSpy).toHaveBeenNthCalledWith(2, multimodalPrompt, { responseConstraint: schema });

    const partials: unknown[] = [];
    if (session.promptStructuredStreaming) {
      for await (const item of session.promptStructuredStreaming(multimodalPrompt, schema)) {
        partials.push(item);
      }
    }
    expect(promptStreamingSpy).toHaveBeenNthCalledWith(2, multimodalPrompt, {
      responseConstraint: schema,
    });
    expect(partials).toEqual([{ label: 'sq' }, { label: 'square' }]);
  });

  it('validates promptStructured and promptStructuredStreaming payloads against JSON Schema and Standard Schema', async () => {
    const promptSpy = vi
      .fn()
      .mockResolvedValueOnce('{"title":"NoCount"}')
      .mockResolvedValueOnce('{"name":"Ada"}');
    const promptStreamingSpy = vi.fn().mockImplementation(async function* () {
      yield '{"title":"Streamed",';
      yield '"count":"wrong"}';
    });

    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue({
        prompt: promptSpy,
        promptStreaming: promptStreamingSpy,
        destroy: vi.fn(),
      }),
    });

    const provider = createBuiltInPromptProvider('browser');
    const session = await provider.createSession({});

    const strictSchema = {
      type: 'object',
      properties: { title: { type: 'string' }, count: { type: 'number' } },
      required: ['title', 'count'],
    } as const;

    await expect(session.promptStructured('Extract', strictSchema)).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );

    await expect(async () => {
      for await (const _item of session.promptStructuredStreaming!(
        'Extract stream',
        strictSchema,
      )) {
        // consume stream
      }
    }).rejects.toBeInstanceOf(AiSchemaValidationError);

    const standardSchema: StandardSchemaV1<{ name: string }, { name: string; upper: string }> = {
      '~standard': {
        version: 1,
        vendor: 'zod',
        validate(value) {
          if (
            typeof value === 'object' &&
            value !== null &&
            typeof (value as { name?: unknown }).name === 'string'
          ) {
            const name = (value as { name: string }).name;
            return { value: { name, upper: name.toUpperCase() } };
          }
          return { issues: [{ message: 'Expected name string', path: ['name'] }] };
        },
      },
    };

    await expect(session.promptStructured('Extract person', standardSchema)).resolves.toEqual({
      name: 'Ada',
      upper: 'ADA',
    });
    expect(promptSpy).toHaveBeenNthCalledWith(2, 'Extract person', {
      responseConstraint: { type: 'object' },
    });
  });

  it('validates explicit tool arguments before invoking tool.execute on mapped native tools', async () => {
    let capturedTools: { name: string; execute: (args: unknown) => unknown }[] = [];
    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn(
        async (opts: { tools?: { name: string; execute: (args: unknown) => unknown }[] }) => {
          capturedTools = opts.tools ?? [];
          return { prompt: vi.fn().mockResolvedValue('ok') };
        },
      ),
    });

    const calls: unknown[] = [];
    const setRoleTool = defineAiTool({
      name: 'set_role',
      description: 'Sets a user role to viewer or editor',
      inputSchema: {
        type: 'object',
        properties: { role: { type: 'string', enum: ['viewer', 'editor'] } },
        required: ['role'],
      } as const,
      execute: (args) => {
        calls.push(args);
        return { assigned: args.role };
      },
    }) as unknown as AnyAiToolDescriptor;

    const provider = createBuiltInPromptProvider('browser');
    await provider.createSession({ tools: [setRoleTool] });

    expect(capturedTools).toHaveLength(1);
    await expect(capturedTools[0].execute({ role: 'admin' })).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(calls).toHaveLength(0);

    await expect(capturedTools[0].execute({ role: 'viewer' })).resolves.toEqual({
      assigned: 'viewer',
    });
    expect(calls).toEqual([{ role: 'viewer' }]);
  });

  it('records durationMs and timeToFirstTokenMs on lastTurnUsage while leaving unavailable token fields undefined', async () => {
    setGlobalLanguageModel({
      availability: vi.fn().mockResolvedValue('available'),
      create: vi.fn().mockResolvedValue({
        contextUsage: 42,
        contextWindow: 4096,
        prompt: vi.fn().mockResolvedValue('Unary reply'),
        promptStreaming: vi.fn().mockImplementation(async function* () {
          yield 'Stream ';
          yield 'reply';
        }),
        destroy: vi.fn(),
      }),
    });

    const provider = createBuiltInPromptProvider('browser');
    const session = await provider.createSession({});

    expect(session.lastTurnUsage).toBeUndefined();
    expect(session.cumulativeUsage).toBeUndefined();

    await expect(session.prompt('Hello')).resolves.toBe('Unary reply');
    expect(session.contextUsage).toBe(42);
    expect(session.contextWindow).toBe(4096);
    expect(session.lastTurnUsage?.durationMs).toBeGreaterThanOrEqual(0);
    expect(session.lastTurnUsage?.timeToFirstTokenMs).toBeGreaterThanOrEqual(0);
    expect(session.lastTurnUsage?.inputTokens).toBeUndefined();
    expect(session.lastTurnUsage?.outputTokens).toBeUndefined();
    expect(session.lastTurnUsage?.totalTokens).toBeUndefined();
    expect(session.cumulativeUsage).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      turnCount: 1,
    });

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Stream me')) {
      chunks.push(chunk);
    }
    expect(chunks).toEqual(['Stream ', 'reply']);
    expect(session.lastTurnUsage?.durationMs).toBeGreaterThanOrEqual(0);
    expect(session.lastTurnUsage?.timeToFirstTokenMs).toBeGreaterThanOrEqual(0);
    expect(session.lastTurnUsage?.inputTokens).toBeUndefined();
    expect(session.lastTurnUsage?.outputTokens).toBeUndefined();
    expect(session.lastTurnUsage?.totalTokens).toBeUndefined();
    expect(session.cumulativeUsage?.turnCount).toBe(2);
  });
});
