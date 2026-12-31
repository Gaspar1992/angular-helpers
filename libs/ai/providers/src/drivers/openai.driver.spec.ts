import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { defineAiTool, injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import { createOpenAiCompatibleProvider, openAiWireDriver } from '../index';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  mp3Base64,
  mp3Bytes,
  pngBase64,
  pngBytes,
  resolvedAnswerJsonSchema,
  standardAnswerSchema,
  wavBase64,
  wavBytes,
} from '../providers.test-utils';

describe('openAiWireDriver', () => {
  it('supports OpenAI-compatible SSE streaming, usage, and structured JSON output', async () => {
    let seenAuth = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      seenAuth = headers['Authorization'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'data: {"choices":[{"delta":{"content":"{\\"ok\\":"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"true}"}}]}\n\n',
        'data: {"choices":[],"usage":{"total_tokens":128}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createOpenAiCompatibleProvider({
      baseUrl: 'https://api.openai.com/v1/',
      model: 'gpt-4.1-mini',
      apiKey: 'sk-demo',
      contextWindow: 128000,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession();
    const snapshots: Array<{ ok?: boolean }> = [];
    for await (const snap of session.promptStructuredStreaming!<{ ok: boolean }>('Check', {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
    })) {
      snapshots.push(snap);
    }

    expect(seenAuth).toBe('Bearer sk-demo');
    expect(seenBody['response_format']).toBeDefined();
    expect(snapshots[snapshots.length - 1]).toEqual({ ok: true });
    expect(session.contextUsage).toBe(128);
    expect(session.contextWindow).toBe(128000);
  });

  it('covers OpenAI driver edge branches (non-streaming message.content, string/empty frames, no apiKey)', () => {
    // OpenAI: non-streaming message.content, string frame, empty frame, no apiKey
    const openAiReq = openAiWireDriver.buildRequest({
      config: { model: 'gpt-4.1-mini' },
      messages: [{ role: 'user', content: 'Hi' }],
      options: {},
      stream: false,
    });
    expect(openAiReq.headers).toBeUndefined();
    expect(openAiWireDriver.parseFrame('raw', { model: 'gpt-4.1-mini' })).toBeNull();
    expect(openAiWireDriver.parseFrame({}, { model: 'gpt-4.1-mini' })).toBeNull();
    expect(
      openAiWireDriver.parseFrame(
        { choices: [{ message: { content: 'Full reply' } }] },
        { model: 'gpt-4.1-mini' },
      ),
    ).toEqual({ text: 'Full reply' });
  });

  it('runs multi-step native tool turns on OpenAI-compatible provider via injectAiAgent', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let turn = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      turn += 1;
      if (turn === 1) {
        return makeStreamResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_oai_1","type":"function","function":{"name":"get_weather","arguments":"{\\"ci"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ty\\":\\"Madrid\\"}"}}]}}]}\n\n',
          'data: {"choices":[],"usage":{"total_tokens":64}}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      return makeStreamResponse([
        'data: {"choices":[{"delta":{"content":"Madrid is "}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"22C and sunny."}}]}\n\n',
        'data: {"choices":[],"usage":{"total_tokens":96}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4.1-mini',
      apiKey: 'sk-test',
      fetch: mockFetch as typeof fetch,
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        systemPrompt: 'Use tools when needed.',
        tools: [createWeatherTool()],
      }),
    );

    const finalMsg = await agent.run('Weather in Madrid?');
    expect(finalMsg?.content).toBe('Madrid is 22C and sunny.');
    expect(agent.contextUsage()).toBe(96);
    expect(seenBodies).toHaveLength(2);

    expect(seenBodies[0]['stream']).toBe(true);
    expect(seenBodies[0]['response_format']).toBeUndefined();
    expect(seenBodies[0]['tools']).toEqual([
      {
        type: 'function',
        function: {
          name: 'get_weather',
          description: 'Look up current weather by city.',
          parameters: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
      },
    ]);

    const turn2Messages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
    expect(turn2Messages.map((m) => m['role'])).toEqual(['system', 'user', 'assistant', 'tool']);
    expect(turn2Messages[2]['tool_calls']).toEqual([
      {
        id: 'call_oai_1',
        type: 'function',
        function: { name: 'get_weather', arguments: '{"city":"Madrid"}' },
      },
    ]);
    expect(turn2Messages[3]['tool_call_id']).toBe('call_oai_1');
  });

  it('extracts separate input/output tokens and normalized finishReason from OpenAI streaming and tool turns', async () => {
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { stream?: boolean };
      if (body.stream) {
        return makeStreamResponse([
          'data: {"choices":[{"delta":{"content":"Hello"},"finish_reason":null}]}\n\n',
          'data: {"choices":[{"delta":{"content":" world"},"finish_reason":"length"}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":14,"completion_tokens":6,"total_tokens":20}}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      return makeJsonResponse({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'lookup', arguments: '{"q":"docs"}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
      });
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o-mini',
      contextWindow: 128000,
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession({});

    let text = '';
    for await (const chunk of session.promptStreaming('Hi')) {
      text += chunk;
    }
    expect(text).toBe('Hello world');
    expect(session.inputTokens).toBe(14);
    expect(session.outputTokens).toBe(6);
    expect(session.totalTokens).toBe(20);
    expect(session.contextUsage).toBe(20);
    expect(session.contextWindow).toBe(128000);
    expect(session.finishReason).toBe('length');

    const toolTurn = await session.promptToolTurn!({
      messages: [{ id: '1', role: 'user', content: 'search', createdAt: new Date(0) }],
      tools: [{ name: 'lookup', description: 'Lookup', execute: () => 'ok' }],
    });
    expect(toolTurn.toolCalls).toHaveLength(1);
    expect(session.inputTokens).toBe(30);
    expect(session.outputTokens).toBe(12);
    expect(session.totalTokens).toBe(42);
    expect(session.contextUsage).toBe(42);
    expect(session.finishReason).toBe('tool-calls');
  });

  it('openAiWireDriver serializes text, image_url, input_audio, and samplingMode (temperature + top_p)', async () => {
    const req = await openAiWireDriver.buildRequest({
      config: { model: 'gpt-4o-audio-preview' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Analyze both' },
            { type: 'image', value: new Blob([pngBytes], { type: 'image/png' }) },
            { type: 'audio', value: new Blob([wavBytes], { type: 'audio/wav' }) },
          ],
        },
      ],
      options: { samplingMode: 'predictable' },
      stream: false,
    });

    const body = req.body as Record<string, unknown>;
    expect(body['temperature']).toBe(0.2);
    expect(body['top_p']).toBe(0.3);
    expect(body['messages']).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Analyze both' },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${pngBase64}` },
          },
          {
            type: 'input_audio',
            input_audio: { data: wavBase64, format: 'wav' },
          },
        ],
      },
    ]);
  });

  it('streams progressive text and assembles fragmented parallel OpenAI tool-call deltas with synthetic IDs', async () => {
    const mockFetch = vi.fn(async () =>
      makeStreamResponse([
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'Let me ' } }] })}\n\n`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: 'check both.' } }] })}\n\n`,
        `data: ${JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_a',
                    function: { name: 'get_weather', arguments: '{"city":' },
                  },
                  { index: 1, function: { name: 'get_time', arguments: '{"tz":' } },
                ],
              },
            },
          ],
        })}\n\n`,
        `data: ${JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  { index: 0, function: { arguments: '"Madrid"}' } },
                  { index: 1, function: { arguments: '"UTC"}' } },
                ],
              },
            },
          ],
        })}\n\n`,
        'data: [DONE]\n\n',
      ]),
    );

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4.1-mini',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession({});

    const snapshots: Array<{ text?: string; toolCalls?: readonly unknown[] }> = [];
    for await (const snap of session.promptToolTurnStreaming!({
      messages: [{ id: 'u1', role: 'user', content: 'Weather and time?', createdAt: new Date() }],
      tools: [],
    })) {
      snapshots.push(snap);
    }

    expect(snapshots).toHaveLength(3);
    expect(snapshots[0]).toEqual({ text: 'Let me ' });
    expect(snapshots[1]).toEqual({ text: 'Let me check both.' });
    expect(snapshots[2].text).toBe('Let me check both.');
    expect(snapshots[2].toolCalls).toEqual([
      { id: 'call_a', name: 'get_weather', args: { city: 'Madrid' } },
      { id: 'openai-compatible-call-1', name: 'get_time', args: { tz: 'UTC' } },
    ]);
  });

  it('normalizes Standard Schema responseConstraint, sampling, and multimodal parts for OpenAI', async () => {
    const bodies: Record<string, unknown>[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return makeJsonResponse({
        choices: [{ message: { content: '{"answer":"ok"}' } }],
      });
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o',
      apiKey: 'sk-test',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ samplingMode: 'most-predictable' });
    const result = await session.promptStructured<{ answer: string }>(
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Inspect both' },
          { type: 'image', value: pngBytes },
          { type: 'audio', value: mp3Bytes },
        ],
      },
      standardAnswerSchema,
    );

    expect(result).toEqual({ answer: 'ok' });
    expect(bodies[0]['temperature']).toBe(0);
    expect(bodies[0]['top_p']).toBe(0.1);
    expect(bodies[0]['response_format']).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'response',
        schema: resolvedAnswerJsonSchema,
      },
    });
    expect(bodies[0]['messages']).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Inspect both' },
          {
            type: 'image_url',
            image_url: { url: `data:image/png;base64,${pngBase64}` },
          },
          {
            type: 'input_audio',
            input_audio: { data: mp3Base64, format: 'mp3' },
          },
        ],
      },
    ]);
  });

  it('preserves normalized multimodal parts and resolved sampling in promptToolTurn()', async () => {
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeJsonResponse({
        choices: [{ message: { content: 'Saw the chart.' } }],
      });
    });

    const provider = createOpenAiCompatibleProvider({
      model: 'gpt-4o',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession({ samplingMode: 'balanced' });

    const result = await session.promptToolTurn!({
      messages: [
        {
          id: 'u-1',
          role: 'user',
          content: 'Inspect this chart',
          parts: [
            { type: 'text', value: 'Inspect this chart' },
            { type: 'image', value: pngBytes },
          ],
          createdAt: new Date(0),
        },
      ],
      tools: [
        defineAiTool({
          name: 'read_metric',
          description: 'Reads a metric',
          execute: () => 42,
        }),
      ],
    });

    expect(result.text).toBe('Saw the chart.');
    expect(seenBody['temperature']).toBe(0.7);
    expect(seenBody['messages']).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Inspect this chart' },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${pngBase64}` } },
        ],
      },
    ]);
  });
});
