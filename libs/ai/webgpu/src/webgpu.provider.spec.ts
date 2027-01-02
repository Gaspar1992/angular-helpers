import { describe, expect, it, vi } from 'vitest';
import {
  createWebGpuProvider,
  type TransformersModuleLike,
  type WebLlmEngineLike,
  type WebLlmModuleLike,
} from './index';

function createMockNavigator(hasAdapter = true) {
  return {
    gpu: {
      requestAdapter: vi.fn().mockResolvedValue(hasAdapter ? { name: 'mock-gpu' } : null),
    },
  };
}

describe('@angular-helpers/ai/webgpu', () => {
  it('reports unavailable during SSR or when navigator.gpu / adapter is absent', async () => {
    const ssrProvider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: null,
    });
    expect(await ssrProvider.availability()).toBe('unavailable');
    await expect(ssrProvider.createSession({})).rejects.toThrow(/WebGPU.*unavailable/i);

    const noGpuProvider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: {},
    });
    expect(await noGpuProvider.availability()).toBe('unavailable');

    const noAdapterProvider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: createMockNavigator(false),
    });
    expect(await noAdapterProvider.availability()).toBe('unavailable');
  });

  it('emits download progress and streams tokens through a mocked WebLLM runtime', async () => {
    const interruptGenerate = vi.fn();
    const mockEngine: WebLlmEngineLike = {
      chat: {
        completions: {
          create: vi.fn().mockImplementation(async (req: Record<string, unknown>) => {
            if (req['stream']) {
              return {
                async *[Symbol.asyncIterator]() {
                  yield { choices: [{ delta: { content: 'Hello ' } }] };
                  yield {
                    choices: [{ delta: { content: 'WebGPU!' }, finish_reason: 'stop' }],
                    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
                  };
                },
              };
            }
            return {
              choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
            };
          }),
        },
      },
      interruptGenerate,
    };

    const loadRuntime = vi.fn(async (): Promise<WebLlmModuleLike> => ({
      CreateMLCEngine: async (_model, cfg) => {
        cfg?.initProgressCallback?.({ progress: 0.25, text: 'Downloading shards' });
        cfg?.initProgressCallback?.({ progress: 0.75, text: 'Compiling shaders' });
        return mockEngine;
      },
    }));

    const provider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      runtime: 'webllm',
      contextWindow: 4096,
      navigator: createMockNavigator(true),
      loadRuntime,
    });

    expect(await provider.availability()).toBe('downloadable');

    const progressEvents: number[] = [];
    const session = await provider.createSession({ systemPrompt: 'You are local.' }, (pct) =>
      progressEvents.push(pct),
    );

    expect(progressEvents).toEqual([25, 75, 100]);
    expect(await provider.availability()).toBe('available');

    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Hello ', 'WebGPU!']);
    expect(session.inputTokens).toBe(10);
    expect(session.outputTokens).toBe(5);
    expect(session.contextUsage).toBe(15);
    expect(session.contextWindow).toBe(4096);
    expect(session.finishReason).toBe('stop');

    const structured = await session.promptStructured<{ ok: boolean }>('Check', {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
      required: ['ok'],
    });
    expect(structured).toEqual({ ok: true });
  });

  it('handles abort signals during streaming and calls interruptGenerate()', async () => {
    const interruptGenerate = vi.fn();
    const controller = new AbortController();

    const mockEngine: WebLlmEngineLike = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            async *[Symbol.asyncIterator]() {
              yield { choices: [{ delta: { content: 'Part 1 ' } }] };
              controller.abort();
              yield { choices: [{ delta: { content: 'Part 2' } }] };
            },
          }),
        },
      },
      interruptGenerate,
    };

    const provider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: createMockNavigator(true),
      engine: mockEngine,
    });

    const session = await provider.createSession({});
    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Stream', { signal: controller.signal })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Part 1 ']);
    expect(interruptGenerate).toHaveBeenCalledTimes(1);
  });

  it('supports mocked Transformers.js runtime with progress callbacks and streaming', async () => {
    const loadRuntime = vi.fn(async (): Promise<TransformersModuleLike> => ({
      pipeline: async (_task, _model, opts) => {
        opts?.progress_callback?.({ progress: 40 });
        opts?.progress_callback?.({ loaded: 80, total: 100 });
        return async () => [
          { generated_text: [{ role: 'assistant', content: 'Transformers reply' }] },
        ];
      },
    }));

    const provider = createWebGpuProvider({
      model: 'onnx-community/Qwen2.5-0.5B-Instruct',
      runtime: 'transformers',
      dtype: 'q4f16',
      navigator: createMockNavigator(true),
      loadRuntime,
    });

    const progress: number[] = [];
    const session = await provider.createSession({}, (pct) => progress.push(pct));
    expect(progress).toEqual([40, 80, 100]);

    const reply = await session.prompt('Hello');
    expect(reply).toBe('Transformers reply');
    expect(session.finishReason).toBe('stop');
  });

  it('reports unavailable for unsupported non-text expectedInputs', async () => {
    const provider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: createMockNavigator(true),
    });

    expect(await provider.availability({ expectedInputs: [{ type: 'audio' }] })).toBe(
      'unavailable',
    );
    expect(await provider.availability({ expectedInputs: [{ type: 'text' }] })).toBe(
      'downloadable',
    );
  });

  it('supports append, clone, destroy, usage getters, structured streaming, and sampling modes', async () => {
    const createFn = vi.fn().mockImplementation(async (req: Record<string, unknown>) => {
      if (req['stream']) {
        return {
          async *[Symbol.asyncIterator]() {
            yield { choices: [{ delta: { content: '{"name":' } }] };
            yield {
              choices: [{ delta: { content: '"Ada"}' }, finish_reason: 'length' }],
              usage: { prompt_tokens: 4, completion_tokens: 3 },
            };
          },
        };
      }
      return {
        choices: [{ message: { content: '{"name":"Grace"' }, finish_reason: 'content_filter' }],
        usage: { prompt_tokens: 2, completion_tokens: 2 },
      };
    });

    const mockEngine: WebLlmEngineLike = {
      chat: { completions: { create: createFn } },
    };

    const provider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: createMockNavigator(true),
      engine: mockEngine,
    });

    const session = await provider.createSession({
      initialPrompts: [{ role: 'user', content: [{ type: 'text', value: 'Seed' }] }],
      samplingMode: 'greedy',
    });

    await session.append({ role: 'assistant', content: 'Noted' });

    const snapshots: Array<{ name?: string }> = [];
    for await (const snap of session.promptStructuredStreaming<{ name: string }>(
      { role: 'user', content: 'Who?' },
      { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    )) {
      snapshots.push(snap);
    }
    expect(snapshots[snapshots.length - 1]).toEqual({ name: 'Ada' });
    expect(session.finishReason).toBe('length');
    expect(session.totalTokens).toBe(7);
    expect(session.lastTurnUsage?.totalTokens).toBe(7);
    expect(session.cumulativeUsage?.turnCount).toBe(1);

    // Partial JSON recovery path in promptStructured
    const partialRecovered = await session.promptStructured<{ name: string }>('Recover', {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    });
    expect(partialRecovered).toEqual({ name: 'Grace' });
    expect(session.finishReason).toBe('content-filter');

    const cloned = await session.clone();
    expect(cloned).toBeDefined();
    session.destroy();
    await expect(session.prompt('After destroy')).rejects.toThrow(/destroyed/i);
    await expect(session.append('After destroy')).rejects.toThrow(/destroyed/i);
    await expect(session.clone()).rejects.toThrow(/destroyed/i);

    // Exercise additional sampling modes
    for (const samplingMode of [
      'predictable',
      'slightly-predictable',
      'balanced',
      'slightly-creative',
      'creative',
      'most-creative',
      { mode: 'greedy' as const },
      { temperature: 0.5 },
    ]) {
      const s = await provider.createSession({ samplingMode });
      await s.prompt('Ping');
    }
  });

  it('handles Transformers.js streaming, output shapes, structured fallback, and invalid JSON', async () => {
    const responses: unknown[] = [
      {
        async *[Symbol.asyncIterator]() {
          yield 'Chunk1 ';
          yield 'Chunk2';
        },
      },
      'Plain string reply',
      [{ generated_text: 'Array string reply' }],
      { generated_text: 'Object generated_text reply' },
      { text: 'Object text reply' },
      'not-json-at-all!!!',
    ];
    let idx = 0;

    const provider = createWebGpuProvider({
      model: 'onnx-community/Qwen2.5-0.5B-Instruct',
      runtime: 'transformers',
      navigator: createMockNavigator(true),
      checkAdapter: false,
      pipeline: async () => responses[idx++],
    });

    const session = await provider.createSession({ samplingMode: 'balanced' });

    const streamed: string[] = [];
    for await (const chunk of session.promptStreaming('Hi')) {
      streamed.push(chunk);
    }
    expect(streamed).toEqual(['Chunk1 ', 'Chunk2']);
    expect(await session.prompt('2')).toBe('Plain string reply');
    expect(await session.prompt('3')).toBe('Array string reply');
    expect(await session.prompt('4')).toBe('Object generated_text reply');
    expect(await session.prompt('5')).toBe('Object text reply');
    await expect(
      session.promptStructured('6', { type: 'object', properties: { a: { type: 'string' } } }),
    ).rejects.toThrow(/invalid JSON/i);
  });

  it('reports downloading during concurrent init and handles abort/error edge cases', async () => {
    let resolveLoad!: (mod: WebLlmModuleLike) => void;
    const loadPromise = new Promise<WebLlmModuleLike>((resolve) => {
      resolveLoad = resolve;
    });

    const provider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: createMockNavigator(true),
      loadRuntime: () => loadPromise,
    });

    const sessionPromise = provider.createSession({});
    // Give microtask a tick so pendingLoad is initialized
    await Promise.resolve();
    expect(await provider.availability()).toBe('downloading');

    resolveLoad({
      CreateMLCEngine: async () => ({
        chat: {
          completions: {
            create: async () => ({
              choices: [{ message: { content: 'ok' }, finish_reason: 'custom_reason' }],
            }),
          },
        },
      }),
    });

    const session = await sessionPromise;
    expect(await session.prompt('Hi')).toBe('ok');
    expect(session.finishReason).toBe('other');

    // Pre-aborted signal on createSession and prompt
    const abortedController = new AbortController();
    abortedController.abort('cancelled');
    await expect(provider.createSession({ signal: abortedController.signal })).rejects.toThrow(
      /cancelled/,
    );
    await expect(session.prompt('Hi', { signal: abortedController.signal })).rejects.toThrow(
      /cancelled/,
    );
    expect(await provider.availability({ signal: abortedController.signal })).toBe('unavailable');

    // Throwing requestAdapter
    const throwingProvider = createWebGpuProvider({
      model: 'Llama-3.2-1B-Instruct-q4f16_1-MLC',
      navigator: {
        gpu: {
          requestAdapter: vi.fn().mockRejectedValue(new Error('GPU blocked')),
        },
      },
    });
    expect(await throwingProvider.availability()).toBe('unavailable');

    // Invalid runtime exports
    const badWebLlm = createWebGpuProvider({
      model: 'm',
      runtime: 'webllm',
      navigator: createMockNavigator(true),
      loadRuntime: async () => ({}),
    });
    await expect(badWebLlm.createSession({})).rejects.toThrow(/CreateMLCEngine/);

    const badTransformers = createWebGpuProvider({
      model: 'm',
      runtime: 'transformers',
      navigator: createMockNavigator(true),
      loadRuntime: async () => ({}),
    });
    await expect(badTransformers.createSession({})).rejects.toThrow(/pipeline/);
  });
});
