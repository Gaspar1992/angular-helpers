import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import { AiProviderStreamError, azureOpenAiWireDriver, createAzureOpenAiProvider } from '../index';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  pngBase64,
  pngBytes,
} from '../providers.test-utils';

describe('azureOpenAiWireDriver', () => {
  it('builds deployment URLs with api-version, sends api-key header, and parses SSE streaming + usage + structured output', async () => {
    let seenUrl = '';
    let seenHeaders: Record<string, string> = {};
    let seenBody: Record<string, unknown> = {};

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      seenHeaders = (init?.headers ?? {}) as Record<string, string>;
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'data: {"choices":[{"delta":{"content":"{\\"status\\":"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"\\"ok\\"}"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":20,"completion_tokens":10,"total_tokens":30}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createAzureOpenAiProvider({
      endpoint: 'https://contoso-ai.openai.azure.com/',
      deployment: 'gpt-4o-prod',
      apiVersion: '2024-10-21',
      apiKey: 'az-secret-key',
      contextWindow: 128000,
      fetch: mockFetch as typeof fetch,
    });

    expect(provider.id).toBe('azure-openai');
    expect(provider.model).toBe('gpt-4o-prod');

    const session = await provider.createSession({ systemPrompt: 'Return JSON.' });
    const snapshots: Array<{ status?: string }> = [];
    for await (const snap of session.promptStructuredStreaming!<{ status: string }>('Health?', {
      type: 'object',
      properties: { status: { type: 'string' } },
      required: ['status'],
    })) {
      snapshots.push(snap);
    }

    expect(seenUrl).toBe(
      'https://contoso-ai.openai.azure.com/openai/deployments/gpt-4o-prod/chat/completions?api-version=2024-10-21',
    );
    expect(seenHeaders['api-key']).toBe('az-secret-key');
    expect(seenHeaders['Authorization']).toBeUndefined();
    expect(seenBody['response_format']).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'response',
        schema: {
          type: 'object',
          properties: { status: { type: 'string' } },
          required: ['status'],
        },
      },
    });
    expect(snapshots[snapshots.length - 1]).toEqual({ status: 'ok' });
    expect(session.inputTokens).toBe(20);
    expect(session.outputTokens).toBe(10);
    expect(session.contextUsage).toBe(30);
    expect(session.contextWindow).toBe(128000);
    expect(session.finishReason).toBe('stop');
  });

  it('supports Entra ID bearer auth via getAuthHeaders without api-key and defaults api-version', async () => {
    let seenUrl = '';
    let seenHeaders: Record<string, string> = {};

    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      seenHeaders = (init?.headers ?? {}) as Record<string, string>;
      return makeJsonResponse({
        choices: [{ message: { content: 'Hello from Entra ID' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 5, completion_tokens: 4, total_tokens: 9 },
      });
    });

    const provider = createAzureOpenAiProvider({
      baseUrl: 'https://contoso-ai.openai.azure.com',
      deployment: 'gpt-4o-mini',
      getAuthHeaders: async () => ({ Authorization: 'Bearer entra-token' }),
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    const reply = await session.prompt('Hi');

    expect(reply).toBe('Hello from Entra ID');
    expect(seenUrl).toBe(
      'https://contoso-ai.openai.azure.com/openai/deployments/gpt-4o-mini/chat/completions?api-version=2024-10-21',
    );
    expect(seenHeaders['Authorization']).toBe('Bearer entra-token');
    expect(seenHeaders['api-key']).toBeUndefined();
  });

  it('runs multi-step native tool calls through injectAiAgent', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let turn = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      turn += 1;
      if (turn === 1) {
        return makeStreamResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_az_1","type":"function","function":{"name":"get_weather","arguments":"{\\"city\\":\\"Sev"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ille\\"}"}}]}}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }
      return makeStreamResponse([
        'data: {"choices":[{"delta":{"content":"Seville is 25C."}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"total_tokens":50}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createAzureOpenAiProvider({
      endpoint: 'https://contoso-ai.openai.azure.com',
      deployment: 'gpt-4o',
      apiKey: 'az-key',
      fetch: mockFetch as typeof fetch,
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        systemPrompt: 'Use tools.',
        tools: [createWeatherTool()],
      }),
    );

    const finalMsg = await agent.run('Weather in Seville?');
    expect(finalMsg?.content).toBe('Seville is 25C.');
    expect(seenBodies).toHaveLength(2);
    expect(seenBodies[0]['tools']).toBeDefined();
  });

  it('validates missing endpoint/baseUrl or deployment and handles mid-stream error frames', async () => {
    expect(() =>
      azureOpenAiWireDriver.buildRequest({
        config: { deployment: 'gpt-4o' },
        messages: [{ role: 'user', content: 'Hi' }],
        options: {},
        stream: false,
      }),
    ).toThrow(/endpoint.*baseUrl/i);

    expect(() =>
      azureOpenAiWireDriver.buildRequest({
        config: { endpoint: 'https://contoso.openai.azure.com', deployment: '   ' },
        messages: [{ role: 'user', content: 'Hi' }],
        options: {},
        stream: false,
      }),
    ).toThrow(/deployment/i);

    const mockFetch = vi.fn(async () =>
      makeStreamResponse([
        'data: {"error":{"message":"Content filtered","code":"content_filter","type":"invalid_request_error"}}\n\n',
      ]),
    );

    const provider = createAzureOpenAiProvider({
      endpoint: 'https://contoso.openai.azure.com',
      deployment: 'gpt-4o',
      apiKey: 'az-key',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({});
    await expect(async () => {
      for await (const _chunk of session.promptStreaming('test')) {
        // consume
      }
    }).rejects.toThrow(AiProviderStreamError);
  });

  it('serializes multimodal image inputs and preserves existing query parameters', async () => {
    const req = await azureOpenAiWireDriver.buildRequest({
      config: {
        endpoint: 'https://contoso.openai.azure.com?foo=bar',
        deployment: 'gpt-4o',
        apiVersion: '2025-01-01-preview',
        apiKey: 'az-key',
      },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Describe this' },
            { type: 'image', value: pngBytes },
          ],
        },
      ],
      options: {},
      stream: false,
    });

    expect(req.url).toBe(
      'https://contoso.openai.azure.com/openai/deployments/gpt-4o/chat/completions?foo=bar&api-version=2025-01-01-preview',
    );
    const messages = (req.body as Record<string, unknown>)['messages'] as Array<
      Record<string, unknown>
    >;
    const content = messages[0]['content'] as Array<Record<string, unknown>>;
    expect(content[1]).toEqual({
      type: 'image_url',
      image_url: { url: `data:image/png;base64,${pngBase64}` },
    });
  });
});
