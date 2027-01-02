import { ReadableStream } from 'node:stream/web';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import {
  AiProviderStreamError,
  awsBedrockConverseWireDriver,
  createAwsBedrockConverseProvider,
  type AwsBedrockSignRequestInput,
} from '../index';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  pngBase64,
  pngBytes,
} from '../providers.test-utils';

/** Encodes a single binary AWS EventStream message for testing ConverseStream responses. */
function encodeAwsEventStreamFrame(
  headers: Record<string, string>,
  payload: Record<string, unknown>,
): Uint8Array {
  const encoder = new TextEncoder();
  const headerChunks: Uint8Array[] = [];
  let headersLength = 0;

  for (const [name, value] of Object.entries(headers)) {
    const nameBytes = encoder.encode(name);
    const valueBytes = encoder.encode(value);
    const entry = new Uint8Array(1 + nameBytes.byteLength + 1 + 2 + valueBytes.byteLength);
    const view = new DataView(entry.buffer);
    entry[0] = nameBytes.byteLength;
    entry.set(nameBytes, 1);
    entry[1 + nameBytes.byteLength] = 7; // string header type
    view.setUint16(2 + nameBytes.byteLength, valueBytes.byteLength, false);
    entry.set(valueBytes, 4 + nameBytes.byteLength);
    headerChunks.push(entry);
    headersLength += entry.byteLength;
  }

  const payloadBytes = encoder.encode(JSON.stringify(payload));
  const totalLength = 12 + headersLength + payloadBytes.byteLength + 4;
  const message = new Uint8Array(totalLength);
  const view = new DataView(message.buffer);
  view.setUint32(0, totalLength, false);
  view.setUint32(4, headersLength, false);
  view.setUint32(8, 0, false); // prelude CRC (unused by decoder)

  let offset = 12;
  for (const chunk of headerChunks) {
    message.set(chunk, offset);
    offset += chunk.byteLength;
  }
  message.set(payloadBytes, offset);
  // trailing 4 bytes message CRC left as 0
  return message;
}

function makeEventStreamResponse(frames: readonly Uint8Array[], splitMidFrame = false): Response {
  const total = frames.reduce((sum, f) => sum + f.byteLength, 0);
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const frame of frames) {
    combined.set(frame, offset);
    offset += frame.byteLength;
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (splitMidFrame && combined.byteLength > 10) {
        controller.enqueue(combined.subarray(0, 7));
        controller.enqueue(combined.subarray(7, 19));
        controller.enqueue(combined.subarray(19));
      } else {
        controller.enqueue(combined);
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'application/vnd.amazon.eventstream' },
  });
}

