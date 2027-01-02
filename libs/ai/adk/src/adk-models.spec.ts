// @vitest-environment node
import {
  InMemoryRunner,
  LlmAgent,
  LLMRegistry,
  type LlmRequest,
  type LlmResponse,
} from '@google/adk';
import { describe, expect, it, vi } from 'vitest';
import { defineAiTool } from '@angular-helpers/ai';
import { defineAiProviderDriver } from '@angular-helpers/ai/providers';
import {
  AdkWireDriverLlm,
  createAdkAnthropicModel,
  createAdkOllamaModel,
  createAdkOpenAiModel,
  createAdkOpenAiResponsesModel,
  createAdkWebHandler,
  createAdkWireModel,
  geminiSchemaToJsonSchema,
  registerAdkAnthropicModels,
  registerAdkOllamaModels,
  registerAdkOpenAiModels,
  registerAdkOpenAiResponsesModels,
  registerAdkWireModel,
  toAdkFunctionTool,
} from './index';
import {
  applyGenerationConfigToWireBody,
  extractSystemInstructionText,
  translateAdkContentsToChatMessages,
} from './adk-llm-translation';

function createLlmRequest(overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    contents: [{ role: 'user', parts: [{ text: 'Hello!' }] }],
    liveConnectConfig: {},
    toolsDict: {},
    ...overrides,
  };
}

function makeStreamResponse(
  chunks: readonly string[],
  contentType = 'text/event-stream',
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': contentType },
  });
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function collectResponses(gen: AsyncGenerator<LlmResponse, void>): Promise<LlmResponse[]> {
  const results: LlmResponse[] = [];
  for await (const item of gen) {
    results.push(item);
  }
  return results;
}

