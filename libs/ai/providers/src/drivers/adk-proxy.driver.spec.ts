import { describe, expect, it, vi } from 'vitest';
import { AiProviderHttpError, createAdkProxyProvider, type AiWireToolResult } from '../index';
import { AiProviderStreamError } from '../providers.types';
import { makeStreamResponse } from '../providers.test-utils';
import { adkProxyWireDriver } from './adk-proxy.driver';

describe('adkProxyWireDriver', () => {
  it('manages sessionId, stateless mode, stateDelta, and usage frames via createAdkProxyProvider()', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return makeStreamResponse([
        'data: {"text":"Hello ADK"}\n\n',
        'data: {"usage":{"inputTokens":15,"outputTokens":7,"contextUsage":22,"contextWindow":8192}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      stateDelta: () => ({ theme: 'dark' }),
      fetch: mockFetch as typeof fetch,
    });

    const initialSessionId = provider.getSessionId();
    expect(typeof initialSessionId).toBe('string');
    expect(initialSessionId!.length).toBeGreaterThan(0);

    const session = await provider.createSession({});
    let out = '';
    for await (const chunk of session.promptStreaming!('Hi')) {
      out += chunk;
    }

    expect(out).toBe('Hello ADK');
    expect(session.contextUsage).toBe(22);
    expect(session.contextWindow).toBe(8192);
    expect(capturedBodies[0]['sessionId']).toBe(initialSessionId);
    expect(capturedBodies[0]['stateDelta']).toEqual({ theme: 'dark' });
    expect(capturedBodies[0]['stateless']).toBeUndefined();

    // setSessionId overrides active sessionId
    provider.setSessionId('custom-session-99');
    expect(provider.getSessionId()).toBe('custom-session-99');
    for await (const _chunk of session.promptStreaming!('Turn 2')) {
      // consume
    }
    expect(capturedBodies[1]['sessionId']).toBe('custom-session-99');

    // resetSession generates a fresh ID
    const resetId = provider.resetSession();
    expect(resetId).toBeDefined();
    expect(resetId).not.toBe('custom-session-99');
    expect(provider.getSessionId()).toBe(resetId);

    // Stateless mode omits sessionId and sends stateless: true
    const statelessProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      stateless: true,
      fetch: mockFetch as typeof fetch,
    });
    expect(statelessProvider.getSessionId()).toBeUndefined();
    expect(statelessProvider.resetSession()).toBeUndefined();

    const statelessSession = await statelessProvider.createSession({});
    for await (const _chunk of statelessSession.promptStreaming!('One-shot')) {
      // consume
    }
    expect(capturedBodies[2]['stateless']).toBe(true);
    expect(capturedBodies[2]['sessionId']).toBeUndefined();

    // Dynamic sessionId getter + autoSessionId: false
    let dynamicId: string | undefined = 'dyn-1';
    const dynamicProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      sessionId: () => dynamicId,
      autoSessionId: false,
      fetch: mockFetch as typeof fetch,
    });
    expect(dynamicProvider.getSessionId()).toBe('dyn-1');
    dynamicId = undefined;
    expect(dynamicProvider.getSessionId()).toBeUndefined();
    expect(dynamicProvider.resetSession()).toBeUndefined();
    expect(await dynamicProvider.availability()).toBe('available');

    // Static sessionId + custom mapRequest
    const customProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      sessionId: 'static-sess',
      mapRequest: (ctx) => ({ customPrompt: ctx.messages[0]?.content }),
      fetch: mockFetch as typeof fetch,
    });
    expect(customProvider.getSessionId()).toBe('static-sess');
    const customSession = await customProvider.createSession({});
    await customSession.prompt('Custom');
    expect(capturedBodies[3]).toEqual({ customPrompt: 'Custom' });
  });

  it('surfaces thought and citations SSE frames end-to-end via createAdkProxyProvider()', async () => {
    const mockFetch = vi.fn(async () =>
      makeStreamResponse([
        'data: {"thought":"Analyzing user question..."}\n\n',
        'data: {"text":"Here is the answer."}\n\n',
        'data: {"citations":[{"id":"adk-1","title":"ADK Spec","url":"https://google.github.io/adk-docs/"}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    const reasoningDeltas: string[] = [];
    const seenCitations: Array<{ id?: string; title?: string; url?: string }> = [];

    let output = '';
    for await (const chunk of session.promptStreaming('Explain ADK', {
      onReasoningDelta: (delta) => reasoningDeltas.push(delta),
      onCitation: (citation) => seenCitations.push(citation),
    })) {
      output += chunk;
    }

    expect(output).toBe('Here is the answer.');
    expect(reasoningDeltas).toEqual(['Analyzing user question...']);
    expect(seenCitations).toEqual([
      { id: 'adk-1', title: 'ADK Spec', url: 'https://google.github.io/adk-docs/' },
    ]);
    expect(session.lastTurnReasoning).toBe('Analyzing user question...');
    expect(session.lastTurnCitations).toEqual([
      { id: 'adk-1', title: 'ADK Spec', url: 'https://google.github.io/adk-docs/' },
    ]);
  });

  it('parses error and toolResult frames directly in adkProxyWireDriver.parseFrame()', () => {
    const receivedToolResults: AiWireToolResult[] = [];
    const config = {
      url: '/api/ai/adk',
      onToolResult: (result: AiWireToolResult) => {
        receivedToolResults.push(result);
      },
    };

    expect(
      adkProxyWireDriver.parseFrame(
        { error: { message: 'Quota exceeded', code: 'RATE_LIMIT' } },
        config,
      ),
    ).toEqual({
      error: { message: 'Quota exceeded', code: 'RATE_LIMIT' },
    });

    expect(adkProxyWireDriver.parseFrame({ error: 'Upstream failed' }, config)).toEqual({
      error: { message: 'Upstream failed' },
    });

    expect(
      adkProxyWireDriver.parseFrame(
        { toolResult: { id: 'call-1', name: 'get_weather', response: { tempC: 21 } } },
        config,
      ),
    ).toEqual({
      toolResults: [{ id: 'call-1', name: 'get_weather', response: { tempC: 21 } }],
    });

    expect(
      adkProxyWireDriver.parseFrame(
        {
          text: 'Done',
          toolResults: [{ id: 'call-2', name: 'lookup', response: { ok: true } }],
        },
        config,
      ),
    ).toEqual({
      text: 'Done',
      toolResults: [{ id: 'call-2', name: 'lookup', response: { ok: true } }],
    });

    expect(receivedToolResults).toEqual([
      { id: 'call-1', name: 'get_weather', response: { tempC: 21 } },
      { id: 'call-2', name: 'lookup', response: { ok: true } },
    ]);

    expect(adkProxyWireDriver.parseFrame({}, config)).toBeNull();
  });

  it('rejects streaming and tool-turn streams with AiProviderStreamError on SSE error frames', async () => {
    const mockFetch = vi.fn(async () =>
      makeStreamResponse([
        'data: {"text":"Partial "}\n\n',
        'data: {"error":{"message":"Model crashed mid-stream","code":"INTERNAL"}}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      maxRetries: 0,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    const chunks: string[] = [];
    let caught: unknown;
    try {
      for await (const chunk of session.promptStreaming!('Trigger error')) {
        chunks.push(chunk);
      }
    } catch (err) {
      caught = err;
    }

    expect(chunks).toEqual(['Partial ']);
    expect(caught).toBeInstanceOf(AiProviderStreamError);
    expect((caught as AiProviderStreamError).message).toBe('Model crashed mid-stream');
    expect((caught as AiProviderStreamError).code).toBe('INTERNAL');
    expect((caught as AiProviderStreamError).driverId).toBe('adk-proxy');
    expect(session.finishReason).toBe('error');

    // Also rejects promptToolTurnStreaming
    let toolTurnError: unknown;
    try {
      for await (const _turn of session.promptToolTurnStreaming!({
        messages: [{ id: 'm1', role: 'user', content: 'Hi', createdAt: new Date() }],
        tools: [],
      })) {
        // consume
      }
    } catch (err) {
      toolTurnError = err;
    }
    expect(toolTurnError).toBeInstanceOf(AiProviderStreamError);
    expect((toolTurnError as AiProviderStreamError).message).toBe('Model crashed mid-stream');
  });

  it('rejects non-streaming calls with AiProviderHttpError on HTTP 502 error responses', async () => {
    const mockFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'Upstream ADK failure' }), {
          status: 502,
          statusText: 'Bad Gateway',
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      maxRetries: 0,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    let caught: unknown;
    try {
      await session.prompt('Run non-streaming');
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AiProviderHttpError);
    expect((caught as AiProviderHttpError).status).toBe(502);
    expect((caught as AiProviderHttpError).body).toContain('Upstream ADK failure');
  });

  it('surfaces SSE and JSON toolResult frames to onToolResult consumers', async () => {
    const observed: AiWireToolResult[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { stream?: boolean };
      if (body.stream) {
        return makeStreamResponse([
          'data: {"toolResult":{"id":"tc-1","name":"get_weather","response":{"tempC":24}}}\n\n',
          'data: {"text":"It is 24C."}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      return new Response(
        JSON.stringify({
          text: 'It is 24C.',
          toolResults: [{ id: 'tc-2', name: 'get_weather', response: { tempC: 25 } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      onToolResult: (result) => observed.push(result),
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    let streamed = '';
    for await (const chunk of session.promptStreaming!('Weather?')) {
      streamed += chunk;
    }
    expect(streamed).toBe('It is 24C.');

    const nonStreamed = await session.prompt('Weather again?');
    expect(nonStreamed).toBe('It is 24C.');

    expect(observed).toEqual([
      { id: 'tc-1', name: 'get_weather', response: { tempC: 24 } },
      { id: 'tc-2', name: 'get_weather', response: { tempC: 25 } },
    ]);
  });

  it('forwards normalized image and audio parts in prompt and tool-turn requests', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ text: 'Analyzed media' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      fetch: mockFetch as typeof fetch,
    });

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const wavBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
    ]);

    const session = await provider.createSession({});
    const reply = await session.prompt([
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Describe image and audio' },
          { type: 'image', value: pngBytes },
          { type: 'audio', value: wavBytes },
        ],
      },
    ]);

    expect(reply).toBe('Analyzed media');
    const firstMessages = capturedBodies[0]['messages'] as Array<Record<string, unknown>>;
    expect(firstMessages[0]['content']).toBe('Describe image and audio');
    expect(firstMessages[0]['parts']).toEqual([
      { type: 'text', value: 'Describe image and audio' },
      { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
      { type: 'audio', mimeType: 'audio/wav', data: 'UklGRiQAAABXQVZF' },
    ]);

    // Also preserves parts in promptToolTurn chatMessages
    await session.promptToolTurn!({
      messages: [
        {
          id: 'chat-1',
          role: 'user',
          content: 'Inspect screenshot',
          parts: [
            { type: 'text', value: 'Inspect screenshot' },
            { type: 'image', value: pngBytes },
          ],
          createdAt: new Date(),
        },
      ],
      tools: [],
    });

    const toolTurnMessages = capturedBodies[1]['messages'] as Array<Record<string, unknown>>;
    expect(toolTurnMessages[0]['parts']).toEqual([
      { type: 'text', value: 'Inspect screenshot' },
      { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
    ]);
  });

  it('builds sync and async requests directly via adkProxyWireDriver.buildRequest()', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const wavBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
    ]);

    // Sync plain messages with tools, responseConstraint, model, and apiKey
    const syncReq = await adkProxyWireDriver.buildRequest({
      config: {
        url: '/api/ai/adk',
        model: 'gemini-2.5-flash',
        apiKey: 'secret-token',
        sessionId: 'sess-sync',
      },
      messages: [{ role: 'user', content: 'Hello' }],
      stream: false,
      responseConstraint: { type: 'object', properties: { ok: { type: 'boolean' } } },
      tools: [
        {
          name: 'get_weather',
          description: 'Fetch weather',
          inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
          execute: async () => ({}),
        },
      ],
    });
    expect(syncReq.headers).toEqual({ Authorization: 'Bearer secret-token' });
    expect(syncReq.body).toMatchObject({
      model: 'gemini-2.5-flash',
      sessionId: 'sess-sync',
      stream: false,
      messages: [{ role: 'user', content: 'Hello' }],
      responseConstraint: { type: 'object', properties: { ok: { type: 'boolean' } } },
      tools: [
        {
          name: 'get_weather',
          description: 'Fetch weather',
          inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
        },
      ],
    });

    // Sync chatMessages without normalizedChatParts or media
    const syncChatReq = await adkProxyWireDriver.buildRequest({
      config: { url: '/api/ai/adk' },
      messages: [],
      chatMessages: [{ id: 'c1', role: 'user', content: 'Plain chat', createdAt: new Date() }],
      stream: true,
    });
    expect((syncChatReq.body as Record<string, unknown>)['messages']).toEqual([
      { id: 'c1', role: 'user', content: 'Plain chat' },
    ]);

    // Normalized messages with text-only part array
    const normalizedTextReq = await adkProxyWireDriver.buildRequest({
      config: { url: '/api/ai/adk' },
      messages: [{ role: 'user', content: 'Hi' }],
      normalizedMessages: [{ role: 'user', content: [{ type: 'text', text: 'Normalized text' }] }],
      stream: false,
    });
    expect((normalizedTextReq.body as Record<string, unknown>)['messages']).toEqual([
      { role: 'user', content: 'Normalized text' },
    ]);

    // Async prompt messages with media parts (without pre-populated normalizedMessages)
    const asyncPromptReq = await adkProxyWireDriver.buildRequest({
      config: { url: '/api/ai/adk' },
      messages: [
        { role: 'system', content: 'Be brief' },
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Check media' },
            { type: 'image', value: pngBytes },
            { type: 'audio', value: wavBytes },
          ],
        },
      ],
      stream: false,
    });
    expect((asyncPromptReq.body as Record<string, unknown>)['messages']).toEqual([
      { role: 'system', content: 'Be brief' },
      {
        role: 'user',
        content: 'Check media',
        parts: [
          { type: 'text', value: 'Check media' },
          { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
          { type: 'audio', mimeType: 'audio/wav', data: 'UklGRiQAAABXQVZF' },
        ],
      },
    ]);

    // Async chatMessages with mixed media and non-media messages (without normalizedChatParts)
    const asyncChatReq = await adkProxyWireDriver.buildRequest({
      config: { url: '/api/ai/adk' },
      messages: [],
      chatMessages: [
        { id: 'c1', role: 'user', content: 'First', createdAt: new Date() },
        {
          id: 'c2',
          role: 'user',
          content: 'With image',
          parts: [{ type: 'image', value: pngBytes }],
          createdAt: new Date(),
        },
      ],
      stream: false,
    });
    expect((asyncChatReq.body as Record<string, unknown>)['messages']).toEqual([
      { id: 'c1', role: 'user', content: 'First' },
      {
        id: 'c2',
        role: 'user',
        content: 'With image',
        parts: [{ type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' }],
      },
    ]);
  });

  it('handles custom extractors, string frames, malformed entries, and fallback session IDs', () => {
    // Custom extractText and extractToolCalls
    const customConfig = {
      url: '/api/ai/adk',
      extractText: (frame: string | Record<string, unknown>) =>
        typeof frame === 'string' ? `str:${frame}` : String(frame['custom'] ?? ''),
      extractToolCalls: () => [{ id: 't1', name: 'custom_tool', args: { x: 1 } }],
    };
    expect(adkProxyWireDriver.parseFrame({ custom: 'hello' }, customConfig)).toEqual({
      text: 'hello',
      toolCalls: [{ id: 't1', name: 'custom_tool', args: { x: 1 } }],
    });

    // String frames without custom extractor
    expect(adkProxyWireDriver.parseFrame('raw text chunk', { url: '/api/ai/adk' })).toEqual({
      text: 'raw text chunk',
    });
    expect(adkProxyWireDriver.parseFrame('', { url: '/api/ai/adk' })).toBeNull();

    // Malformed toolCalls, toolResult, usage, and fallback error object
    expect(
      adkProxyWireDriver.parseFrame(
        {
          toolCalls: [
            'not-an-object',
            { id: 'missing-name' },
            { id: 'ok', name: 'ping', args: {} },
          ],
          toolResult: 'not-an-object',
          toolResults: [{}],
          usage: {},
          error: {},
        },
        { url: '/api/ai/adk' },
      ),
    ).toEqual({
      toolCalls: [{ id: 'ok', name: 'ping', args: {} }],
      error: { message: 'ADK agent execution failed.' },
    });

    // Fallback sessionId generator when crypto.randomUUID is unavailable
    const originalCrypto = globalThis.crypto;
    vi.stubGlobal('crypto', {});
    try {
      const fallbackProvider = createAdkProxyProvider({ url: '/api/ai/adk' });
      const sid = fallbackProvider.getSessionId();
      expect(sid).toMatch(/^adk-session-/);
    } finally {
      vi.stubGlobal('crypto', originalCrypto);
    }
  });

  it('preserves the adk-proxy driver label on media encoding errors', async () => {
    await expect(
      adkProxyWireDriver.buildRequest({
        config: { url: '/api/ai/adk' },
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
      driverId: 'adk-proxy',
      modality: 'audio',
    });
  });
});