describe('awsBedrockConverseWireDriver', () => {
  it('invokes signer callback, serializes Converse requests, and decodes binary EventStream deltas & usage', async () => {
    const signerCalls: AwsBedrockSignRequestInput[] = [];
    let seenUrl = '';
    let seenHeaders: Record<string, string> = {};
    let seenBody: Record<string, unknown> = {};

    const signRequest = vi.fn(async (input: AwsBedrockSignRequestInput) => {
      signerCalls.push(input);
      return {
        headers: {
          ...input.headers,
          Authorization: 'AWS4-HMAC-SHA256 Credential=ASIA.../us-east-1/bedrock/aws4_request',
          'x-amz-date': '20270101T000000Z',
          'x-amz-security-token': 'short-lived-sts-token',
        },
      };
    });

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      seenHeaders = (init?.headers ?? {}) as Record<string, string>;
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;

      return makeEventStreamResponse(
        [
          encodeAwsEventStreamFrame(
            { ':event-type': 'contentBlockDelta', ':message-type': 'event' },
            { contentBlockIndex: 0, delta: { text: 'Hello ' } },
          ),
          encodeAwsEventStreamFrame(
            { ':event-type': 'contentBlockDelta', ':message-type': 'event' },
            { contentBlockIndex: 0, delta: { text: 'Bedrock!' } },
          ),
          encodeAwsEventStreamFrame(
            { ':event-type': 'messageStop', ':message-type': 'event' },
            { stopReason: 'end_turn' },
          ),
          encodeAwsEventStreamFrame(
            { ':event-type': 'metadata', ':message-type': 'event' },
            { usage: { inputTokens: 14, outputTokens: 6, totalTokens: 20 } },
          ),
        ],
        true,
      );
    });

    const provider = createAwsBedrockConverseProvider({
      model: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
      region: 'us-east-1',
      maxTokens: 1024,
      contextWindow: 200000,
      signRequest,
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({ systemPrompt: 'Be concise.' });
    const chunks: string[] = [];
    for await (const chunk of session.promptStreaming('Say hi')) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Hello ', 'Bedrock!']);
    expect(signRequest).toHaveBeenCalledTimes(1);
    expect(signerCalls[0]).toMatchObject({
      method: 'POST',
      region: 'us-east-1',
      service: 'bedrock',
    });
    expect(seenUrl).toBe(
      'https://bedrock-runtime.us-east-1.amazonaws.com/model/anthropic.claude-3-5-sonnet-20241022-v2%3A0/converse-stream',
    );
    expect(seenHeaders['Authorization']).toContain('AWS4-HMAC-SHA256');
    expect(seenHeaders['x-amz-security-token']).toBe('short-lived-sts-token');
    expect(seenBody).toEqual({
      messages: [{ role: 'user', content: [{ text: 'Say hi' }] }],
      system: [{ text: 'Be concise.' }],
      inferenceConfig: { maxTokens: 1024 },
    });
    expect(session.inputTokens).toBe(14);
    expect(session.outputTokens).toBe(6);
    expect(session.contextUsage).toBe(20);
    expect(session.contextWindow).toBe(200000);
    expect(session.finishReason).toBe('stop');
  });

  it('supports non-streaming Converse JSON via proxy baseUrl without signer and structured output tool', async () => {
    let seenUrl = '';
    let seenBody: Record<string, unknown> = {};

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeJsonResponse({
        output: {
          message: {
            role: 'assistant',
            content: [
              {
                toolUse: {
                  toolUseId: 'tu_struct_1',
                  name: 'json_response',
                  input: { score: 98, label: 'pass' },
                },
              },
            ],
          },
        },
        stopReason: 'tool_use',
        usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 },
      });
    });

    const provider = createAwsBedrockConverseProvider({
      baseUrl: '/api/bedrock',
      model: 'amazon.nova-pro-v1:0',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    const result = await session.promptStructured<{ score: number; label: string }>('Grade', {
      type: 'object',
      properties: { score: { type: 'number' }, label: { type: 'string' } },
      required: ['score', 'label'],
    });

    expect(seenUrl).toBe('/api/bedrock/model/amazon.nova-pro-v1%3A0/converse');
    expect(seenBody['toolConfig']).toBeDefined();
    expect(result).toEqual({ score: 98, label: 'pass' });
    expect(session.finishReason).toBe('tool-calls');
  });

  it('runs multi-step tool use via ConverseStream and injectAiAgent', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let turn = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      turn += 1;
      if (turn === 1) {
        return makeEventStreamResponse([
          encodeAwsEventStreamFrame(
            { ':event-type': 'contentBlockStart', ':message-type': 'event' },
            {
              contentBlockIndex: 0,
              start: { toolUse: { toolUseId: 'tu_weather_1', name: 'get_weather' } },
            },
          ),
          encodeAwsEventStreamFrame(
            { ':event-type': 'contentBlockDelta', ':message-type': 'event' },
            { contentBlockIndex: 0, delta: { toolUse: { input: '{"city":' } } },
          ),
          encodeAwsEventStreamFrame(
            { ':event-type': 'contentBlockDelta', ':message-type': 'event' },
            { contentBlockIndex: 0, delta: { toolUse: { input: '"Tokyo"}' } } },
          ),
          encodeAwsEventStreamFrame(
            { ':event-type': 'messageStop', ':message-type': 'event' },
            { stopReason: 'tool_use' },
          ),
        ]);
      }
      return makeStreamResponse([
        'data: {"contentBlockDelta":{"contentBlockIndex":0,"delta":{"text":"Tokyo is 19C."}}}\n\n',
        'data: {"messageStop":{"stopReason":"end_turn"}}\n\n',
        'data: {"metadata":{"usage":{"inputTokens":30,"outputTokens":5,"totalTokens":35}}}\n\n',
      ]);
    });

    const provider = createAwsBedrockConverseProvider({
      baseUrl: '/api/bedrock',
      model: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
      fetch: mockFetch as typeof fetch,
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        systemPrompt: 'Use weather tool.',
        tools: [createWeatherTool()],
      }),
    );

    const finalMsg = await agent.run('Weather in Tokyo?');
    expect(finalMsg?.content).toBe('Tokyo is 19C.');
    expect(seenBodies).toHaveLength(2);
    const secondMessages = seenBodies[1]['messages'] as Array<Record<string, unknown>>;
    expect(secondMessages.some((m) => JSON.stringify(m).includes('toolResult'))).toBe(true);
  });

  it('rejects direct AWS calls without signRequest/getAuthHeaders and handles eventstream exceptions', async () => {
    expect(() =>
      awsBedrockConverseWireDriver.buildRequest({
        config: { model: 'amazon.nova-lite-v1:0', region: 'us-east-1' },
        messages: [{ role: 'user', content: 'Hi' }],
        options: {},
        stream: false,
      }),
    ).toThrow(/signRequest/i);

    const mockFetch = vi.fn(async () =>
      makeEventStreamResponse([
        encodeAwsEventStreamFrame(
          { ':message-type': 'exception', ':exception-type': 'throttlingException' },
          { message: 'Rate exceeded' },
        ),
      ]),
    );

    const provider = createAwsBedrockConverseProvider({
      baseUrl: '/api/bedrock',
      model: 'amazon.nova-lite-v1:0',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    await expect(async () => {
      for await (const _chunk of session.promptStreaming('Hi')) {
        // consume
      }
    }).rejects.toThrow(AiProviderStreamError);
  });

  it('serializes multimodal image blocks for Bedrock Converse', async () => {
    const req = await awsBedrockConverseWireDriver.buildRequest({
      config: { baseUrl: '/api/bedrock', model: 'anthropic.claude-3-5-sonnet-20241022-v2:0' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Analyze' },
            { type: 'image', value: pngBytes },
          ],
        },
      ],
      options: {},
      stream: false,
    });

    const body = req.body as Record<string, unknown>;
    const messages = body['messages'] as Array<{ role: string; content: unknown[] }>;
    expect(messages[0].content).toEqual([
      { text: 'Analyze' },
      { image: { format: 'png', source: { bytes: pngBase64 } } },
    ]);
  });

  it('handles reasoning, stop reasons, non-streaming toolUse, exceptions, and stream format resolution', () => {
    const cfg = { baseUrl: '/api/bedrock', model: 'anthropic.claude-3-5-sonnet-20241022-v2:0' };

    expect(awsBedrockConverseWireDriver.parseFrame('raw', cfg)).toBeNull();
    expect(
      awsBedrockConverseWireDriver.parseFrame(
        {
          event: 'contentBlockDelta',
          data: { delta: { reasoningContent: { text: 'Thinking...' } } },
        },
        cfg,
      ),
    ).toEqual({ reasoning: 'Thinking...' });

    expect(
      awsBedrockConverseWireDriver.parseFrame(
        { validationException: { message: 'Bad schema' } },
        cfg,
      ),
    ).toMatchObject({ error: { message: 'Bad schema', code: 'validationException' } });

    expect(
      awsBedrockConverseWireDriver.parseFrame(
        {
          output: {
            message: {
              role: 'assistant',
              content: [
                { reasoningContent: { reasoningText: { text: 'Step 1' } } },
                { text: 'Answer' },
                { toolUse: { toolUseId: 'tu_1', name: 'get_weather', input: { city: 'Madrid' } } },
              ],
            },
          },
          stopReason: 'max_tokens',
          usage: { inputTokens: 5, outputTokens: 10 },
        },
        cfg,
      ),
    ).toMatchObject({
      text: 'Answer',
      reasoning: 'Step 1',
      finishReason: 'length',
      toolCalls: [{ id: 'tu_1', name: 'get_weather', args: { city: 'Madrid' } }],
    });

    for (const [stopReason, expected] of [
      ['stop_sequence', 'stop'],
      ['content_filtered', 'content-filter'],
      ['guardrail_intervened', 'content-filter'],
      ['custom_reason', 'other'],
    ] as const) {
      expect(
        awsBedrockConverseWireDriver.parseFrame({ messageStop: { stopReason } }, cfg),
      ).toMatchObject({ finishReason: expected });
    }

    const resolve = awsBedrockConverseWireDriver.resolveStreamFormat!;
    expect(
      resolve(
        new Response(null, { headers: { 'content-type': 'application/x-ndjson' } }),
        cfg,
        true,
      ),
    ).toBe('ndjson');
    expect(
      resolve(new Response(null, { headers: { 'content-type': 'application/json' } }), cfg, true),
    ).toBe('json');
    expect(
      resolve(
        new Response(null, { headers: { 'content-type': 'application/octet-stream' } }),
        cfg,
        true,
      ),
    ).toBe('aws-eventstream');
  });

  it('serializes inferenceConfig, guardrailConfig, additionalModelRequestFields, and tools', async () => {
    const req = await awsBedrockConverseWireDriver.buildRequest({
      config: {
        baseUrl: '/api/bedrock',
        model: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
        stopSequences: ['STOP'],
        guardrailConfig: { guardrailIdentifier: 'gr-1', guardrailVersion: '1' },
        additionalModelRequestFields: { top_k: 40 },
      },
      messages: [
        { role: 'system', content: 'Sys' },
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello' },
      ],
      options: {},
      sampling: { temperature: 0.3, topP: 0.9 },
      tools: [createWeatherTool()],
      stream: false,
    });

    const body = req.body as Record<string, unknown>;
    expect(body['inferenceConfig']).toEqual({
      temperature: 0.3,
      topP: 0.9,
      stopSequences: ['STOP'],
    });
    expect(body['guardrailConfig']).toEqual({ guardrailIdentifier: 'gr-1', guardrailVersion: '1' });
    expect(body['additionalModelRequestFields']).toEqual({ top_k: 40 });
    expect(body['toolConfig']).toMatchObject({
      tools: [{ toolSpec: { name: 'get_weather' } }],
    });

    expect(() =>
      awsBedrockConverseWireDriver.buildRequest({
        config: { model: 'amazon.nova-lite-v1:0' },
        messages: [{ role: 'user', content: 'Hi' }],
        options: {},
        stream: false,
      }),
    ).toThrow(/baseUrl.*region/i);
  });

  it('handles multimodal chatMessages, normalizedMessages, audio rejection, and plain-header signer', async () => {
    const req = await awsBedrockConverseWireDriver.buildRequest({
      config: {
        baseUrl: '/api/bedrock/converse',
        model: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
        signRequest: () => ({ 'x-custom-sig': 'sig-123' }),
      },
      messages: [],
      chatMessages: [
        { id: 's1', role: 'system', content: 'System note', createdAt: 1 },
        {
          id: 'u1',
          role: 'user',
          content: 'Look at this',
          parts: [
            { type: 'text', value: 'Look' },
            { type: 'image', value: new Blob([pngBytes], { type: 'image/jpeg' }) },
            { type: 'image', value: new Blob([pngBytes], { type: 'image/gif' }) },
            { type: 'image', value: new Blob([pngBytes], { type: 'image/webp' }) },
          ],
          createdAt: 2,
        },
        {
          id: 'a1',
          role: 'assistant',
          content: 'Calling tool',
          toolCalls: [{ id: 'tc1', name: 'get_weather', args: { city: 'Paris' } }],
          createdAt: 3,
        },
        {
          id: 't1',
          role: 'tool',
          content: 'Sunny',
          toolResult: { toolCallId: 'tc1', name: 'get_weather', isError: true },
          createdAt: 4,
        },
      ],
      options: {},
      stream: false,
    });

    expect(req.url).toBe('/api/bedrock/converse');
    expect(req.headers).toEqual({ 'x-custom-sig': 'sig-123' });
    const body = req.body as Record<string, unknown>;
    expect(body['system']).toEqual([{ text: 'System note' }]);
    const serialized = body['messages'] as Array<{ role: string; content: unknown[] }>;
    expect(serialized[0].content).toEqual([
      { text: 'Look' },
      { image: { format: 'jpeg', source: { bytes: pngBase64 } } },
      { image: { format: 'gif', source: { bytes: pngBase64 } } },
      { image: { format: 'webp', source: { bytes: pngBase64 } } },
    ]);

    const normReq = await awsBedrockConverseWireDriver.buildRequest({
      config: { baseUrl: '/api/bedrock', model: 'anthropic.claude-3-5-sonnet-20241022-v2:0' },
      messages: [],
      normalizedMessages: [
        { role: 'system', content: [{ type: 'text', text: 'Norm sys' }] },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Norm img' },
            { type: 'image', mimeType: 'image/png', data: pngBase64 },
          ],
        },
        { role: 'assistant', content: [{ type: 'text', text: 'Norm reply' }] },
      ],
      options: {},
      stream: false,
    });
    expect((normReq.body as Record<string, unknown>)['system']).toEqual([{ text: 'Norm sys' }]);

    await expect(
      awsBedrockConverseWireDriver.buildRequest({
        config: { baseUrl: '/api/bedrock', model: 'anthropic.claude-3-5-sonnet-20241022-v2:0' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'audio', value: new Blob([new Uint8Array([1, 2])], { type: 'audio/wav' }) },
            ],
          },
        ],
        options: {},
        stream: false,
      }),
    ).rejects.toThrow(/audio/i);
  });
});
