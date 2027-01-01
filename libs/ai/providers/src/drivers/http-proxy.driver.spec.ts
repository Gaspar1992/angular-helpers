import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import { createHttpProxyProvider, httpProxyWireDriver } from '../index';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  pngBase64,
  pngBytes,
  resolvedAnswerJsonSchema,
  standardAnswerSchema,
  wavBase64,
  wavBytes,
} from '../providers.test-utils';

describe('httpProxyWireDriver', () => {
  it('supports generic HTTP proxy provider with async getAuthHeaders, mapRequest, and extractText', async () => {
    let seenToken = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenToken = headers['Authorization'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse(['{"out":"Proxy "}\n', '{"out":"OK"}\n'], 'application/x-ndjson');
    });

    const provider = createHttpProxyProvider({
      url: 'https://bff.example.test/api/ai',
      streamFormat: 'ndjson',
      getAuthHeaders: async () => ({ Authorization: 'Bearer dynamic-jwt' }),
      mapRequest: ({ messages }) => ({ customCount: messages.length }),
      extractText: (frame) =>
        typeof frame === 'object' && typeof frame['out'] === 'string' ? frame['out'] : null,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession();
    let text = '';
    for await (const chunk of session.promptStreaming!('Hello proxy')) {
      text += chunk;
    }

    expect(seenToken).toBe('Bearer dynamic-jwt');
    expect(seenBody).toEqual({ customCount: 1 });
    expect(text).toBe('Proxy OK');
  });

  it('covers HTTP proxy edge branches (default buildRequest, parseFrame heuristics, and default SSE stream)', async () => {
    // HTTP proxy: default buildRequest & default parseFrame heuristics
    const proxyReq = httpProxyWireDriver.buildRequest({
      config: { url: 'https://bff.example.test/ai', model: 'custom-1', apiKey: 'secret' },
      messages: [{ role: 'user', content: 'Hi proxy' }],
      options: {},
      responseConstraint: { type: 'object' },
      stream: true,
    });
    expect(proxyReq.headers).toEqual({ Authorization: 'Bearer secret' });
    expect(proxyReq.body).toEqual({
      model: 'custom-1',
      messages: [{ role: 'user', content: 'Hi proxy' }],
      stream: true,
      responseConstraint: { type: 'object' },
    });
    expect(httpProxyWireDriver.parseFrame('plain', { url: 'https://bff.example.test/ai' })).toEqual(
      { text: 'plain' },
    );
    expect(httpProxyWireDriver.parseFrame('', { url: 'https://bff.example.test/ai' })).toBeNull();
    expect(
      httpProxyWireDriver.parseFrame(
        { message: { content: 'nested' } },
        { url: 'https://bff.example.test/ai' },
      ),
    ).toEqual({ text: 'nested' });
    expect(httpProxyWireDriver.parseFrame({}, { url: 'https://bff.example.test/ai' })).toBeNull();
    expect(
      httpProxyWireDriver.parseFrame(
        { out: '' },
        { url: 'https://bff.example.test/ai', extractText: () => null },
      ),
    ).toBeNull();

    const defaultSseProxy = createHttpProxyProvider({
      url: 'https://bff.example.test/ai',
      fetch: vi.fn(async () => makeStreamResponse(['data: {"token":"Hi"}\n\n'])) as typeof fetch,
    });
    const proxySession = await defaultSseProxy.createSession();
    const proxyChunks: string[] = [];
    for await (const chunk of proxySession.promptStreaming!('Hello')) {
      proxyChunks.push(chunk);
    }
    expect(proxyChunks).toEqual(['Hi']);
  });

  it('runs multi-step native tool turns on HTTP proxy provider with default and custom extractToolCalls', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let turn = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      turn += 1;
      if (turn === 1) {
        return makeStreamResponse([
          'data: {"toolCalls":[{"id":"proxy_1","name":"get_weather","args":{"city":"Rome"}}]}\n\n',
        ]);
      }
      return makeStreamResponse([
        'data: {"text":"Rome is "}\n\n',
        'data: {"text":"22C and sunny."}\n\n',
      ]);
    });

    const provider = createHttpProxyProvider({
      url: 'https://bff.example.test/api/agent',
      fetch: mockFetch as typeof fetch,
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [createWeatherTool()],
      }),
    );

    const finalMsg = await agent.run('Weather in Rome?');
    expect(finalMsg?.content).toBe('Rome is 22C and sunny.');
    expect(seenBodies[0]['tools']).toEqual([
      {
        name: 'get_weather',
        description: 'Look up current weather by city.',
        inputSchema: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
    ]);

    const turn2Messages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
    expect(turn2Messages.map((m) => m['role'])).toEqual(['user', 'assistant', 'tool']);
    expect(turn2Messages[1]['toolCalls']).toEqual([
      { id: 'proxy_1', name: 'get_weather', args: { city: 'Rome' } },
    ]);
    expect(turn2Messages[2]['toolResult']).toMatchObject({
      toolCallId: 'proxy_1',
      name: 'get_weather',
    });

    // Custom extractToolCalls callback
    const customProxy = createHttpProxyProvider({
      url: 'https://bff.example.test/api/custom-agent',
      extractToolCalls: (frame) => {
        if (typeof frame === 'object' && Array.isArray(frame['actions'])) {
          return frame['actions'] as Array<{
            id: string;
            name: string;
            args: Record<string, unknown>;
          }>;
        }
        return null;
      },
      fetch: vi.fn(async () =>
        makeJsonResponse({
          actions: [{ id: 'act_1', name: 'get_weather', args: { city: 'Tokyo' } }],
        }),
      ) as typeof fetch,
    });

    const customSession = await customProxy.createSession();
    const customTurn = await customSession.promptToolTurn!({
      messages: [{ id: 'u1', role: 'user', content: 'Hi', createdAt: new Date() }],
      tools: [createWeatherTool()],
    });
    expect(customTurn.toolCalls).toEqual([
      { id: 'act_1', name: 'get_weather', args: { city: 'Tokyo' } },
    ]);
  });

  it('httpProxyWireDriver includes encoded parts and samplingMode in default payload while preserving ctx for custom mapRequest', async () => {
    const req = await httpProxyWireDriver.buildRequest({
      config: { url: 'https://bff.example.test/ai', model: 'proxy-vision' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Check media' },
            { type: 'image', value: pngBytes },
            { type: 'audio', value: wavBytes },
          ],
        },
      ],
      options: { samplingMode: 'balanced' },
      stream: false,
    });

    expect(req.body).toEqual({
      model: 'proxy-vision',
      messages: [
        {
          role: 'user',
          content: 'Check media',
          parts: [
            { type: 'text', value: 'Check media' },
            { type: 'image', mimeType: 'image/png', data: pngBase64 },
            { type: 'audio', mimeType: 'audio/wav', data: wavBase64 },
          ],
        },
      ],
      stream: false,
      samplingMode: 'balanced',
      sampling: { temperature: 0.7, topP: 0.8, topK: 20 },
    });

    // Custom mapRequest receives intact ctx.messages, ctx.chatMessages, and ctx.options
    const imagePart = { type: 'image' as const, value: pngBytes };
    let capturedCtx: unknown;
    const customReq = await httpProxyWireDriver.buildRequest({
      config: {
        url: 'https://bff.example.test/custom',
        mapRequest: (ctx) => {
          capturedCtx = ctx;
          return { custom: true };
        },
      },
      messages: [{ role: 'user', content: [imagePart] }],
      options: { samplingMode: 'greedy' },
      stream: false,
    });
    expect(customReq.body).toEqual({ custom: true });
    expect((capturedCtx as { messages: Array<{ content: unknown }> }).messages[0].content).toEqual([
      imagePart,
    ]);
    expect((capturedCtx as { options: { samplingMode: string } }).options.samplingMode).toBe(
      'greedy',
    );
  });

  it('normalizes Standard Schema responseConstraint, sampling, and structured parts for HTTP proxy', async () => {
    const bodies: Record<string, unknown>[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return makeJsonResponse({ text: '{"answer":"proxy"}' });
    });

    const provider = createHttpProxyProvider({
      url: 'https://bff.test/ai',
      model: 'custom-vlm',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ samplingMode: 'greedy' });
    const result = await session.promptStructured<{ answer: string }>(
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Forward media' },
          { type: 'image', value: pngBytes },
          { type: 'audio', value: wavBytes },
        ],
      },
      standardAnswerSchema,
    );

    expect(result).toEqual({ answer: 'proxy' });
    expect(bodies[0]['samplingMode']).toBe('greedy');
    expect(bodies[0]['sampling']).toEqual({
      temperature: 0,
      topP: 0.1,
      topK: 1,
    });
    expect(bodies[0]['responseConstraint']).toEqual(resolvedAnswerJsonSchema);
    expect(bodies[0]['messages']).toEqual([
      {
        role: 'user',
        content: 'Forward media',
        parts: [
          { type: 'text', value: 'Forward media' },
          { type: 'image', mimeType: 'image/png', data: pngBase64 },
          { type: 'audio', mimeType: 'audio/wav', data: wavBase64 },
        ],
      },
    ]);
  });

  it('parses thought, reasoning, and citations frames in httpProxyWireDriver', async () => {
    expect(
      httpProxyWireDriver.parseFrame(
        {
          thought: 'Checking docs...',
          citations: [{ title: 'Guide', url: 'https://angular.dev' }],
        },
        { url: 'https://bff.test/ai' },
      ),
    ).toEqual({
      reasoning: 'Checking docs...',
      citations: [{ title: 'Guide', url: 'https://angular.dev' }],
    });

    expect(
      httpProxyWireDriver.parseFrame(
        {
          reasoning: 'Step 2',
          text: 'Answer',
          citation: { id: 'c1', uri: 'https://example.test/doc', snippet: 'Excerpt' },
        },
        { url: 'https://bff.test/ai' },
      ),
    ).toEqual({
      text: 'Answer',
      reasoning: 'Step 2',
      citations: [{ id: 'c1', url: 'https://example.test/doc', snippet: 'Excerpt' }],
    });
  });

  it('ignores malformed non-record toolCalls entries and preserves the http-proxy driver label on media errors', async () => {
    expect(
      httpProxyWireDriver.parseFrame(
        {
          message: ['not-a-record'],
          toolCalls: [
            'not-an-object',
            null,
            42,
            ['nested-array'],
            { id: 'missing-name' },
            { id: 'ok', name: 'ping', args: { x: 1 } },
          ],
          usage: {},
        },
        { url: 'https://bff.test/ai' },
      ),
    ).toEqual({
      toolCalls: [{ id: 'ok', name: 'ping', args: { x: 1 } }],
    });

    await expect(
      httpProxyWireDriver.buildRequest({
        config: { url: 'https://bff.test/ai' },
        messages: [
          {
            role: 'user',
            content: [{ type: 'audio', value: {} as unknown as Blob }],
          },
        ],
        options: {},
        stream: false,
      }),
    ).rejects.toMatchObject({
      name: 'AiProviderUnsupportedModalityError',
      driverId: 'http-proxy',
      modality: 'audio',
    });
  });
});
