import { ReadableStream } from 'node:stream/web';
import { describe, expect, it, vi } from 'vitest';
import { defineAiTool } from '@angular-helpers/ai';
import { AiProviderStreamError, createVercelAiProvider, vercelAiWireDriver } from '../index';

describe('vercelAiWireDriver', () => {
  it('supports Vercel AI SDK v5 UI Message Stream via header negotiation (text, tool calls, usage, auth)', async () => {
    let seenHeaders: Record<string, string> = {};
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders = (init?.headers as Record<string, string>) ?? {};
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const events = [
            'data: {"type":"start","messageId":"msg_1"}\n\n',
            'data: {"type":"text-delta","id":"t1","delta":"Hola "}\n\n',
            'data: {"type":"text-delta","id":"t1","delta":"mundo"}\n\n',
            'data: {"type":"tool-input-start","toolCallId":"call_v5","toolName":"getWeather"}\n\n',
            'data: {"type":"tool-input-available","toolCallId":"call_v5","toolName":"getWeather","input":{"city":"Madrid"}}\n\n',
            'data: {"type":"finish","messageMetadata":{"usage":{"inputTokens":20,"outputTokens":14,"totalTokens":34}}}\n\n',
            'data: [DONE]\n\n',
          ];
          for (const chunk of events) {
            controller.enqueue(encoder.encode(chunk));
          }
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream',
          'x-vercel-ai-ui-message-stream': 'v1',
        },
      });
    });

    const provider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat',
      model: 'gpt-4.1-mini',
      getAuthHeaders: async () => ({ Authorization: 'Bearer bff-token' }),
      contextWindow: 128000,
      body: { chatId: 'chat-42' },
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession();
    const streamed: string[] = [];
    for await (const chunk of session.promptStreaming!('Saluda')) {
      streamed.push(chunk);
    }

    expect(streamed.join('')).toBe('Hola mundo');
    expect(seenHeaders['Authorization']).toBe('Bearer bff-token');
    expect(seenBody['chatId']).toBe('chat-42');
    expect(seenBody['model']).toBe('gpt-4.1-mini');
    expect(session.contextUsage).toBe(34);
    expect(session.contextWindow).toBe(128000);

    // Also verifies tool calls and usage extraction in promptToolTurn against SSE BFF response.
    const turnResult = await session.promptToolTurn!({
      messages: [{ id: 'u1', role: 'user', content: 'Weather in Madrid?', createdAt: new Date(0) }],
      tools: [
        defineAiTool({
          name: 'getWeather',
          description: 'Get weather by city',
          inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
          execute: async () => ({ temp: 22 }),
        }),
      ],
    });

    expect(turnResult.text).toBe('Hola mundo');
    expect(turnResult.toolCalls).toEqual([
      { id: 'call_v5', name: 'getWeather', args: { city: 'Madrid' } },
    ]);
  });

  it('supports Vercel AI SDK v4 Data Stream via response-header negotiation and explicit protocol', async () => {
    const makeV4Response = (includeHeader: boolean): Response => {
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const lines = [
            'f:{"messageId":"msg_v4"}\n',
            '0:"Weather: "\n',
            '0:"sunny"\n',
            '9:{"toolCallId":"call_v4","toolName":"lookupForecast","args":{"city":"Seville"}}\n',
            'd:{"finishReason":"tool-calls","usage":{"promptTokens":15,"completionTokens":9}}\n',
          ];
          for (const line of lines) {
            controller.enqueue(encoder.encode(line));
          }
          controller.close();
        },
      });
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          ...(includeHeader ? { 'x-vercel-ai-data-stream': 'v1' } : {}),
        },
      });
    };

    // 1. Auto-negotiated via x-vercel-ai-data-stream header
    const autoProvider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat-v4',
      contextWindow: 64000,
      fetch: vi.fn(async () => makeV4Response(true)) as typeof fetch,
    });
    const autoSession = await autoProvider.createSession();
    const textChunks: string[] = [];
    for await (const chunk of autoSession.promptStreaming!('Forecast?')) {
      textChunks.push(chunk);
    }
    expect(textChunks.join('')).toBe('Weather: sunny');
    expect(autoSession.contextUsage).toBe(24);
    expect(autoSession.contextWindow).toBe(64000);

    // 2. Explicit protocol: 'data-stream' without needing response headers
    const explicitProvider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat-v4',
      protocol: 'data-stream',
      fetch: vi.fn(async () => makeV4Response(false)) as typeof fetch,
    });
    const explicitSession = await explicitProvider.createSession();
    const toolTurn = await explicitSession.promptToolTurn!({
      messages: [{ id: 'u1', role: 'user', content: 'Check Seville', createdAt: new Date(0) }],
      tools: [],
    });

    expect(toolTurn.text).toBe('Weather: sunny');
    expect(toolTurn.toolCalls).toEqual([
      { id: 'call_v4', name: 'lookupForecast', args: { city: 'Seville' } },
    ]);
    expect(explicitSession.contextUsage).toBe(24);
    expect(vercelAiWireDriver.id).toBe('vercel-ai');
  });

  it('covers vercelAiWireDriver format negotiation, request mapping, and frame parsing edge cases', () => {
    const baseConfig = { url: 'https://bff.example.test/chat', contextWindow: 32000 };

    // resolveStreamFormat branches
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response(''),
        { ...baseConfig, protocol: 'ui-message-stream' },
        true,
      ),
    ).toBe('sse');
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response('', { headers: { 'x-vercel-ai-ui-message-stream': '0' } }),
        baseConfig,
        false,
      ),
    ).toBe('json');
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response('', { headers: { 'content-type': 'text/event-stream' } }),
        baseConfig,
        false,
      ),
    ).toBe('sse');
    expect(
      vercelAiWireDriver.resolveStreamFormat!(
        new Response('', { headers: { 'content-type': 'application/json' } }),
        baseConfig,
        true,
      ),
    ).toBe('json');
    expect(vercelAiWireDriver.resolveStreamFormat!(new Response(''), baseConfig, true)).toBe('sse');
    expect(vercelAiWireDriver.resolveStreamFormat!(new Response(''), baseConfig, false)).toBe(
      'json',
    );

    // buildRequest with apiKey, chatMessages (toolCalls + toolResult), responseConstraint, and custom mapRequest
    const defaultReq = vercelAiWireDriver.buildRequest({
      config: { ...baseConfig, apiKey: 'sk-vercel' },
      messages: [],
      chatMessages: [
        {
          id: 'a1',
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'tc1', name: 'search', args: { q: 'ng' } }],
          createdAt: new Date(0),
        },
        {
          id: 't1',
          role: 'tool',
          content: '{"hits":1}',
          toolResult: { toolCallId: 'tc1', name: 'search', output: { hits: 1 } },
          createdAt: new Date(1),
        },
      ],
      responseConstraint: { type: 'object' },
      stream: false,
    });
    expect(defaultReq.headers).toEqual({ Authorization: 'Bearer sk-vercel' });
    expect(defaultReq.body).toMatchObject({
      stream: false,
      responseConstraint: { type: 'object' },
    });

    const mappedReq = vercelAiWireDriver.buildRequest({
      config: { ...baseConfig, mapRequest: (ctx) => ({ custom: ctx.stream }) },
      messages: [],
      stream: true,
    });
    expect(mappedReq.body).toEqual({ custom: true });

    // parseFrame edge cases: string, data-stream, ui-message-stream, and non-streaming JSON
    expect(vercelAiWireDriver.parseFrame('raw-string', baseConfig)).toBeNull();
    expect(vercelAiWireDriver.parseFrame({ prefix: '0', value: '' }, baseConfig)).toBeNull();
    expect(vercelAiWireDriver.parseFrame({ prefix: '9', value: null }, baseConfig)).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { prefix: '9', value: { name: 'noId', arguments: '{"a":1}' } },
        baseConfig,
      ),
    ).toEqual({ toolCalls: [{ id: '', name: 'noId', args: { a: 1 } }] });
    expect(
      vercelAiWireDriver.parseFrame({ prefix: 'e', value: { usage: {} } }, baseConfig),
    ).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { prefix: 'e', value: { usage: { input_tokens: 4, output_tokens: 6, total_tokens: 10 } } },
        baseConfig,
      ),
    ).toEqual({
      usage: { inputTokens: 4, outputTokens: 6, contextUsage: 10, contextWindow: 32000 },
    });

    expect(
      vercelAiWireDriver.parseFrame({ type: 'text-delta', textDelta: 'hi' }, baseConfig),
    ).toEqual({ text: 'hi' });
    expect(vercelAiWireDriver.parseFrame({ type: 'text-delta', delta: '' }, baseConfig)).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { type: 'tool-call', id: 'id_2', name: 'lookup', args: { k: 'v' } },
        baseConfig,
      ),
    ).toEqual({ toolCalls: [{ id: 'id_2', name: 'lookup', args: { k: 'v' } }] });
    expect(vercelAiWireDriver.parseFrame({ type: 'tool-call', id: 'id_3' }, baseConfig)).toBeNull();
    expect(
      vercelAiWireDriver.parseFrame(
        { type: 'finish-step', totalUsage: { prompt_tokens: 3, completion_tokens: 5 } },
        baseConfig,
      ),
    ).toEqual({ usage: { inputTokens: 3, outputTokens: 5, contextWindow: 32000 } });
    expect(vercelAiWireDriver.parseFrame({ type: 'finish' }, baseConfig)).toBeNull();

    // Non-streaming JSON fallback
    expect(
      vercelAiWireDriver.parseFrame(
        {
          text: 'done',
          toolCalls: [{ toolCallId: 'c1', toolName: 'ping', input: {} }, { invalid: true }],
          usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
        },
        baseConfig,
      ),
    ).toEqual({
      text: 'done',
      toolCalls: [{ id: 'c1', name: 'ping', args: {} }],
      usage: { inputTokens: 2, outputTokens: 3, contextUsage: 5, contextWindow: 32000 },
    });
    expect(vercelAiWireDriver.parseFrame({}, baseConfig)).toBeNull();
  });

  it('rejects streams with AiProviderStreamError on v4 3: and v5 type: error frames', async () => {
    const encoder = new TextEncoder();

    const makeV4ErrorResponse = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('0:"Partial v4"\n'));
            controller.enqueue(encoder.encode('3:"Context limit exceeded"\n'));
            controller.close();
          },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'x-vercel-ai-data-stream': 'v1',
          },
        },
      );

    const v4Provider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat-v4',
      fetch: vi.fn(async () => makeV4ErrorResponse()) as typeof fetch,
    });
    const v4Session = await v4Provider.createSession();

    const v4Chunks: string[] = [];
    let v4Error: unknown;
    try {
      for await (const chunk of v4Session.promptStreaming('Hi')) {
        v4Chunks.push(chunk);
      }
    } catch (error) {
      v4Error = error;
    }

    expect(v4Chunks).toEqual(['Partial v4']);
    expect(v4Error).toBeInstanceOf(AiProviderStreamError);
    expect(v4Error).toMatchObject({
      driverId: 'vercel-ai',
      message: 'Context limit exceeded',
    });
    expect(v4Session.finishReason).toBe('error');

    const makeV5ErrorResponse = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              encoder.encode('data: {"type":"text-delta","delta":"Partial v5"}\n\n'),
            );
            controller.enqueue(
              encoder.encode(
                'data: {"type":"error","errorText":"Provider overloaded","code":"overloaded"}\n\n',
              ),
            );
            controller.close();
          },
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream',
            'x-vercel-ai-ui-message-stream': 'v1',
          },
        },
      );

    const v5Provider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat-v5',
      fetch: vi.fn(async () => makeV5ErrorResponse()) as typeof fetch,
    });
    const v5Session = await v5Provider.createSession();

    await expect(
      (async () => {
        for await (const _chunk of v5Session.promptStreaming('Hi')) {
          // consume
        }
      })(),
    ).rejects.toMatchObject({
      name: 'AiProviderStreamError',
      driverId: 'vercel-ai',
      code: 'overloaded',
      message: 'Provider overloaded',
    });
    expect(v5Session.finishReason).toBe('error');
  });

  it('maps finishReason on v4 d:/e: and v5 finish/finish-step frames and emits toolCallDeltas for tool-input-delta', async () => {
    const config = { url: 'https://bff.example.test/chat', contextWindow: 64000 };

    // v4 d: and e: finishReason
    expect(
      vercelAiWireDriver.parseFrame(
        {
          prefix: 'd',
          value: { finishReason: 'tool-calls', usage: { promptTokens: 5, completionTokens: 4 } },
        },
        config,
      ),
    ).toEqual({
      usage: { inputTokens: 5, outputTokens: 4, contextWindow: 64000 },
      finishReason: 'tool-calls',
    });

    expect(
      vercelAiWireDriver.parseFrame({ prefix: 'e', value: { finishReason: 'length' } }, config),
    ).toEqual({
      finishReason: 'length',
    });

    // v5 finish and finish-step finishReason
    expect(
      vercelAiWireDriver.parseFrame({ type: 'finish', finishReason: 'content-filter' }, config),
    ).toEqual({
      finishReason: 'content-filter',
    });

    expect(
      vercelAiWireDriver.parseFrame(
        {
          type: 'finish-step',
          messageMetadata: { finishReason: 'stop', usage: { inputTokens: 8, outputTokens: 3 } },
        },
        config,
      ),
    ).toEqual({
      usage: { inputTokens: 8, outputTokens: 3, contextWindow: 64000 },
      finishReason: 'stop',
    });

    // v5 tool-input-delta
    expect(
      vercelAiWireDriver.parseFrame(
        {
          type: 'tool-input-delta',
          toolCallId: 'call_delta_1',
          toolName: 'getWeather',
          inputTextDelta: '{"city":"Bil',
        },
        config,
      ),
    ).toEqual({
      toolCallDeltas: [
        {
          index: 0,
          id: 'call_delta_1',
          name: 'getWeather',
          argumentsDelta: '{"city":"Bil',
        },
      ],
    });

    expect(
      vercelAiWireDriver.parseFrame(
        { type: 'tool-input-delta', toolCallId: 'call_delta_1', inputTextDelta: '' },
        config,
      ),
    ).toBeNull();

    // End-to-end streaming tool-input-delta + tool-input-available does not duplicate toolCalls
    const encoder = new TextEncoder();
    const provider = createVercelAiProvider({
      url: 'https://bff.example.test/api/chat-v5',
      fetch: vi.fn(
        async () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                const frames = [
                  'data: {"type":"tool-input-delta","toolCallId":"call_dedup","toolName":"getWeather","inputTextDelta":"{\\"city\\":"}\n\n',
                  'data: {"type":"tool-input-delta","toolCallId":"call_dedup","inputTextDelta":"\\"Bilbao\\"}"}\n\n',
                  'data: {"type":"tool-input-available","toolCallId":"call_dedup","toolName":"getWeather","input":{"city":"Bilbao"}}\n\n',
                  'data: {"type":"finish","finishReason":"tool-calls"}\n\n',
                ];
                for (const frame of frames) {
                  controller.enqueue(encoder.encode(frame));
                }
                controller.close();
              },
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'text/event-stream',
                'x-vercel-ai-ui-message-stream': 'v1',
              },
            },
          ),
      ) as typeof fetch,
    });

    const session = await provider.createSession();
    let finalTurn: { toolCalls?: unknown[] } | undefined;
    for await (const snapshot of session.promptToolTurnStreaming!({
      messages: [{ id: 'u1', role: 'user', content: 'Weather?', createdAt: new Date(0) }],
      tools: [],
    })) {
      finalTurn = snapshot;
    }

    expect(finalTurn?.toolCalls).toEqual([
      { id: 'call_dedup', name: 'getWeather', args: { city: 'Bilbao' } },
    ]);
    expect(session.finishReason).toBe('tool-calls');
  });

  it('parses Vercel AI SDK v4 (g:/h:) and v5 (reasoning-delta/source-url/source-document) reasoning and citations', () => {
    const baseConfig = { url: 'https://bff.example.test/chat' };

    // v4 Data Stream reasoning (g:) and source/citation (h:)
    expect(
      vercelAiWireDriver.parseFrame({ prefix: 'g', value: 'Thinking in v4...' }, baseConfig),
    ).toEqual({ reasoning: 'Thinking in v4...' });
    expect(
      vercelAiWireDriver.parseFrame(
        {
          prefix: 'h',
          value: { id: 'src-1', title: 'Vercel Docs', url: 'https://sdk.vercel.ai' },
        },
        baseConfig,
      ),
    ).toEqual({
      citations: [{ id: 'src-1', title: 'Vercel Docs', url: 'https://sdk.vercel.ai' }],
    });

    // v5 UI Message Stream reasoning-delta, source-url, source-document
    expect(
      vercelAiWireDriver.parseFrame(
        { type: 'reasoning-delta', delta: 'Thinking in v5...' },
        baseConfig,
      ),
    ).toEqual({ reasoning: 'Thinking in v5...' });
    expect(
      vercelAiWireDriver.parseFrame(
        {
          type: 'source-url',
          sourceId: 's-url-1',
          url: 'https://angular.dev',
          title: 'Angular',
        },
        baseConfig,
      ),
    ).toEqual({
      citations: [
        {
          id: 's-url-1',
          url: 'https://angular.dev',
          title: 'Angular',
          metadata: { sourceType: 'source-url' },
        },
      ],
    });
    expect(
      vercelAiWireDriver.parseFrame(
        {
          type: 'source-document',
          sourceId: 's-doc-1',
          title: 'Architecture.pdf',
          filename: 'Architecture.pdf',
          mediaType: 'application/pdf',
        },
        baseConfig,
      ),
    ).toEqual({
      citations: [
        {
          id: 's-doc-1',
          title: 'Architecture.pdf',
          metadata: {
            sourceType: 'source-document',
            mediaType: 'application/pdf',
          },
        },
      ],
    });

    // Non-streaming JSON fallback with reasoning and sources
    expect(
      vercelAiWireDriver.parseFrame(
        {
          text: 'Summary',
          reasoning: 'Derived from sources.',
          sources: [{ id: 's1', title: 'Spec', url: 'https://spec.example.test' }],
        },
        baseConfig,
      ),
    ).toEqual({
      text: 'Summary',
      reasoning: 'Derived from sources.',
      citations: [{ id: 's1', title: 'Spec', url: 'https://spec.example.test' }],
    });
  });
});
