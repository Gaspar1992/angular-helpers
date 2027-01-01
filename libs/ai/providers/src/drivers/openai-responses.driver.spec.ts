import { describe, expect, it, vi } from 'vitest';
import { defineAiTool } from '@angular-helpers/ai';
import {
  AiProviderStreamError,
  createOpenAiResponsesProvider,
  openAiResponsesWireDriver,
} from '../index';
import { makeJsonResponse, makeStreamResponse } from '../providers.test-utils';

describe('openAiResponsesWireDriver', () => {
  it('supports OpenAI Responses API (/v1/responses) streaming SSE, structured output, previousResponseId, and usage', async () => {
    let seenUrl = '';
    let seenAuth = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      const headers = (init?.headers as Record<string, string>) ?? {};
      seenAuth = headers['Authorization'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'event: response.created\ndata: {"type":"response.created","response":{"id":"resp_2"}}\n\n',
        'event: response.output_text.delta\ndata: {"delta":"{\\"status\\":"}\n\n',
        'event: response.output_text.delta\ndata: {"delta":"\\"ok\\"}"}\n\n',
        'event: response.output_item.done\ndata: {"item":{"type":"function_call","call_id":"call_resp_1","name":"notify","arguments":"{\\"channel\\":\\"ops\\"}"}}\n\n',
        'event: response.completed\ndata: {"response":{"id":"resp_2","usage":{"input_tokens":30,"output_tokens":12,"total_tokens":42}}}\n\n',
      ]);
    });

    let prevId: string | undefined = 'resp_1';
    const provider = createOpenAiResponsesProvider({
      baseUrl: 'https://api.openai.com/v1/',
      model: 'gpt-4.1-mini',
      apiKey: 'sk-resp-test',
      instructions: 'Follow policy.',
      previousResponseId: () => prevId,
      store: true,
      maxOutputTokens: 512,
      structuredOutputName: 'status_payload',
      structuredOutputStrict: true,
      contextWindow: 128000,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ systemPrompt: 'Be concise.' });
    const snapshots: Array<{ status?: string }> = [];
    for await (const snap of session.promptStructuredStreaming!<{ status: string }>('Ping', {
      type: 'object',
      properties: { status: { type: 'string' } },
      required: ['status'],
      additionalProperties: false,
    })) {
      snapshots.push(snap);
    }

    expect(seenUrl).toBe('https://api.openai.com/v1/responses');
    expect(seenAuth).toBe('Bearer sk-resp-test');
    expect(seenBody['model']).toBe('gpt-4.1-mini');
    expect(seenBody['instructions']).toBe('Follow policy.\n\nBe concise.');
    expect(seenBody['previous_response_id']).toBe('resp_1');
    expect(seenBody['store']).toBe(true);
    expect(seenBody['max_output_tokens']).toBe(512);
    expect(seenBody['stream']).toBe(true);
    expect(seenBody['input']).toEqual([{ role: 'user', content: 'Ping' }]);
    expect(seenBody['text']).toEqual({
      format: {
        type: 'json_schema',
        name: 'status_payload',
        strict: true,
        schema: {
          type: 'object',
          properties: { status: { type: 'string' } },
          required: ['status'],
          additionalProperties: false,
        },
      },
    });
    expect(snapshots[snapshots.length - 1]).toEqual({ status: 'ok' });
    expect(session.contextUsage).toBe(42);
    expect(session.contextWindow).toBe(128000);

    // Verify parseFrame extracts function_call from response.output_item.done SSE envelope.
    const toolFrame = openAiResponsesWireDriver.parseFrame(
      {
        event: 'response.output_item.done',
        data: {
          item: {
            type: 'function_call',
            call_id: 'call_resp_1',
            name: 'notify',
            arguments: '{"channel":"ops"}',
          },
        },
      },
      { model: 'gpt-4.1-mini' },
    );
    expect(toolFrame).toEqual({
      toolCalls: [{ id: 'call_resp_1', name: 'notify', args: { channel: 'ops' } }],
    });

    prevId = undefined;
  });

  it('supports OpenAI Responses API non-streaming JSON output arrays and multi-turn tool calling', async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    let callCount = 0;
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      callCount += 1;
      if (callCount === 1) {
        return makeJsonResponse({
          id: 'resp_tool_1',
          object: 'response',
          output: [
            {
              type: 'function_call',
              call_id: 'call_weather_1',
              name: 'getWeather',
              arguments: '{"city":"Madrid"}',
            },
          ],
          usage: { input_tokens: 18, output_tokens: 11, total_tokens: 29 },
        });
      }
      return makeJsonResponse({
        id: 'resp_tool_2',
        object: 'response',
        output: [
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: 'Madrid is 22C and sunny.' }],
          },
        ],
        usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 },
      });
    });

    const provider = createOpenAiResponsesProvider({
      model: 'gpt-4.1-mini',
      apiKey: 'sk-resp-tools',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ systemPrompt: 'You are a weather assistant.' });
    const weatherTool = defineAiTool({
      name: 'getWeather',
      description: 'Fetch weather by city',
      inputSchema: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      },
      execute: async () => ({ tempC: 22 }),
    });

    const turn1 = await session.promptToolTurn!({
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'What is the weather in Madrid?',
          createdAt: new Date(0),
        },
      ],
      tools: [weatherTool],
    });

    expect(turn1.toolCalls).toEqual([
      { id: 'call_weather_1', name: 'getWeather', args: { city: 'Madrid' } },
    ]);
    expect(session.contextUsage).toBe(29);
    expect(capturedBodies[0]['instructions']).toBe('You are a weather assistant.');
    expect(capturedBodies[0]['tools']).toEqual([
      {
        type: 'function',
        name: 'getWeather',
        description: 'Fetch weather by city',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      },
    ]);

    const turn2 = await session.promptToolTurn!({
      messages: [
        {
          id: 'm1',
          role: 'user',
          content: 'What is the weather in Madrid?',
          createdAt: new Date(0),
        },
        {
          id: 'm2',
          role: 'assistant',
          content: '',
          toolCalls: turn1.toolCalls,
          createdAt: new Date(1),
        },
        {
          id: 'm3',
          role: 'tool',
          content: '{"tempC":22}',
          toolResult: { toolCallId: 'call_weather_1', name: 'getWeather', output: { tempC: 22 } },
          createdAt: new Date(2),
        },
      ],
      tools: [weatherTool],
    });

    expect(turn2.text).toBe('Madrid is 22C and sunny.');
    expect(session.contextUsage).toBe(50);
    expect(capturedBodies[1]['input']).toEqual([
      { role: 'user', content: 'What is the weather in Madrid?' },
      {
        type: 'function_call',
        call_id: 'call_weather_1',
        name: 'getWeather',
        arguments: '{"city":"Madrid"}',
      },
      {
        type: 'function_call_output',
        call_id: 'call_weather_1',
        output: '{"tempC":22}',
      },
    ]);
  });

  it('covers openAiResponsesWireDriver serialization and frame parsing edge cases', () => {
    const config = {
      model: 'gpt-4.1-mini',
      previousResponseId: 'resp_static',
      contextWindow: 64000,
    };

    // buildRequest with system + assistant(text + toolCalls) + assistant(text only) in chatMessages
    const chatReq = openAiResponsesWireDriver.buildRequest({
      config,
      messages: [],
      chatMessages: [
        { id: 's1', role: 'system', content: 'System rule', createdAt: new Date(0) },
        {
          id: 'a1',
          role: 'assistant',
          content: 'Calling tool',
          toolCalls: [{ id: 'c1', name: 'ping', args: { x: 1 } }],
          createdAt: new Date(1),
        },
        { id: 'a2', role: 'assistant', content: 'All set', createdAt: new Date(2) },
      ],
      stream: false,
    });
    expect(chatReq.body).toMatchObject({
      instructions: 'System rule',
      previous_response_id: 'resp_static',
      input: [
        { role: 'assistant', content: 'Calling tool' },
        { type: 'function_call', call_id: 'c1', name: 'ping', arguments: '{"x":1}' },
        { role: 'assistant', content: 'All set' },
      ],
    });

    // buildRequest with assistant message in non-chatMessages path
    const msgReq = openAiResponsesWireDriver.buildRequest({
      config: { model: 'gpt-4.1-mini' },
      messages: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
      stream: true,
    });
    expect(msgReq.headers).toBeUndefined();
    expect(msgReq.body).toMatchObject({
      input: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
    });

    // parseFrame edge cases
    expect(openAiResponsesWireDriver.parseFrame('raw', config)).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        { type: 'response.output_text.delta', delta: '' },
        config,
      ),
    ).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.output_item.done',
          data: {
            item: { type: 'function_call', id: 'fc_fallback', name: 'run', arguments: '{}' },
          },
        },
        config,
      ),
    ).toEqual({ toolCalls: [{ id: 'fc_fallback', name: 'run', args: {} }] });
    expect(
      openAiResponsesWireDriver.parseFrame(
        { event: 'response.output_item.done', data: { item: { type: 'function_call' } } },
        config,
      ),
    ).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        { event: 'response.output_item.done', data: { item: { type: 'message' } } },
        config,
      ),
    ).toBeNull();
    expect(
      openAiResponsesWireDriver.parseFrame(
        { type: 'response.incomplete', usage: { input_tokens: 7, output_tokens: 3 } },
        config,
      ),
    ).toEqual({
      usage: { inputTokens: 7, outputTokens: 3, contextWindow: 64000 },
      finishReason: 'length',
    });
    expect(
      openAiResponsesWireDriver.parseFrame(
        { type: 'response.completed', response: { usage: {} } },
        config,
      ),
    ).toEqual({ finishReason: 'stop' });

    // Non-streaming JSON with output_text shorthand and malformed entries skipped
    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          output: [null, { type: 'message', content: [null, { type: 'text', text: '' }] }],
          output_text: 'Shorthand output',
        },
        config,
      ),
    ).toEqual({ text: 'Shorthand output' });
    expect(openAiResponsesWireDriver.parseFrame({}, config)).toBeNull();
  });

  it('rejects streams with AiProviderStreamError on response.failed and SSE error frames without committing partial text', async () => {
    let turn = 0;
    const seenBodies: Record<string, unknown>[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      turn += 1;
      if (turn === 1) {
        return makeStreamResponse([
          'event: response.output_text.delta\ndata: {"delta":"Partial "}\n\n',
          'event: response.failed\ndata: {"type":"response.failed","response":{"id":"resp_err","status":"failed","error":{"code":"server_error","type":"api_error","message":"Upstream model failure"}}}\n\n',
        ]);
      }
      if (turn === 2) {
        return makeStreamResponse([
          'event: error\ndata: {"type":"error","code":"rate_limit_exceeded","message":"Too many requests"}\n\n',
        ]);
      }
      return makeJsonResponse({
        id: 'resp_ok',
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Recovered' }] }],
      });
    });

    const provider = createOpenAiResponsesProvider({
      model: 'gpt-4.1-mini',
      apiKey: 'sk-test',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    const received: string[] = [];
    let caughtError: unknown;
    try {
      for await (const chunk of session.promptStreaming('Fail turn 1')) {
        received.push(chunk);
      }
    } catch (error) {
      caughtError = error;
    }

    expect(received).toEqual(['Partial ']);
    expect(caughtError).toBeInstanceOf(AiProviderStreamError);
    expect(caughtError).toMatchObject({
      driverId: 'openai-responses',
      code: 'server_error',
      type: 'api_error',
      message: 'Upstream model failure',
    });
    expect(session.finishReason).toBe('error');

    await expect(
      (async () => {
        for await (const _chunk of session.promptToolTurnStreaming!({
          messages: [{ id: 'u1', role: 'user', content: 'Fail turn 2', createdAt: new Date(0) }],
          tools: [],
        })) {
          // consume
        }
      })(),
    ).rejects.toMatchObject({
      name: 'AiProviderStreamError',
      driverId: 'openai-responses',
      code: 'rate_limit_exceeded',
      message: 'Too many requests',
    });

    // Follow-up turn succeeds and does NOT contain partial text from failed turn 1
    const reply = await session.prompt('Try again');
    expect(reply).toBe('Recovered');
    expect(session.finishReason).toBe('stop');
    expect(seenBodies[2]['input']).toEqual([{ role: 'user', content: 'Try again' }]);

    // Direct parseFrame coverage for string error frame and non-streaming failed JSON
    expect(
      openAiResponsesWireDriver.parseFrame(
        { event: 'error', data: 'Raw SSE error' },
        { model: 'gpt-4.1-mini' },
      ),
    ).toEqual({
      error: { message: 'Raw SSE error', raw: 'Raw SSE error' },
      finishReason: 'error',
    });
    expect(
      openAiResponsesWireDriver.parseFrame(
        { status: 'failed', error: { code: 'invalid_request', message: 'Bad input' } },
        { model: 'gpt-4.1-mini' },
      ),
    ).toEqual({
      error: {
        message: 'Bad input',
        code: 'invalid_request',
        raw: { code: 'invalid_request', message: 'Bad input' },
      },
      finishReason: 'error',
    });
  });

  it('emits toolCallDeltas for response.function_call_arguments.delta and normalizes finishReason', () => {
    const config = { model: 'gpt-4.1-mini', contextWindow: 128000 };

    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.function_call_arguments.delta',
          data: {
            type: 'response.function_call_arguments.delta',
            output_index: 1,
            call_id: 'call_42',
            name: 'getWeather',
            delta: '{"city":"Mad',
          },
        },
        config,
      ),
    ).toEqual({
      toolCallDeltas: [
        { index: 1, id: 'call_42', name: 'getWeather', argumentsDelta: '{"city":"Mad' },
      ],
    });

    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.function_call_arguments.delta',
          data: { item_id: 'fc_1', delta: 'rid"}' },
        },
        config,
      ),
    ).toEqual({
      toolCallDeltas: [{ index: 0, id: 'fc_1', argumentsDelta: 'rid"}' }],
    });

    expect(
      openAiResponsesWireDriver.parseFrame(
        { event: 'response.function_call_arguments.delta', data: { delta: '' } },
        config,
      ),
    ).toBeNull();

    // finishReason + responseId on response.completed and response.incomplete
    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.completed',
          data: {
            response: {
              id: 'resp_done_1',
              status: 'completed',
              output: [{ type: 'function_call', call_id: 'c1', name: 'ping', arguments: '{}' }],
            },
          },
        },
        config,
      ),
    ).toEqual({
      finishReason: 'tool-calls',
      responseId: 'resp_done_1',
    });

    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.incomplete',
          data: {
            response: {
              id: 'resp_inc_1',
              status: 'incomplete',
              incomplete_details: { reason: 'content_filter' },
            },
          },
        },
        config,
      ),
    ).toEqual({
      finishReason: 'content-filter',
    });

    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          id: 'resp_json_inc',
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output_text: 'Truncated text',
        },
        config,
      ),
    ).toEqual({
      text: 'Truncated text',
      finishReason: 'length',
      responseId: 'resp_json_inc',
    });

    expect(
      openAiResponsesWireDriver.parseFrame({ id: 'resp_cancelled', status: 'cancelled' }, config),
    ).toEqual({
      finishReason: 'other',
      responseId: 'resp_cancelled',
    });
  });

  it('auto-chains previous_response_id per session when autoChainResponses is enabled while respecting explicit overrides and destroy()', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let callIndex = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      callIndex += 1;

      if (callIndex === 1) {
        return makeStreamResponse([
          'event: response.output_text.delta\ndata: {"delta":"Turn 1"}\n\n',
          'event: response.completed\ndata: {"response":{"id":"resp_chain_1","status":"completed"}}\n\n',
        ]);
      }
      if (callIndex === 2) {
        return makeJsonResponse({
          id: 'resp_chain_2',
          status: 'completed',
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'Turn 2' }] }],
        });
      }
      if (callIndex === 3) {
        return makeJsonResponse({
          id: 'resp_chain_3',
          status: 'completed',
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'Turn 3' }] }],
        });
      }
      return makeJsonResponse({
        id: 'resp_fresh_1',
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Fresh session' }] }],
      });
    });

    let explicitOverride: string | undefined;
    const provider = createOpenAiResponsesProvider({
      model: 'gpt-4.1-mini',
      apiKey: 'sk-chain',
      autoChainResponses: true,
      previousResponseId: () => explicitOverride,
      fetch: mockFetch as typeof fetch,
    });

    const session1 = await provider.createSession();

    // Turn 1 (streaming): no previous_response_id yet; captures resp_chain_1
    let t1 = '';
    for await (const chunk of session1.promptStreaming('Hello')) {
      t1 += chunk;
    }
    expect(t1).toBe('Turn 1');
    expect(seenBodies[0]['previous_response_id']).toBeUndefined();

    // Turn 2 (non-streaming): automatically sends previous_response_id: 'resp_chain_1'; captures resp_chain_2
    const t2 = await session1.prompt('Follow up');
    expect(t2).toBe('Turn 2');
    expect(seenBodies[1]['previous_response_id']).toBe('resp_chain_1');

    // Turn 3: explicit previousResponseId getter takes precedence over resp_chain_2
    explicitOverride = 'resp_explicit_override';
    const t3 = await session1.prompt('Override');
    expect(t3).toBe('Turn 3');
    expect(seenBodies[2]['previous_response_id']).toBe('resp_explicit_override');
    explicitOverride = undefined;

    // Destroy resets tracked ID and a new session (as on clear()) starts clean without leaking resp_chain_3
    session1.destroy();
    const session2 = await provider.createSession();
    const fresh = await session2.prompt('New chat');
    expect(fresh).toBe('Fresh session');
    expect(seenBodies[3]['previous_response_id']).toBeUndefined();
  });

  it('parses OpenAI Responses reasoning deltas, annotation events, and non-streaming reasoning/annotations', async () => {
    const config = { model: 'o3-mini' };

    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.reasoning_summary_text.delta',
          data: { type: 'response.reasoning_summary_text.delta', delta: 'Summarizing proof. ' },
        },
        config,
      ),
    ).toEqual({ reasoning: 'Summarizing proof. ' });

    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          event: 'response.output_text.annotation.added',
          data: {
            type: 'response.output_text.annotation.added',
            annotation: {
              type: 'url_citation',
              title: 'OpenAI Docs',
              url: 'https://platform.openai.com/docs',
              start_index: 5,
              end_index: 25,
            },
          },
        },
        config,
      ),
    ).toEqual({
      citations: [
        {
          title: 'OpenAI Docs',
          url: 'https://platform.openai.com/docs',
          startIndex: 5,
          endIndex: 25,
          metadata: { type: 'url_citation' },
        },
      ],
    });

    // Non-streaming output with reasoning item and annotated message
    expect(
      openAiResponsesWireDriver.parseFrame(
        {
          output: [
            {
              type: 'reasoning',
              summary: [{ type: 'summary_text', text: 'Checked reference.' }],
            },
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: 'Verified fact.',
                  annotations: [
                    {
                      type: 'url_citation',
                      title: 'Reference',
                      url: 'https://example.test/ref',
                      start_index: 0,
                      end_index: 14,
                    },
                  ],
                },
              ],
            },
          ],
        },
        config,
      ),
    ).toEqual({
      text: 'Verified fact.',
      reasoning: 'Checked reference.',
      citations: [
        {
          title: 'Reference',
          url: 'https://example.test/ref',
          startIndex: 0,
          endIndex: 14,
          metadata: { type: 'url_citation' },
        },
      ],
    });
  });
});