describe('@angular-helpers/ai/adk multi-model support', () => {
  describe('translation helpers', () => {
    it('converts Gemini Schema (uppercase types + nullable + nested) to JSON Schema', () => {
      const converted = geminiSchemaToJsonSchema({
        type: 'OBJECT',
        title: 'WeatherInput',
        description: 'Weather lookup parameters',
        properties: {
          city: { type: 'STRING', pattern: '^[A-Za-z ]+$', description: 'City name' },
          units: { type: 'STRING', enum: ['c', 'f'], default: 'c' },
          days: { type: 'INTEGER', minimum: 1, maximum: 7, nullable: true },
          tags: { type: 'ARRAY', items: { type: 'STRING', format: 'uuid' } },
          extra: { anyOf: [{ type: 'STRING' }, { type: 'NUMBER' }] },
        },
        required: ['city'],
      });

      expect(converted).toEqual({
        type: 'object',
        title: 'WeatherInput',
        description: 'Weather lookup parameters',
        properties: {
          city: { type: 'string', pattern: '^[A-Za-z ]+$', description: 'City name' },
          units: { type: 'string', enum: ['c', 'f'], default: 'c' },
          days: { type: ['integer', 'null'], minimum: 1, maximum: 7 },
          tags: { type: 'array', items: { type: 'string', format: 'uuid' } },
          extra: { anyOf: [{ type: 'string' }, { type: 'number' }] },
        },
        required: ['city'],
      });

      expect(geminiSchemaToJsonSchema(null)).toEqual({ type: 'object', properties: {} });
      expect(geminiSchemaToJsonSchema({ description: 'fallback' })).toEqual({
        description: 'fallback',
        type: 'object',
        properties: {},
      });
    });

    it('extracts systemInstruction from string, Part, Part[], and Content shapes', () => {
      expect(extractSystemInstructionText(undefined)).toBeUndefined();
      expect(extractSystemInstructionText('   ')).toBeUndefined();
      expect(extractSystemInstructionText('Be concise.')).toBe('Be concise.');
      expect(extractSystemInstructionText({ text: 'Single part' })).toBe('Single part');
      expect(
        extractSystemInstructionText([
          'Line 1',
          { text: 'Line 2' },
          { text: 'Hidden thought', thought: true },
        ]),
      ).toBe('Line 1\nLine 2');
      expect(
        extractSystemInstructionText({
          role: 'system',
          parts: [{ text: 'Part A' }, { text: 'Part B' }],
        }),
      ).toBe('Part A\nPart B');
    });

    it('translates multi-turn contents with functionCall and functionResponse into chatMessages', () => {
      const req = createLlmRequest({
        config: { systemInstruction: 'You are a weather bot.' },
        contents: [
          { role: 'user', parts: [{ text: 'Weather in Madrid?' }] },
          {
            role: 'model',
            parts: [
              { text: 'Checking...' },
              { functionCall: { name: 'get_weather', args: { city: 'Madrid' } } },
            ],
          },
          {
            role: 'user',
            parts: [
              {
                functionResponse: {
                  name: 'get_weather',
                  response: { city: 'Madrid', tempC: 24 },
                },
              },
              { text: 'Please summarize.' },
            ],
          },
          { role: 'model', parts: [{ text: 'It is 24°C in Madrid.' }] },
          { role: 'user', parts: [] },
        ],
      });

      const { chatMessages, messages } = translateAdkContentsToChatMessages(req);
      expect(chatMessages.map((m) => m.role)).toEqual([
        'system',
        'user',
        'assistant',
        'tool',
        'user',
        'assistant',
      ]);
      expect(chatMessages[2]?.toolCalls?.[0]?.name).toBe('get_weather');
      expect(chatMessages[2]?.toolCalls?.[0]?.args).toEqual({ city: 'Madrid' });
      expect(chatMessages[3]?.toolResult?.toolCallId).toBe(chatMessages[2]?.toolCalls?.[0]?.id);
      expect(chatMessages[3]?.content).toBe('{"city":"Madrid","tempC":24}');
      expect(messages.every((m) => m.role !== 'tool')).toBe(true);
    });

    it('maps generation config across anthropic, ollama, and openai-compatible bodies', () => {
      const genConfig = {
        temperature: 0.3,
        maxOutputTokens: 512,
        topP: 0.9,
        stopSequences: ['END'],
      };

      expect(applyGenerationConfigToWireBody({ model: 'claude' }, 'anthropic', genConfig)).toEqual({
        model: 'claude',
        max_tokens: 512,
        temperature: 0.3,
        top_p: 0.9,
        stop_sequences: ['END'],
      });

      expect(
        applyGenerationConfigToWireBody(
          { model: 'llama3.2', options: { num_ctx: 8192 } },
          'ollama',
          genConfig,
        ),
      ).toEqual({
        model: 'llama3.2',
        options: {
          num_ctx: 8192,
          temperature: 0.3,
          num_predict: 512,
          top_p: 0.9,
          stop: ['END'],
        },
      });

      expect(
        applyGenerationConfigToWireBody({ model: 'gpt-4o' }, 'openai-compatible', genConfig),
      ).toEqual({
        model: 'gpt-4o',
        temperature: 0.3,
        max_tokens: 512,
        top_p: 0.9,
        stop: ['END'],
      });

      expect(applyGenerationConfigToWireBody({ model: 'gpt-4o' }, 'openai-compatible', {})).toEqual(
        { model: 'gpt-4o' },
      );

      expect(
        applyGenerationConfigToWireBody({ model: 'gpt-4.1-mini' }, 'openai-responses', genConfig),
      ).toEqual({
        model: 'gpt-4.1-mini',
        temperature: 0.3,
        max_output_tokens: 512,
        top_p: 0.9,
      });
    });
  });

  describe('createAdkAnthropicModel()', () => {
    it('translates non-streaming request, tools, generation config, and response with usage', async () => {
      let capturedUrl = '';
      let capturedInit: RequestInit | undefined;

      const mockFetch: typeof fetch = vi.fn(async (input, init) => {
        capturedUrl = String(input);
        capturedInit = init;
        return makeJsonResponse({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          content: [
            { type: 'text', text: 'Let me check the weather.' },
            {
              type: 'tool_use',
              id: 'toolu_1',
              name: 'get_weather',
              input: { city: 'Madrid' },
            },
          ],
          usage: { input_tokens: 42, output_tokens: 18 },
        });
      });

      const model = createAdkAnthropicModel({
        model: 'claude-sonnet-4-5',
        apiKey: 'sk-ant-test',
        baseUrl: 'https://api.anthropic.com/v1',
        headers: { 'x-custom': 'yes' },
        fetch: mockFetch,
      });

      const responses = await collectResponses(
        model.generateContentAsync(
          createLlmRequest({
            config: {
              systemInstruction: 'Use tools when needed.',
              temperature: 0.2,
              maxOutputTokens: 1024,
              topP: 0.95,
              tools: [
                {
                  functionDeclarations: [
                    {
                      name: 'get_weather',
                      description: 'Get weather by city',
                      parameters: {
                        type: 'OBJECT' as never,
                        properties: { city: { type: 'STRING' as never } },
                        required: ['city'],
                      },
                    },
                  ],
                },
              ],
            },
          }),
          false,
        ),
      );

      expect(capturedUrl).toBe('https://api.anthropic.com/v1/messages');
      const headers = capturedInit?.headers as Record<string, string>;
      expect(headers['x-api-key']).toBe('sk-ant-test');
      expect(headers['anthropic-version']).toBe('2023-06-01');
      expect(headers['x-custom']).toBe('yes');

      const sentBody = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
      expect(sentBody['model']).toBe('claude-sonnet-4-5');
      expect(sentBody['system']).toBe('Use tools when needed.');
      expect(sentBody['max_tokens']).toBe(1024);
      expect(sentBody['temperature']).toBe(0.2);
      expect(sentBody['top_p']).toBe(0.95);
      expect(sentBody['stream']).toBe(false);
      expect(sentBody['tools']).toEqual([
        {
          name: 'get_weather',
          description: 'Get weather by city',
          input_schema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
      ]);

      expect(responses).toHaveLength(1);
      expect(responses[0]).toEqual({
        content: {
          role: 'model',
          parts: [
            { text: 'Let me check the weather.' },
            {
              functionCall: {
                id: 'toolu_1',
                name: 'get_weather',
                args: { city: 'Madrid' },
              },
            },
          ],
        },
        partial: false,
        turnComplete: true,
        usageMetadata: {
          promptTokenCount: 42,
          candidatesTokenCount: 18,
          totalTokenCount: 60,
        },
      });
    });

    it('streams Anthropic text deltas and tool_use input_json_delta without leaking JSON as text', async () => {
      const sseFrames = [
        'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":15}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Checking "}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"now."}}\n\n',
        'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_99","name":"get_weather","input":{}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"city\\":"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"Tokyo\\"}"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":20}}\n\n',
      ];

      const model = createAdkAnthropicModel({
        model: 'claude-sonnet-4-5',
        apiKey: 'sk-ant-test',
        fetch: vi.fn(async () => makeStreamResponse(sseFrames)),
      });

      const responses = await collectResponses(
        model.generateContentAsync(createLlmRequest(), true),
      );

      expect(responses).toHaveLength(3);
      expect(responses[0]).toEqual({
        content: { role: 'model', parts: [{ text: 'Checking ' }] },
        partial: true,
      });
      expect(responses[1]).toEqual({
        content: { role: 'model', parts: [{ text: 'now.' }] },
        partial: true,
      });
      expect(responses[2]).toEqual({
        content: {
          role: 'model',
          parts: [
            { text: 'Checking now.' },
            {
              functionCall: {
                id: 'toolu_99',
                name: 'get_weather',
                args: { city: 'Tokyo' },
              },
            },
          ],
        },
        partial: false,
        turnComplete: true,
        usageMetadata: {
          promptTokenCount: 15,
          candidatesTokenCount: 20,
          totalTokenCount: 35,
        },
      });
    });
  });

  describe('createAdkOpenAiModel()', () => {
    it('supports custom baseUrl (LM Studio / vLLM / Groq / Together) and streaming tool_calls deltas', async () => {
      let capturedUrl = '';
      let capturedHeaders: Record<string, string> = {};

      const sseFrames = [
        'data: {"choices":[{"delta":{"content":"Sure, "}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_abc","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"Lisbon\\"}"}}]}}]}\n\n',
        'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":8,"total_tokens":18}}\n\n',
        'data: [DONE]\n\n',
      ];

      const model = createAdkOpenAiModel({
        model: 'llama-3.3-70b-versatile',
        baseUrl: 'https://api.groq.com/openai/v1',
        apiKey: 'gsk_test',
        fetch: vi.fn(async (input, init) => {
          capturedUrl = String(input);
          capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
          return makeStreamResponse(sseFrames);
        }),
      });

      const responses = await collectResponses(
        model.generateContentAsync(createLlmRequest(), true),
      );

      expect(capturedUrl).toBe('https://api.groq.com/openai/v1/chat/completions');
      expect(capturedHeaders['Authorization']).toBe('Bearer gsk_test');

      expect(responses).toHaveLength(2);
      expect(responses[0]).toEqual({
        content: { role: 'model', parts: [{ text: 'Sure, ' }] },
        partial: true,
      });
      expect(responses[1]).toEqual({
        content: {
          role: 'model',
          parts: [
            { text: 'Sure, ' },
            {
              functionCall: {
                id: 'call_abc',
                name: 'get_weather',
                args: { city: 'Lisbon' },
              },
            },
          ],
        },
        partial: false,
        turnComplete: true,
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 8,
          totalTokenCount: 18,
        },
      });
    });

    it('handles non-streaming OpenAI response without API key for local OpenAI-compatible servers', async () => {
      let capturedHeaders: Record<string, string> = {};
      const model = createAdkOpenAiModel({
        model: 'qwen2.5-coder',
        baseUrl: 'http://localhost:1234/v1',
        fetch: vi.fn(async (_input, init) => {
          capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
          return makeJsonResponse({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: 'Hello from LM Studio!',
                },
              },
            ],
            usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
          });
        }),
      });

      const responses = await collectResponses(
        model.generateContentAsync(createLlmRequest(), false),
      );

      expect(capturedHeaders['Authorization']).toBeUndefined();
      expect(responses).toHaveLength(1);
      expect(responses[0]?.content?.parts).toEqual([{ text: 'Hello from LM Studio!' }]);
      expect(responses[0]?.usageMetadata).toEqual({
        promptTokenCount: 5,
        candidatesTokenCount: 4,
        totalTokenCount: 9,
      });
    });
  });

  describe('createAdkOpenAiResponsesModel() & registerAdkOpenAiResponsesModels()', () => {
    it('streams OpenAI Responses SSE, maps max_output_tokens, and surfaces response.failed errors', async () => {
      let capturedUrl = '';
      let capturedBody: Record<string, unknown> = {};
      let callCount = 0;

      const model = createAdkOpenAiResponsesModel({
        model: 'gpt-4.1-mini',
        apiKey: 'sk-resp-adk',
        fetch: vi.fn(async (input, init) => {
          capturedUrl = String(input);
          capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          callCount += 1;
          if (callCount === 1) {
            return makeStreamResponse([
              'event: response.output_text.delta\ndata: {"delta":"Hello "}\n\n',
              'event: response.output_text.delta\ndata: {"delta":"Responses!"}\n\n',
              'event: response.completed\ndata: {"response":{"id":"resp_adk_1","status":"completed","usage":{"input_tokens":12,"output_tokens":6,"total_tokens":18}}}\n\n',
            ]);
          }
          return makeStreamResponse([
            'event: response.failed\ndata: {"type":"response.failed","response":{"status":"failed","error":{"code":"server_error","message":"Responses backend error"}}}\n\n',
          ]);
        }),
      });

      const responses = await collectResponses(
        model.generateContentAsync(
          createLlmRequest({
            config: {
              systemInstruction: 'Be helpful.',
              temperature: 0.4,
              maxOutputTokens: 256,
            },
          }),
          true,
        ),
      );

      expect(capturedUrl).toBe('https://api.openai.com/v1/responses');
      expect(capturedBody['model']).toBe('gpt-4.1-mini');
      expect(capturedBody['max_output_tokens']).toBe(256);
      expect(capturedBody['temperature']).toBe(0.4);
      expect(responses).toHaveLength(3);
      expect(responses[0]).toEqual({
        content: { role: 'model', parts: [{ text: 'Hello ' }] },
        partial: true,
      });
      expect(responses[2]).toEqual({
        content: { role: 'model', parts: [{ text: 'Hello Responses!' }] },
        partial: false,
        turnComplete: true,
        usageMetadata: {
          promptTokenCount: 12,
          candidatesTokenCount: 6,
          totalTokenCount: 18,
        },
      });

      const errResponses = await collectResponses(
        model.generateContentAsync(createLlmRequest(), true),
      );
      expect(errResponses).toEqual([
        {
          errorCode: 'server_error',
          errorMessage: 'Responses backend error',
        },
      ]);
    });

    it('registers openai-responses/* in LLMRegistry with OPENAI_API_KEY fallback and prefix stripping', async () => {
      const prevOpenAi = process.env['OPENAI_API_KEY'];
      process.env['OPENAI_API_KEY'] = 'env-openai-responses-key';

      try {
        const seenUrls: string[] = [];
        const seenHeaders: Record<string, string>[] = [];
        const seenBodies: Record<string, unknown>[] = [];

        const mockFetch: typeof fetch = vi.fn(async (url, init) => {
          seenUrls.push(String(url));
          seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
          seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return makeJsonResponse({
            id: 'resp_reg_1',
            status: 'completed',
            output: [
              { type: 'message', content: [{ type: 'output_text', text: 'From Responses' }] },
            ],
          });
        });

        registerAdkOpenAiResponsesModels({ fetch: mockFetch });

        const resolved = LLMRegistry.newLlm('openai-responses/gpt-4.1-mini');
        expect(resolved).toBeInstanceOf(AdkWireDriverLlm);

        const regResult = await collectResponses(
          resolved.generateContentAsync(createLlmRequest(), false),
        );
        expect(regResult[0]?.content?.parts).toEqual([{ text: 'From Responses' }]);
        expect(seenUrls[0]).toBe('https://api.openai.com/v1/responses');
        expect(seenHeaders[0]?.['Authorization']).toBe('Bearer env-openai-responses-key');
        expect(seenBodies[0]?.['model']).toBe('gpt-4.1-mini');

        const direct = createAdkOpenAiResponsesModel({
          model: 'gpt-4.1',
          fetch: mockFetch,
        });
        await collectResponses(direct.generateContentAsync(createLlmRequest(), false));
        expect(seenHeaders[1]?.['Authorization']).toBe('Bearer env-openai-responses-key');
      } finally {
        if (prevOpenAi === undefined) {
          delete process.env['OPENAI_API_KEY'];
        } else {
          process.env['OPENAI_API_KEY'] = prevOpenAi;
        }
      }
    });
  });

  describe('createAdkOllamaModel()', () => {
    it('defaults to http://localhost:11434/api/chat, streams NDJSON, and handles tool calls + usage', async () => {
      let capturedUrl = '';
      let capturedBody: Record<string, unknown> = {};

      const ndjsonChunks = [
        '{"message":{"role":"assistant","content":"Local "},"done":false}\n',
        '{"message":{"role":"assistant","content":"reply.","tool_calls":[{"function":{"name":"lookup","arguments":{"id":7}}}]},"done":true,"prompt_eval_count":11,"eval_count":6}\n',
      ];

      const model = createAdkOllamaModel({
        model: 'llama3.2',
        numCtx: 4096,
        fetch: vi.fn(async (input, init) => {
          capturedUrl = String(input);
          capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return makeStreamResponse(ndjsonChunks, 'application/x-ndjson');
        }),
      });

      const responses = await collectResponses(
        model.generateContentAsync(
          createLlmRequest({
            config: { temperature: 0.1, maxOutputTokens: 256 },
          }),
          true,
        ),
      );

      expect(capturedUrl).toBe('http://localhost:11434/api/chat');
      expect(capturedBody['model']).toBe('llama3.2');
      expect(capturedBody['options']).toEqual({
        num_ctx: 4096,
        temperature: 0.1,
        num_predict: 256,
      });

      expect(responses).toHaveLength(3);
      expect(responses[0]).toEqual({
        content: { role: 'model', parts: [{ text: 'Local ' }] },
        partial: true,
      });
      expect(responses[1]).toEqual({
        content: { role: 'model', parts: [{ text: 'reply.' }] },
        partial: true,
      });
      expect(responses[2]?.partial).toBe(false);
      expect(responses[2]?.turnComplete).toBe(true);
      expect(responses[2]?.content?.parts?.[0]).toEqual({ text: 'Local reply.' });
      expect(responses[2]?.content?.parts?.[1]?.functionCall?.name).toBe('lookup');
      expect(responses[2]?.content?.parts?.[1]?.functionCall?.args).toEqual({ id: 7 });
      expect(responses[2]?.content?.parts?.[1]?.functionCall?.id).toBe('ollama-call-1');
      expect(responses[2]?.usageMetadata).toEqual({
        promptTokenCount: 11,
        candidatesTokenCount: 6,
        totalTokenCount: 17,
      });
    });
  });

  describe('AbortSignal cancellation and error handling', () => {
    it('throws immediately when abortSignal is already aborted before fetch', async () => {
      const fetchSpy = vi.fn();
      const model = createAdkOllamaModel({ model: 'llama3.2', fetch: fetchSpy });
      const controller = new AbortController();
      controller.abort('client disconnected');

      await expect(
        collectResponses(model.generateContentAsync(createLlmRequest(), true, controller.signal)),
      ).rejects.toThrow('client disconnected');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('propagates abortSignal to fetch and rethrows AbortError on cancellation', async () => {
      const controller = new AbortController();
      let receivedSignal: AbortSignal | undefined;
      let markFetchStarted: (() => void) | undefined;
      const fetchStarted = new Promise<void>((resolve) => {
        markFetchStarted = resolve;
      });

      const model = createAdkOpenAiModel({
        model: 'gpt-4o',
        apiKey: 'sk-test',
        fetch: vi.fn((_url, init) => {
          receivedSignal = init?.signal ?? undefined;
          markFetchStarted?.();
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            });
          });
        }),
      });

      const pending = collectResponses(
        model.generateContentAsync(createLlmRequest(), true, controller.signal),
      );
      await fetchStarted;
      controller.abort();

      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(receivedSignal).toBe(controller.signal);
    });

    it('cancels active stream immediately when abortSignal fires mid-stream', async () => {
      const controller = new AbortController();
      const encoder = new TextEncoder();
      let streamCancelled = false;

      const stream = new ReadableStream<Uint8Array>({
        start(streamController) {
          streamController.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"First "}}]}\n\n'),
          );
        },
        cancel() {
          streamCancelled = true;
        },
      });

      const model = createAdkOpenAiModel({
        model: 'gpt-4o',
        apiKey: 'sk-test',
        fetch: vi.fn(async () => new Response(stream, { status: 200 })),
      });

      const gen = model.generateContentAsync(createLlmRequest(), true, controller.signal);
      const first = await gen.next();
      expect(first.value).toEqual({
        content: { role: 'model', parts: [{ text: 'First ' }] },
        partial: true,
      });

      controller.abort();
      await expect(gen.next()).rejects.toMatchObject({ name: 'AbortError' });
      expect(streamCancelled).toBe(true);
    });

    it('yields ADK errorCode and errorMessage on HTTP 4xx/5xx and network errors', async () => {
      const httpErrorModel = createAdkAnthropicModel({
        model: 'claude-sonnet-4-5',
        apiKey: 'bad-key',
        fetch: vi.fn(
          async () =>
            new Response('{"error":"invalid_api_key"}', {
              status: 401,
              statusText: 'Unauthorized',
            }),
        ),
      });

      const httpResponses = await collectResponses(
        httpErrorModel.generateContentAsync(createLlmRequest(), false),
      );
      expect(httpResponses).toHaveLength(1);
      expect(httpResponses[0]?.errorCode).toBe('401');
      expect(httpResponses[0]?.errorMessage).toContain('401');
      expect(httpResponses[0]?.errorMessage).toContain('invalid_api_key');

      const netErrorModel = createAdkOllamaModel({
        model: 'llama3.2',
        fetch: vi.fn(async () => {
          throw new Error('ECONNREFUSED 127.0.0.1:11434');
        }),
      });
      const netResponses = await collectResponses(
        netErrorModel.generateContentAsync(createLlmRequest(), false),
      );
      expect(netResponses).toHaveLength(1);
      expect(netResponses[0]?.errorCode).toBe('NETWORK_ERROR');
      expect(netResponses[0]?.errorMessage).toContain('ECONNREFUSED');
    });

    it('rejects connect() because HTTP wire drivers do not support bidirectional live mode', async () => {
      const model = createAdkOllamaModel({ model: 'llama3.2' });
      await expect(model.connect(createLlmRequest())).rejects.toThrow(
        /connect\(\) are not supported/,
      );
    });
  });

  describe('LLMRegistry registration helpers', () => {
    it('registers Anthropic, OpenAI, Ollama, and custom wire models and strips prefixes', async () => {
      const seenBodies: Record<string, unknown>[] = [];
      const recordingFetch = (reply: Record<string, unknown>): typeof fetch =>
        vi.fn(async (_url, init) => {
          seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return makeJsonResponse(reply);
        });

      registerAdkAnthropicModels({
        apiKey: 'sk-ant-reg',
        fetch: recordingFetch({
          content: [{ type: 'text', text: 'From Claude' }],
        }),
      });
      registerAdkOpenAiModels({
        apiKey: 'sk-openai-reg',
        fetch: recordingFetch({
          choices: [{ message: { role: 'assistant', content: 'From OpenAI' } }],
        }),
      });
      registerAdkOllamaModels({
        baseUrl: 'http://localhost:11434',
        fetch: recordingFetch({
          message: { role: 'assistant', content: 'From Ollama' },
          done: true,
        }),
      });

      const claude = LLMRegistry.newLlm('claude-sonnet-4-5');
      const openai = LLMRegistry.newLlm('openai/gpt-4o-mini');
      const ollama = LLMRegistry.newLlm('ollama/llama3.2');

      expect(claude).toBeInstanceOf(AdkWireDriverLlm);
      expect(openai).toBeInstanceOf(AdkWireDriverLlm);
      expect(ollama).toBeInstanceOf(AdkWireDriverLlm);

      const r1 = await collectResponses(claude.generateContentAsync(createLlmRequest(), false));
      const r2 = await collectResponses(openai.generateContentAsync(createLlmRequest(), false));
      const r3 = await collectResponses(ollama.generateContentAsync(createLlmRequest(), false));

      expect(r1[0]?.content?.parts).toEqual([{ text: 'From Claude' }]);
      expect(r2[0]?.content?.parts).toEqual([{ text: 'From OpenAI' }]);
      expect(r3[0]?.content?.parts).toEqual([{ text: 'From Ollama' }]);

      expect(seenBodies[0]?.['model']).toBe('claude-sonnet-4-5');
      expect(seenBodies[1]?.['model']).toBe('gpt-4o-mini');
      expect(seenBodies[2]?.['model']).toBe('llama3.2');
    });

    it('supports custom AiWireDriver via createAdkWireModel() and registerAdkWireModel()', async () => {
      const customDriver = defineAiProviderDriver<{
        readonly model: string;
        readonly fetch?: typeof fetch;
      }>({
        id: 'custom-wire',
        streamFormat: 'json',
        buildRequest: ({ config, messages }) => ({
          url: 'https://custom.example/v1/generate',
          method: 'POST',
          body: { model: config.model, prompt: messages[messages.length - 1]?.content ?? '' },
        }),
        parseFrame: (frame) => {
          if (typeof frame !== 'string' && typeof frame['output'] === 'string') {
            return { text: frame['output'] };
          }
          return null;
        },
      });

      const directModel = createAdkWireModel(customDriver, {
        model: 'my-custom-v1',
        fetch: vi.fn(async () => makeJsonResponse({ output: 'Direct custom reply' })),
      });
      const directRes = await collectResponses(
        directModel.generateContentAsync(createLlmRequest(), false),
      );
      expect(directRes[0]?.content?.parts).toEqual([{ text: 'Direct custom reply' }]);

      registerAdkWireModel({
        driver: customDriver,
        supportedModels: [/custom\/.+/],
        stripPrefix: 'custom/',
        config: {
          fetch: vi.fn(async () => makeJsonResponse({ output: 'Registered custom reply' })),
        },
      });

      const resolved = LLMRegistry.newLlm('custom/model-x');
      const regRes = await collectResponses(
        resolved.generateContentAsync(createLlmRequest(), false),
      );
      expect(regRes[0]?.content?.parts).toEqual([{ text: 'Registered custom reply' }]);
    });

    it('reads ANTHROPIC_API_KEY and OPENAI_API_KEY from process.env when apiKey is omitted', async () => {
      const prevAnthropic = process.env['ANTHROPIC_API_KEY'];
      const prevOpenAi = process.env['OPENAI_API_KEY'];
      process.env['ANTHROPIC_API_KEY'] = 'env-ant-key';
      process.env['OPENAI_API_KEY'] = 'env-openai-key';

      try {
        const seenHeaders: Record<string, string>[] = [];
        const fetchMock: typeof fetch = vi.fn(async (_url, init) => {
          seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
          return makeJsonResponse({
            content: [{ type: 'text', text: 'ok' }],
            choices: [{ message: { role: 'assistant', content: 'ok' } }],
          });
        });

        const ant = createAdkAnthropicModel({
          model: 'claude-sonnet-4-5',
          getAuthHeaders: async () => ({ 'x-dynamic': 'token' }),
          credentials: 'include',
          fetch: fetchMock,
        });
        await collectResponses(ant.generateContentAsync(createLlmRequest(), false));

        const oai = createAdkOpenAiModel({
          model: 'gpt-4o',
          fetch: fetchMock,
        });
        await collectResponses(oai.generateContentAsync(createLlmRequest(), false));

        expect(seenHeaders[0]?.['x-api-key']).toBe('env-ant-key');
        expect(seenHeaders[0]?.['x-dynamic']).toBe('token');
        expect(seenHeaders[1]?.['Authorization']).toBe('Bearer env-openai-key');
      } finally {
        if (prevAnthropic === undefined) {
          delete process.env['ANTHROPIC_API_KEY'];
        } else {
          process.env['ANTHROPIC_API_KEY'] = prevAnthropic;
        }
        if (prevOpenAi === undefined) {
          delete process.env['OPENAI_API_KEY'];
        } else {
          process.env['OPENAI_API_KEY'] = prevOpenAi;
        }
      }
    });

    it('handles stream errors, empty responses, unclosed Anthropic tool blocks, and responseSchema/parametersJsonSchema', async () => {
      // 1. Stream error -> STREAM_ERROR LlmResponse
      const failingStream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(new Error('socket reset'));
        },
      });
      const streamErrModel = createAdkOpenAiModel({
        model: 'gpt-4o',
        apiKey: 'sk-test',
        fetch: vi.fn(async () => new Response(failingStream, { status: 200 })),
      });
      const errRes = await collectResponses(
        streamErrModel.generateContentAsync(createLlmRequest(), true),
      );
      expect(errRes[0]?.errorCode).toBe('STREAM_ERROR');
      expect(errRes[0]?.errorMessage).toContain('socket reset');

      // 2. Empty response -> empty parts turnComplete
      const emptyModel = createAdkOpenAiModel({
        model: 'gpt-4o',
        apiKey: 'sk-test',
        fetch: vi.fn(async () => makeJsonResponse({ choices: [] })),
      });
      const emptyRes = await collectResponses(
        emptyModel.generateContentAsync(createLlmRequest(), false),
      );
      expect(emptyRes).toEqual([
        { content: { role: 'model', parts: [] }, partial: false, turnComplete: true },
      ]);

      // 3. Unclosed Anthropic streaming tool_use block + parametersJsonSchema + responseSchema
      let sentBody: Record<string, unknown> = {};
      const unclosedAnthropic = createAdkAnthropicModel({
        model: 'claude-sonnet-4-5',
        apiKey: 'sk-ant',
        fetch: vi.fn(async (_url, init) => {
          sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return makeStreamResponse([
            'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"","name":"ping","input":{}}}\n\n',
            'data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"ok\\":true}"}}\n\n',
          ]);
        }),
      });
      const unclosedRes = await collectResponses(
        unclosedAnthropic.generateContentAsync(
          createLlmRequest({
            config: {
              responseSchema: {
                type: 'OBJECT' as never,
                properties: { ok: { type: 'BOOLEAN' as never } },
              },
              tools: [
                {
                  functionDeclarations: [
                    {
                      name: 'ping',
                      description: 'Ping service',
                      parametersJsonSchema: {
                        type: 'object',
                        properties: { ok: { type: 'boolean' } },
                      },
                    },
                  ],
                },
              ],
            },
          }),
          true,
        ),
      );
      expect(sentBody['tools']).toEqual([
        {
          name: 'ping',
          description: 'Ping service',
          input_schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
        },
      ]);
      expect(unclosedRes[0]?.content?.parts?.[0]?.functionCall).toEqual({
        id: 'anthropic-call-1',
        name: 'ping',
        args: { ok: true },
      });
    });
  });

  describe('Integration with LlmAgent, InMemoryRunner, toAdkFunctionTool, and createAdkWebHandler', () => {
    it('executes a multi-turn tool call loop end-to-end through createAdkWebHandler (SSE)', async () => {
      let turn = 0;
      const recordedRequests: Record<string, unknown>[] = [];

      const mockFetch: typeof fetch = vi.fn(async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        recordedRequests.push(body);
        turn += 1;

        if (turn === 1) {
          return makeStreamResponse([
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_weather_1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":\\"Madrid\\"}"}}]}}]}\n\n',
            'data: {"choices":[],"usage":{"prompt_tokens":20,"completion_tokens":10,"total_tokens":30}}\n\n',
            'data: [DONE]\n\n',
          ]);
        }

        return makeStreamResponse([
          'data: {"choices":[{"delta":{"content":"Madrid is "}}]}\n\n',
          'data: {"choices":[{"delta":{"content":"22°C and sunny."}}]}\n\n',
          'data: {"choices":[],"usage":{"prompt_tokens":35,"completion_tokens":9,"total_tokens":44}}\n\n',
          'data: [DONE]\n\n',
        ]);
      });

      const weatherTool = toAdkFunctionTool(
        defineAiTool({
          name: 'get_weather',
          description: 'Returns the current weather for a city',
          inputSchema: {
            type: 'object',
            properties: { city: { type: 'string' } },
            required: ['city'],
          } as const,
          execute: ({ city }) => ({ city, tempC: 22, condition: 'sunny' }),
        }),
      );

      const agent = new LlmAgent({
        name: 'weather_agent',
        model: createAdkOpenAiModel({
          model: 'gpt-4o-mini',
          apiKey: 'sk-test',
          fetch: mockFetch,
        }),
        instruction: 'Use get_weather to answer weather questions.',
        tools: [weatherTool],
      });

      const runner = new InMemoryRunner({
        appName: 'multi-model-test',
        agent,
      });

      const handler = createAdkWebHandler({
        runner,
        resolveUserId: () => 'user-1',
        maxLlmCalls: 5,
      });

      const response = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [{ role: 'user', content: 'What is the weather in Madrid?' }],
            stream: true,
            stateless: true,
          }),
        }),
      );

      expect(response.status).toBe(200);
      const rawSse = await response.text();
      expect(rawSse).toContain('"toolCalls"');
      expect(rawSse).toContain('"get_weather"');
      expect(rawSse).toContain('"toolResult"');
      expect(rawSse).toContain('"Madrid is "');
      expect(rawSse).toContain('"22°C and sunny."');
      expect(rawSse).toContain('data: [DONE]');

      // Verify the second LLM turn received the tool result in OpenAI wire format
      expect(recordedRequests).toHaveLength(2);
      const secondTurnMessages = recordedRequests[1]?.['messages'] as Array<
        Record<string, unknown>
      >;
      const toolMsg = secondTurnMessages.find((m) => m['role'] === 'tool');
      expect(toolMsg?.['tool_call_id']).toBe('call_weather_1');
      expect(String(toolMsg?.['content'])).toContain('"tempC":22');
    });

    it('resolves a registered Ollama model string in LlmAgent via LLMRegistry', async () => {
      registerAdkOllamaModels({
        fetch: vi.fn(async () =>
          makeJsonResponse({
            message: { role: 'assistant', content: 'Hello from local Ollama agent!' },
            done: true,
            prompt_eval_count: 14,
            eval_count: 7,
          }),
        ),
      });

      const runner = new InMemoryRunner({
        appName: 'ollama-registry-test',
        agent: new LlmAgent({
          name: 'local_agent',
          model: 'ollama/llama3.2',
          instruction: 'Be brief.',
        }),
      });

      const handler = createAdkWebHandler({
        runner,
        resolveUserId: () => 'local-user',
      });

      const response = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [{ role: 'user', content: 'Hi' }],
            stream: false,
            stateless: true,
          }),
        }),
      );

      expect(response.status).toBe(200);
      const json = (await response.json()) as { text: string; usage?: Record<string, number> };
      expect(json.text).toBe('Hello from local Ollama agent!');
      expect(json.usage).toEqual({
        inputTokens: 14,
        outputTokens: 7,
        contextUsage: 21,
      });
    });

    it('translates chunk.reasoning into ADK thought parts and chunk.citations into groundingMetadata end-to-end', async () => {
      const reasoningAndCitationDriver = defineAiProviderDriver({
        id: 'reasoning-citations-test',
        streamFormat: 'sse',
        buildRequest(ctx) {
          return {
            url: ctx.config.baseUrl ?? 'https://example.test/v1/chat',
            method: 'POST',
            body: { stream: ctx.stream },
          };
        },
        parseFrame(frame) {
          if (typeof frame !== 'object' || frame === null || Array.isArray(frame)) {
            return null;
          }
          const rec = frame as Record<string, unknown>;
          return {
            ...(typeof rec['reasoning'] === 'string' ? { reasoning: rec['reasoning'] } : {}),
            ...(typeof rec['text'] === 'string' ? { text: rec['text'] } : {}),
            ...(Array.isArray(rec['citations'])
              ? {
                  citations: rec['citations'] as Array<{
                    title?: string;
                    url?: string;
                    snippet?: string;
                    startIndex?: number;
                    endIndex?: number;
                  }>,
                }
              : {}),
          };
        },
      });

      const sseFrames = [
        'data: {"reasoning":"Checking sources... "}\n\n',
        'data: {"reasoning":"Verified."}\n\n',
        'data: {"text":"Angular 22 supports signals.","citations":[{"url":"https://angular.dev/guide/signals","title":"Angular Signals","snippet":"Angular 22 supports signals.","startIndex":0,"endIndex":28},{"url":"https://angular.dev/guide/signals","title":"Angular Signals","snippet":"Angular 22 supports signals.","startIndex":0,"endIndex":28}]}\n\n',
        'data: [DONE]\n\n',
      ];

      const model = createAdkWireModel(reasoningAndCitationDriver, {
        model: 'custom/reasoner',
        fetch: vi.fn(async () => makeStreamResponse(sseFrames)),
      });

      // Direct LlmResponse verification
      const llmResponses = await collectResponses(
        model.generateContentAsync(createLlmRequest(), true),
      );
      expect(llmResponses).toHaveLength(4);
      expect(llmResponses[0]).toEqual({
        content: { role: 'model', parts: [{ text: 'Checking sources... ', thought: true }] },
        partial: true,
      });
      expect(llmResponses[1]).toEqual({
        content: { role: 'model', parts: [{ text: 'Verified.', thought: true }] },
        partial: true,
      });
      expect(llmResponses[2]).toEqual({
        content: { role: 'model', parts: [{ text: 'Angular 22 supports signals.' }] },
        partial: true,
      });
      expect(llmResponses[3]).toEqual({
        content: {
          role: 'model',
          parts: [
            { text: 'Checking sources... Verified.', thought: true },
            { text: 'Angular 22 supports signals.' },
          ],
        },
        partial: false,
        turnComplete: true,
        groundingMetadata: {
          groundingChunks: [
            {
              web: {
                uri: 'https://angular.dev/guide/signals',
                title: 'Angular Signals',
              },
            },
          ],
          groundingSupports: [
            {
              segment: {
                startIndex: 0,
                endIndex: 28,
                text: 'Angular 22 supports signals.',
              },
              groundingChunkIndices: [0],
            },
          ],
        },
      });

      // End-to-end through LlmAgent -> InMemoryRunner -> createAdkWebHandler (streaming SSE)
      const runner = new InMemoryRunner({
        appName: 'wire-reasoning-citations-test',
        agent: new LlmAgent({
          name: 'grounded_agent',
          model,
          instruction: 'Cite sources.',
        }),
      });

      const handler = createAdkWebHandler({
        runner,
        includeThoughts: true,
      });

      const sseRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [{ role: 'user', content: 'Tell me about signals.' }],
            stream: true,
            stateless: true,
          }),
        }),
      );

      expect(sseRes.status).toBe(200);
      const rawSse = await sseRes.text();
      const parsedFrames = rawSse
        .split('\n\n')
        .map((block) => block.trim())
        .filter((block) => block.startsWith('data:') && block !== 'data: [DONE]')
        .map((block) => JSON.parse(block.slice(5).trim()) as Record<string, unknown>);

      // Thoughts must appear once per delta and NOT be duplicated on the final turn event
      expect(parsedFrames.filter((f) => 'thought' in f)).toEqual([
        { thought: 'Checking sources... ' },
        { thought: 'Verified.' },
      ]);
      expect(parsedFrames.filter((f) => 'text' in f)).toEqual([
        { text: 'Angular 22 supports signals.' },
      ]);
      expect(parsedFrames.filter((f) => 'citations' in f)).toEqual([
        {
          citations: [
            {
              id: 'grounding-0',
              title: 'Angular Signals',
              url: 'https://angular.dev/guide/signals',
              snippet: 'Angular 22 supports signals.',
              startIndex: 0,
              endIndex: 28,
              metadata: { source: 'web', chunkIndex: 0 },
            },
          ],
        },
      ]);
    });
  });
});
