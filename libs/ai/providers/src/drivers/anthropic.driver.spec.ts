import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import {
  AiProviderUnsupportedModalityError,
  anthropicWireDriver,
  createAnthropicProvider,
} from '../index';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  pngBase64,
  pngBytes,
  resolvedAnswerJsonSchema,
  standardAnswerSchema,
  wavBytes,
} from '../providers.test-utils';

describe('anthropicWireDriver', () => {
  it('maps Anthropic Messages headers, top-level system, SSE deltas, and token usage', async () => {
    let seenVersion = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenVersion = headers['anthropic-version'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":20,"output_tokens":0}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"Claude "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"rocks"}}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","usage":{"input_tokens":20,"output_tokens":10}}\n\n',
      ]);
    });

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      apiKey: 'ant-key',
      maxTokens: 1024,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ systemPrompt: 'Be concise.' });
    let text = '';
    for await (const chunk of session.promptStreaming!('Say hi')) {
      text += chunk;
    }

    expect(seenVersion).toBe('2023-06-01');
    expect(seenBody['system']).toBe('Be concise.');
    expect(seenBody['max_tokens']).toBe(1024);
    expect(text).toBe('Claude rocks');
    expect(session.contextUsage).toBe(30);
  });

  it('covers Anthropic edge branches (non-streaming content blocks, assistant role, string/empty frames, contextWindow)', () => {
    // Anthropic: non-streaming content blocks, assistant role, string/empty frames, contextWindow
    const anthropicReq = anthropicWireDriver.buildRequest({
      config: { model: 'claude-sonnet-4-20250514', contextWindow: 200000 },
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
      options: {},
      stream: false,
    });
    expect(anthropicReq.headers?.['x-api-key']).toBeUndefined();
    expect(anthropicWireDriver.parseFrame('raw', { model: 'claude-sonnet-4-20250514' })).toBeNull();
    expect(
      anthropicWireDriver.parseFrame({ type: 'ping' }, { model: 'claude-sonnet-4-20250514' }),
    ).toBeNull();
    expect(
      anthropicWireDriver.parseFrame(
        {
          content: [{ text: 'Hello ' }, { type: 'tool_use' }, { text: 'Claude' }],
          usage: { input_tokens: 5, output_tokens: 7 },
        },
        { model: 'claude-sonnet-4-20250514', contextWindow: 200000 },
      ),
    ).toEqual({
      text: 'Hello Claude',
      usage: { inputTokens: 5, outputTokens: 7, contextWindow: 200000 },
    });
  });

  it('runs multi-step native tool turns on Anthropic provider via injectAiAgent', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let turn = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      turn += 1;
      if (turn === 1) {
        return makeStreamResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":30,"output_tokens":0}}}\n\n',
          'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Checking weather..."}}\n\n',
          'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_123","name":"get_weather","input":{}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":"}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"Paris\\"}"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":12}}\n\n',
        ]);
      }
      return makeStreamResponse([
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":55,"output_tokens":0}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Paris is "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"22C and sunny."}}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":15}}\n\n',
      ]);
    });

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      apiKey: 'ant-key',
      fetch: mockFetch as typeof fetch,
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        systemPrompt: 'Be helpful.',
        tools: [createWeatherTool()],
      }),
    );

    const finalMsg = await agent.run('Weather in Paris?');
    expect(finalMsg?.content).toBe('Paris is 22C and sunny.');
    expect(agent.contextUsage()).toBe(70);
    expect(seenBodies).toHaveLength(2);
    expect(seenBodies[0]['stream']).toBe(true);

    expect(seenBodies[0]['system']).toBe('Be helpful.');
    expect(seenBodies[0]['tools']).toEqual([
      {
        name: 'get_weather',
        description: 'Look up current weather by city.',
        input_schema: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
    ]);

    const turn2Messages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
    expect(turn2Messages).toHaveLength(3);
    expect(turn2Messages[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'text', text: 'Checking weather...' },
        { type: 'tool_use', id: 'toolu_123', name: 'get_weather', input: { city: 'Paris' } },
      ],
    });
    expect(turn2Messages[2]['role']).toBe('user');
    expect((turn2Messages[2]['content'] as Array<Record<string, unknown>>)[0]).toMatchObject({
      type: 'tool_result',
      tool_use_id: 'toolu_123',
    });
  });

  it('enforces responseConstraint on Anthropic for both promptStructured and promptStructuredStreaming', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let call = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      call += 1;
      if (call === 1) {
        return makeJsonResponse({
          content: [
            {
              type: 'tool_use',
              id: 'toolu_schema_1',
              name: 'json_response',
              input: { title: 'Pasta', servings: 4 },
            },
          ],
          usage: { input_tokens: 15, output_tokens: 10 },
        });
      }
      return makeStreamResponse([
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{\\"title\\":\\"Pas"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"ta\\",\\"servings\\":2}"}}\n\n',
      ]);
    });

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      apiKey: 'ant-key',
      fetch: mockFetch as typeof fetch,
    });

    const schema = {
      type: 'object',
      properties: { title: { type: 'string' }, servings: { type: 'number' } },
      required: ['title', 'servings'],
    };

    const session = await provider.createSession();
    const structured = await session.promptStructured<{ title: string; servings: number }>(
      'Give me a pasta recipe',
      schema,
    );
    expect(structured).toEqual({ title: 'Pasta', servings: 4 });
    expect(seenBodies[0]['tools']).toEqual([
      {
        name: 'json_response',
        description: 'Return the structured JSON response matching the required schema.',
        input_schema: schema,
      },
    ]);
    expect(seenBodies[0]['tool_choice']).toEqual({ type: 'tool', name: 'json_response' });

    const partials: Array<{ title?: string; servings?: number }> = [];
    for await (const snap of session.promptStructuredStreaming!<{
      title: string;
      servings: number;
    }>('Stream a pasta recipe', schema)) {
      partials.push(snap);
    }
    expect(seenBodies[1]['stream']).toBe(true);
    expect(seenBodies[1]['tool_choice']).toEqual({ type: 'tool', name: 'json_response' });
    expect(partials[partials.length - 1]).toEqual({ title: 'Pasta', servings: 2 });
  });

  it('merges Anthropic SSE message_start input_tokens with message_delta output_tokens and resets per turn', async () => {
    let callIndex = 0;
    const mockFetch = vi.fn(async () => {
      callIndex++;
      if (callIndex === 1) {
        return makeStreamResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":20,"output_tokens":0}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"Turn 1"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":10}}\n\n',
        ]);
      }
      if (callIndex === 2) {
        return makeStreamResponse([
          'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":45,"output_tokens":0}}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"text":"Turn 2"}}\n\n',
          'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":15}}\n\n',
        ]);
      }
      return makeJsonResponse({
        content: [{ type: 'text', text: 'Non-streaming reply' }],
        usage: { input_tokens: 12, output_tokens: 8 },
      });
    });

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      apiKey: 'ant-key',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    let turn1 = '';
    for await (const chunk of session.promptStreaming!('First')) {
      turn1 += chunk;
    }
    expect(turn1).toBe('Turn 1');
    expect(session.contextUsage).toBe(30);

    let turn2 = '';
    for await (const chunk of session.promptStreaming!('Second')) {
      turn2 += chunk;
    }
    expect(turn2).toBe('Turn 2');
    expect(session.contextUsage).toBe(60);

    const turn3 = await session.prompt('Third');
    expect(turn3).toBe('Non-streaming reply');
    expect(session.contextUsage).toBe(20);
  });

  it('extracts separate input/output tokens and normalized finishReason from Anthropic streaming and tool turns', async () => {
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { stream?: boolean };
      if (body.stream) {
        return makeStreamResponse([
          'data: {"type":"message_start","message":{"usage":{"input_tokens":25}}}\n\n',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude reply"}}\n\n',
          'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":9}}\n\n',
        ]);
      }
      return makeJsonResponse({
        content: [{ type: 'tool_use', id: 'toolu_1', name: 'calc', input: { x: 2 } }],
        stop_reason: 'tool_use',
        usage: { input_tokens: 40, output_tokens: 15 },
      });
    });

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-6',
      contextWindow: 200000,
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession({});

    let text = '';
    for await (const chunk of session.promptStreaming('Hi')) {
      text += chunk;
    }
    expect(text).toBe('Claude reply');
    expect(session.inputTokens).toBe(25);
    expect(session.outputTokens).toBe(9);
    expect(session.totalTokens).toBe(34);
    expect(session.contextUsage).toBe(34);
    expect(session.contextWindow).toBe(200000);
    expect(session.finishReason).toBe('stop');

    const toolTurn = await session.promptToolTurn!({
      messages: [{ id: '1', role: 'user', content: 'calc', createdAt: new Date(0) }],
      tools: [{ name: 'calc', description: 'Calc', execute: () => 4 }],
    });
    expect(toolTurn.toolCalls).toHaveLength(1);
    expect(session.inputTokens).toBe(40);
    expect(session.outputTokens).toBe(15);
    expect(session.totalTokens).toBe(55);
    expect(session.contextUsage).toBe(55);
    expect(session.finishReason).toBe('tool-calls');
  });

  it('anthropicWireDriver serializes base64 images, clamps temperature to [0, 1], and throws AiProviderUnsupportedModalityError on audio before fetch', async () => {
    const req = await anthropicWireDriver.buildRequest({
      config: { model: 'claude-sonnet-4-20250514' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'What is shown?' },
            { type: 'image', value: pngBytes },
          ],
        },
      ],
      options: { samplingMode: 'most-creative' },
      stream: false,
    });

    const body = req.body as Record<string, unknown>;
    // 'most-creative' resolves to temperature 1.5, clamped to 1 for Anthropic
    expect(body['temperature']).toBe(1);
    expect(body['messages']).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is shown?' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: pngBase64,
            },
          },
        ],
      },
    ]);

    // Rejects audio before sending HTTP traffic
    const mockFetch = vi.fn();
    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();
    await expect(
      session.prompt({
        role: 'user',
        content: [{ type: 'audio', value: wavBytes }],
      }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(AiProviderUnsupportedModalityError);
      expect((err as AiProviderUnsupportedModalityError).driverId).toBe('anthropic');
      expect((err as AiProviderUnsupportedModalityError).modality).toBe('audio');
      return true;
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps non-streaming promptToolTurn working on Anthropic', async () => {
    const anthropicProvider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      fetch: vi.fn(async () =>
        makeJsonResponse({
          content: [
            { type: 'text', text: 'Using tool' },
            { type: 'tool_use', id: 'toolu_sync_1', name: 'lookup', input: { q: 'signals' } },
          ],
        }),
      ) as typeof fetch,
    });
    const anthropicSession = await anthropicProvider.createSession({});
    const anthropicResult = await anthropicSession.promptToolTurn!({
      messages: [{ id: 'u1', role: 'user', content: 'Search', createdAt: new Date() }],
      tools: [],
    });
    expect(anthropicResult).toEqual({
      text: 'Using tool',
      toolCalls: [{ id: 'toolu_sync_1', name: 'lookup', args: { q: 'signals' } }],
    });
  });

  it('normalizes Standard Schema responseConstraint, clamped sampling, and image parts for Anthropic', async () => {
    const bodies: Record<string, unknown>[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return makeJsonResponse({
        content: [{ type: 'tool_use', name: 'json_response', input: { answer: 'claude' } }],
      });
    });

    const provider = createAnthropicProvider({
      model: 'claude-3-7-sonnet',
      apiKey: 'ant-test',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ samplingMode: 'most-creative' });
    const result = await session.promptStructured<{ answer: string }>(
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Describe photo' },
          { type: 'image', value: pngBytes },
        ],
      },
      standardAnswerSchema,
    );

    expect(result).toEqual({ answer: 'claude' });
    expect(bodies[0]['temperature']).toBe(1);
    expect(bodies[0]['top_p']).toBeUndefined();
    expect(bodies[0]['top_k']).toBeUndefined();
    expect((bodies[0]['tools'] as Array<{ input_schema: unknown }>)[0]?.input_schema).toEqual(
      resolvedAnswerJsonSchema,
    );
    expect(bodies[0]['messages']).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe photo' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: pngBase64,
            },
          },
        ],
      },
    ]);
  });

  it('parses Anthropic streaming thinking_delta, citations_delta, and non-streaming thinking/citations blocks', async () => {
    const mockFetch = vi.fn(async () =>
      makeStreamResponse([
        'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"Initial thought. "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"More thought."}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Verified answer."}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"citations_delta","citation":{"type":"char_location","document_title":"Release Notes","cited_text":"Signals are stable","start_char_index":10,"end_char_index":28,"url":"https://angular.dev/releases"}}}\n\n',
      ]),
    );

    const provider = createAnthropicProvider({
      model: 'claude-sonnet-4-20250514',
      apiKey: 'ant-key',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    const reasoningDeltas: string[] = [];
    const citations: unknown[] = [];
    let text = '';
    for await (const chunk of session.promptStreaming('Check release notes', {
      onReasoningDelta: (d) => reasoningDeltas.push(d),
      onCitation: (c) => citations.push(c),
    })) {
      text += chunk;
    }

    expect(text).toBe('Verified answer.');
    expect(reasoningDeltas).toEqual(['Initial thought. ', 'More thought.']);
    expect(session.lastTurnReasoning).toBe('Initial thought. More thought.');
    expect(citations).toEqual([
      {
        title: 'Release Notes',
        url: 'https://angular.dev/releases',
        snippet: 'Signals are stable',
        startIndex: 10,
        endIndex: 28,
        metadata: { type: 'char_location' },
      },
    ]);
    expect(session.lastTurnCitations).toEqual(citations);

    // Non-streaming thinking and citations blocks
    const nonStreamChunk = anthropicWireDriver.parseFrame(
      {
        content: [
          { type: 'thinking', thinking: 'Non-streaming chain.' },
          {
            type: 'text',
            text: 'Final text.',
            citations: [
              {
                type: 'web_search_result_location',
                title: 'Docs',
                url: 'https://docs.example.test',
                cited_text: 'Key fact',
              },
            ],
          },
        ],
      },
      { model: 'claude-sonnet-4-20250514' },
    );

    expect(nonStreamChunk).toEqual({
      text: 'Final text.',
      reasoning: 'Non-streaming chain.',
      citations: [
        {
          title: 'Docs',
          url: 'https://docs.example.test',
          snippet: 'Key fact',
          metadata: { type: 'web_search_result_location' },
        },
      ],
    });
  });
});
