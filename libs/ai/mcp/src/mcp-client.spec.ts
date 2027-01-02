import { ReadableStream } from 'node:stream/web';
import {
  Component,
  PLATFORM_ID,
  createEnvironmentInjector,
  EnvironmentInjector,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  AiToolRegistry,
  injectAiAgent,
  provideAi,
  withFallbackProvider,
  withToolRegistry,
  type AiProvider,
  type AiSession,
} from '@angular-helpers/ai';
import { McpRpcError, McpTransportError, injectMcpClient, type McpClientHandle } from './index';
import { parseMcpSseStream } from './mcp-sse';
import { McpHttpTransport } from './mcp-transport';

const encoder = new TextEncoder();

function createJsonResponse(
  body: unknown,
  init: { status?: number; statusText?: string; headers?: Record<string, string> } = {},
): Response {
  const headers = new Headers({
    'content-type': 'application/json',
    ...init.headers,
  });
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    headers,
  });
}

function createSseStreamResponse(
  chunks: readonly string[],
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream as unknown as BodyInit, {
    status: init.status ?? 200,
    headers: new Headers({
      'content-type': 'text/event-stream; charset=utf-8',
      ...init.headers,
    }),
  });
}

function createControlledSseStream(init: { headers?: Record<string, string> } = {}): {
  readonly response: Response;
  push: (chunk: string) => void;
  close: () => void;
  error: (err: unknown) => void;
} {
  let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
    },
  });
  const response = new Response(stream as unknown as BodyInit, {
    status: 200,
    headers: new Headers({
      'content-type': 'text/event-stream',
      ...init.headers,
    }),
  });
  return {
    response,
    push: (chunk: string) => streamController?.enqueue(encoder.encode(chunk)),
    close: () => streamController?.close(),
    error: (err: unknown) => streamController?.error(err),
  };
}

function parseRequestBody(init?: RequestInit): {
  id?: number;
  method: string;
  params?: Record<string, unknown>;
} {
  return JSON.parse(String(init?.body ?? '{}')) as {
    id?: number;
    method: string;
    params?: Record<string, unknown>;
  };
}

function createMockAgentProvider(session: AiSession): AiProvider {
  return {
    kind: 'fallback',
    availability: vi.fn().mockResolvedValue('available'),
    createSession: vi.fn().mockResolvedValue(session),
  };
}

describe('@angular-helpers/ai/mcp', () => {
  it('throws when called outside an Angular injection context', () => {
    expect(() => injectMcpClient({ url: 'https://mcp.example.com' })).toThrow();
  });

  it('does not auto-connect on creation and remains disconnected until connect() is called', () => {
    const fetchMock = vi.fn<typeof fetch>();
    TestBed.configureTestingModule({});

    const client = TestBed.runInInjectionContext(() =>
      injectMcpClient({ url: 'https://mcp.example.com', fetch: fetchMock }),
    );

    expect(client.status()).toBe('disconnected');
    expect(client.tools()).toEqual([]);
    expect(client.resources()).toEqual([]);
    expect(client.prompts()).toEqual([]);
    expect(client.error()).toBeNull();
    expect(client.sessionId()).toBeNull();
    expect(client.serverInfo()).toBeNull();
    expect(client.serverCapabilities()).toBeNull();
    expect(client.registeredToolNames()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('completes Streamable HTTP handshake, propagates Mcp-Session-Id, supports pagination, and terminates session on disconnect', async () => {
    const recordedRequests: Array<{
      method: string;
      headers: Record<string, string>;
      rpcMethod?: string;
    }> = [];

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const httpMethod = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;

      if (httpMethod === 'DELETE') {
        recordedRequests.push({ method: 'DELETE', headers });
        return new Response(null, { status: 204 });
      }

      const rpc = parseRequestBody(init);
      recordedRequests.push({ method: httpMethod, headers, rpcMethod: rpc.method });

      switch (rpc.method) {
        case 'initialize':
          return createJsonResponse(
            {
              jsonrpc: '2.0',
              id: rpc.id,
              result: {
                protocolVersion: '2025-03-26',
                serverInfo: { name: 'demo-mcp', version: '2.1.0' },
                capabilities: {
                  tools: { listChanged: true },
                  resources: { listChanged: true },
                  prompts: { listChanged: true },
                },
              },
            },
            { headers: { 'Mcp-Session-Id': 'sess-abc-123' } },
          );
        case 'notifications/initialized':
          return new Response(null, { status: 202 });
        case 'tools/list':
          if (rpc.params?.['cursor'] === 'page-2') {
            return createJsonResponse({
              jsonrpc: '2.0',
              id: rpc.id,
              result: {
                tools: [
                  {
                    name: 'get_forecast',
                    description: 'Get 5-day weather forecast',
                    inputSchema: {
                      type: 'object',
                      properties: { city: { type: 'string' } },
                      required: ['city'],
                    },
                  },
                ],
              },
            });
          }
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              tools: [
                {
                  name: 'get_weather',
                  description: 'Get current weather',
                  inputSchema: {
                    type: 'object',
                    properties: { city: { type: 'string' } },
                    required: ['city'],
                  },
                },
              ],
              nextCursor: 'page-2',
            },
          });
        case 'resources/list':
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              resources: [
                {
                  uri: 'file:///docs/guide.md',
                  name: 'guide.md',
                  mimeType: 'text/markdown',
                },
              ],
            },
          });
        case 'prompts/list':
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              prompts: [
                {
                  name: 'summarize_issue',
                  description: 'Summarize a GitHub issue',
                  arguments: [{ name: 'issueId', required: true }],
                },
              ],
            },
          });
        case 'tools/call':
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              content: [
                {
                  type: 'text',
                  text: `Sunny in ${String(rpc.params?.['arguments'] && (rpc.params['arguments'] as Record<string, unknown>)['city'])}`,
                },
              ],
              structuredContent: { tempC: 24 },
            },
          });
        case 'resources/read':
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              contents: [
                {
                  uri: String(rpc.params?.['uri']),
                  mimeType: 'text/markdown',
                  text: '# MCP Guide',
                },
              ],
            },
          });
        case 'prompts/get':
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              description: 'Issue summary prompt',
              messages: [
                {
                  role: 'user',
                  content: { type: 'text', text: 'Summarize issue #42' },
                },
              ],
            },
          });
        default:
          return createJsonResponse(
            { jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'Method not found' } },
            { status: 200 },
          );
      }
    });

    TestBed.configureTestingModule({});
    const client = TestBed.runInInjectionContext(() =>
      injectMcpClient({
        url: 'https://mcp.example.com/rpc',
        headers: { 'X-Custom': 'angular-helpers' },
        getAccessToken: async () => 'tok-secret',
        getAuthHeaders: async () => ({ 'X-Dynamic': 'dyn-1' }),
        fetch: fetchMock,
      }),
    );

    await client.connect();

    expect(client.status()).toBe('connected');
    expect(client.sessionId()).toBe('sess-abc-123');
    expect(client.serverInfo()).toEqual({ name: 'demo-mcp', version: '2.1.0' });
    expect(client.tools().map((t) => t.name)).toEqual(['get_weather', 'get_forecast']);
    expect(client.resources().map((r) => r.uri)).toEqual(['file:///docs/guide.md']);
    expect(client.prompts().map((p) => p.name)).toEqual(['summarize_issue']);

    // Verify headers & Mcp-Session-Id propagation after initialize
    const initReq = recordedRequests[0];
    expect(initReq?.headers['Authorization']).toBe('Bearer tok-secret');
    expect(initReq?.headers['X-Custom']).toBe('angular-helpers');
    expect(initReq?.headers['X-Dynamic']).toBe('dyn-1');
    expect(initReq?.headers['MCP-Protocol-Version']).toBe('2025-03-26');
    expect(initReq?.headers['Mcp-Session-Id']).toBeUndefined();

    const afterInit = recordedRequests.slice(1);
    expect(afterInit.length).toBeGreaterThan(0);
    for (const req of afterInit) {
      expect(req.headers['Mcp-Session-Id']).toBe('sess-abc-123');
    }

    const toolRes = await client.callTool('get_weather', { city: 'Madrid' });
    expect(toolRes.content).toEqual([{ type: 'text', text: 'Sunny in Madrid' }]);
    expect(toolRes.structuredContent).toEqual({ tempC: 24 });

    const resourceRes = await client.readResource('file:///docs/guide.md');
    expect(resourceRes.contents[0]?.text).toBe('# MCP Guide');

    const promptRes = await client.getPrompt('summarize_issue', { issueId: '42' });
    expect(promptRes.messages[0]?.content).toEqual({
      type: 'text',
      text: 'Summarize issue #42',
    });

    await client.disconnect();
    expect(client.status()).toBe('disconnected');
    expect(client.sessionId()).toBeNull();
    expect(client.tools()).toEqual([]);

    const deleteReq = recordedRequests.find((r) => r.method === 'DELETE');
    expect(deleteReq).toBeDefined();
    expect(deleteReq?.headers['Mcp-Session-Id']).toBe('sess-abc-123');
  });

  it('parses Streamable HTTP text/event-stream responses across chunk boundaries', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        return createSseStreamResponse([
          ': keep-alive comment\r\n\r\n',
          'event: message\r\n',
          'id: evt-1\r\n',
          'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":50}}\r\n\r\n',
          `data: {"jsonrpc":"2.0","id":${rpc.id},"result":{"serverInfo":{"name":"sse-http","version":"1.0"},`,
          `"capabilities":{"tools":{}}}}\r\n\r\n`,
        ]);
      }
      if (rpc.method === 'notifications/initialized') {
        return new Response(null, { status: 204 });
      }
      if (rpc.method === 'tools/list') {
        return createSseStreamResponse([
          `data: {"jsonrpc":"2.0","id":${rpc.id},"result":{"tools":[{"name":"ping","description":"Ping server"}]}}\n\n`,
        ]);
      }
      if (rpc.method === 'tools/call') {
        return createSseStreamResponse([
          `data: {"jsonrpc":"2.0","id":${rpc.id},"result":{"content":[{"type":"text","text":"pong"}]}}\n\n`,
        ]);
      }
      return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: {} });
    });

    TestBed.configureTestingModule({});
    const client = TestBed.runInInjectionContext(() =>
      injectMcpClient({ url: 'https://mcp.example.com/stream', fetch: fetchMock }),
    );

    await client.connect();
    expect(client.status()).toBe('connected');
    expect(client.tools().map((t) => t.name)).toEqual(['ping']);

    const result = await client.callTool('ping');
    expect(result.content).toEqual([{ type: 'text', text: 'pong' }]);
  });

  it('falls back to legacy HTTP+SSE transport when Streamable HTTP returns 405 and handles stream drop', async () => {
    const sseChannel = createControlledSseStream();
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';

      // Initial Streamable HTTP POST fails with 405 Method Not Allowed
      if (method === 'POST' && url === 'https://legacy.example.com/sse') {
        return new Response('Method Not Allowed', {
          status: 405,
          statusText: 'Method Not Allowed',
        });
      }

      // Legacy SSE GET channel
      if (method === 'GET' && url === 'https://legacy.example.com/sse') {
        queueMicrotask(() => {
          sseChannel.push('event: endpoint\ndata: /messages?session=legacy-1\n\n');
        });
        return sseChannel.response;
      }

      // Legacy message POST endpoint
      if (method === 'POST' && url === 'https://legacy.example.com/messages?session=legacy-1') {
        const rpc = parseRequestBody(init);
        if (rpc.method === 'notifications/initialized') {
          return new Response(null, { status: 202 });
        }
        queueMicrotask(() => {
          if (rpc.method === 'initialize') {
            sseChannel.push(
              `event: message\ndata: ${JSON.stringify({
                jsonrpc: '2.0',
                id: rpc.id,
                result: {
                  serverInfo: { name: 'legacy-sse', version: '0.9' },
                  capabilities: { tools: {} },
                },
              })}\n\n`,
            );
          } else if (rpc.method === 'tools/list') {
            sseChannel.push(
              `data: ${JSON.stringify({
                jsonrpc: '2.0',
                id: rpc.id,
                result: {
                  tools: [{ name: 'legacy_tool', description: 'Runs over SSE' }],
                },
              })}\n\n`,
            );
          } else if (rpc.method === 'tools/call') {
            sseChannel.push(
              `data: ${JSON.stringify({
                jsonrpc: '2.0',
                id: rpc.id,
                result: { content: [{ type: 'text', text: 'legacy-ok' }] },
              })}\n\n`,
            );
          }
        });
        return new Response(null, { status: 202 });
      }

      return new Response('Not Found', { status: 404 });
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withToolRegistry())],
    });
    const registry = TestBed.inject(AiToolRegistry);
    const client = TestBed.runInInjectionContext(() =>
      injectMcpClient({
        url: 'https://legacy.example.com/sse',
        registerTools: true,
        fetch: fetchMock,
      }),
    );

    await client.connect();
    expect(client.status()).toBe('connected');
    expect(client.serverInfo()?.name).toBe('legacy-sse');
    expect(registry.has('legacy_tool')).toBe(true);

    const res = await client.callTool('legacy_tool');
    expect(res.content).toEqual([{ type: 'text', text: 'legacy-ok' }]);

    // Simulate unexpected server disconnect on SSE stream
    sseChannel.close();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(client.status()).toBe('error');
    expect(client.error()).toBeInstanceOf(McpTransportError);
    expect(registry.has('legacy_tool')).toBe(false);
  });

  it('registers remote tools into AiToolRegistry with prefixing and executes them via injectAiAgent with needsApproval', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            serverInfo: { name: 'ops-mcp', version: '1.0.0' },
            capabilities: { tools: {} },
          },
        });
      }
      if (rpc.method === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      if (rpc.method === 'tools/list') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            tools: [
              {
                name: 'lookup_order',
                description: 'Look up an order by ID',
                inputSchema: {
                  type: 'object',
                  properties: { orderId: { type: 'string' } },
                  required: ['orderId'],
                },
                annotations: { readOnlyHint: true },
              },
              {
                name: 'delete_order',
                description: 'Permanently delete an order',
                inputSchema: {
                  type: 'object',
                  properties: { orderId: { type: 'string' } },
                  required: ['orderId'],
                },
                annotations: { destructiveHint: true },
              },
            ],
          },
        });
      }
      if (rpc.method === 'tools/call') {
        const name = String(rpc.params?.['name']);
        const args = (rpc.params?.['arguments'] ?? {}) as Record<string, unknown>;
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            content: [{ type: 'text', text: `${name}:${String(args['orderId'])}` }],
          },
        });
      }
      return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: {} });
    });

    let turn = 0;
    const mockSession: AiSession = {
      prompt: vi.fn().mockResolvedValue(''),
      promptStreaming: vi.fn().mockImplementation(async function* () {
        yield '';
      }),
      promptStructured: vi.fn().mockImplementation(async () => {
        turn++;
        if (turn === 1) {
          return {
            type: 'tool_calls',
            toolCalls: [
              { id: 'tc-1', name: 'ops__lookup_order', args: { orderId: 'ORD-1' } },
              { id: 'tc-2', name: 'ops__delete_order', args: { orderId: 'ORD-1' } },
            ],
          };
        }
        return { type: 'final', text: 'Order looked up and deleted.' };
      }),
      destroy: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withFallbackProvider(() => createMockAgentProvider(mockSession)),
          withToolRegistry(),
        ),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);

    let client!: McpClientHandle;
    childInjector.runInContext(() => {
      client = injectMcpClient({
        url: 'https://ops.example.com/mcp',
        registerTools: { prefix: 'ops' },
        fetch: fetchMock,
      });
    });

    const agent = TestBed.runInInjectionContext(() => injectAiAgent({ tools: 'registered' }));

    await client.connect();
    expect(client.registeredToolNames()).toEqual(['ops__lookup_order', 'ops__delete_order']);
    expect(registry.has('ops__lookup_order')).toBe(true);
    expect(registry.has('ops__delete_order')).toBe(true);

    // JSON Schema passthrough validation rejects invalid args
    await expect(registry.execute('ops__lookup_order', { orderId: 123 })).rejects.toThrow();

    // Start agent run: destructive tool should pause for approval
    const runPromise = agent.run('Inspect and delete ORD-1');
    await vi.waitFor(() => {
      expect(agent.pendingApprovals().length).toBe(1);
    });
    expect(agent.pendingApprovals()[0]?.toolCall.name).toBe('ops__delete_order');

    const pendingApproval = agent.pendingApprovals()[0]!;
    agent.respondToToolApproval({ toolCallId: pendingApproval.toolCall.id, approved: true });
    const finalMessage = await runPromise;
    expect(finalMessage.content).toBe('Order looked up and deleted.');

    // DestroyRef cleanup unregisters all remote tools from AiToolRegistry
    childInjector.destroy();
    expect(registry.has('ops__lookup_order')).toBe(false);
    expect(registry.has('ops__delete_order')).toBe(false);
  });

  it('updates error and status signals on HTTP auth failure and JSON-RPC error, and unregisters stale tools on 401', async () => {
    let callCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { serverInfo: { name: 'auth-mcp', version: '1.0' }, capabilities: { tools: {} } },
        });
      }
      if (rpc.method === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      if (rpc.method === 'tools/list') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { tools: [{ name: 'secure_op', description: 'Secured operation' }] },
        });
      }
      if (rpc.method === 'tools/call') {
        callCount++;
        if (callCount === 1) {
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            error: { code: -32602, message: 'Invalid params', data: { field: 'id' } },
          });
        }
        return new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' });
      }
      return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: {} });
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withToolRegistry())],
    });
    const registry = TestBed.inject(AiToolRegistry);
    const client = TestBed.runInInjectionContext(() =>
      injectMcpClient({
        url: 'https://auth.example.com/mcp',
        registerTools: true,
        fetch: fetchMock,
      }),
    );

    await client.connect();
    expect(registry.has('secure_op')).toBe(true);

    // JSON-RPC error updates error() signal but keeps healthy session connected
    await expect(client.callTool('secure_op', {})).rejects.toBeInstanceOf(McpRpcError);
    expect(client.error()).toBeInstanceOf(McpRpcError);
    expect((client.error() as McpRpcError).code).toBe(-32602);
    expect(client.status()).toBe('connected');

    // HTTP 401 auth failure sets status to error and unregisters stale tools
    await expect(client.callTool('secure_op', {})).rejects.toBeInstanceOf(McpTransportError);
    expect(client.status()).toBe('error');
    expect((client.error() as McpTransportError).code).toBe('AUTH_ERROR');
    expect((client.error() as McpTransportError).status).toBe(401);
    expect(registry.has('secure_op')).toBe(false);
  });

  it('supports AbortSignal cancellation and request timeouts', async () => {
    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    TestBed.configureTestingModule({});
    const client = TestBed.runInInjectionContext(() =>
      injectMcpClient({
        url: 'https://slow.example.com/mcp',
        timeoutMs: 25,
        fetch: fetchMock,
      }),
    );

    // Timeout triggers McpTransportError(TIMEOUT)
    await expect(client.connect()).rejects.toMatchObject({
      name: 'McpTransportError',
      code: 'TIMEOUT',
    });
    expect(client.status()).toBe('error');

    // Explicit AbortSignal triggers McpTransportError(ABORTED)
    const abortController = new AbortController();
    const pending = client.connect({ signal: abortController.signal, timeoutMs: 5000 });
    abortController.abort();
    await expect(pending).rejects.toMatchObject({
      name: 'McpTransportError',
      code: 'ABORTED',
    });
  });

  it('is an SSR-safe no-op by default and supports opt-in allowSsr', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { serverInfo: { name: 'ssr-mcp', version: '1.0' }, capabilities: {} },
        });
      }
      return new Response(null, { status: 202 });
    });

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const noopClient = TestBed.runInInjectionContext(() =>
      injectMcpClient({ url: 'https://ssr.example.com/mcp', fetch: fetchMock }),
    );
    await noopClient.connect();
    await noopClient.refresh();
    expect(noopClient.status()).toBe('disconnected');
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(noopClient.callTool('any')).rejects.toMatchObject({
      code: 'UNSUPPORTED_ENVIRONMENT',
    });
    await noopClient.disconnect();

    const ssrOptInClient = TestBed.runInInjectionContext(() =>
      injectMcpClient({ url: 'https://ssr.example.com/mcp', allowSsr: true, fetch: fetchMock }),
    );
    await ssrOptInClient.connect();
    expect(ssrOptInClient.status()).toBe('connected');
    expect(fetchMock).toHaveBeenCalled();
  });

  it('refreshes tools and updates AiToolRegistry, and cleans up on component destroy', async () => {
    let toolVersion = 1;
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            serverInfo: { name: 'refresh-mcp', version: '1.0' },
            capabilities: { tools: {} },
          },
        });
      }
      if (rpc.method === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      if (rpc.method === 'tools/list') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            tools:
              toolVersion === 1
                ? [{ name: 'tool_v1', description: 'V1 tool' }]
                : [{ name: 'tool_v2', description: 'V2 tool' }],
          },
        });
      }
      if (rpc.method === 'tools/call') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'Upstream tool failure' }],
          },
        });
      }
      return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: {} });
    });

    @Component({ template: '' })
    class HostComponent {
      readonly mcp = injectMcpClient({
        url: 'https://refresh.example.com/mcp',
        registerTools: {
          prefix: 'srv:',
          needsApproval: (tool) => tool.name === 'tool_v2',
        },
        fetch: fetchMock,
      });
    }

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideAi(withToolRegistry())],
    });
    const registry = TestBed.inject(AiToolRegistry);
    const fixture = TestBed.createComponent(HostComponent);

    await fixture.componentInstance.mcp.connect();
    expect(registry.has('srv:tool_v1')).toBe(true);

    // Tool returning isError: true throws when invoked through AiToolRegistry adapter
    await expect(registry.execute('srv:tool_v1', {})).rejects.toThrow('Upstream tool failure');
    // Direct callTool returns raw McpToolCallResult with isError: true
    const directRes = await fixture.componentInstance.mcp.callTool('tool_v1', {});
    expect(directRes.isError).toBe(true);

    toolVersion = 2;
    await fixture.componentInstance.mcp.refresh();
    expect(registry.has('srv:tool_v1')).toBe(false);
    expect(registry.has('srv:tool_v2')).toBe(true);

    fixture.destroy();
    expect(registry.has('srv:tool_v2')).toBe(false);
  });

  it('handles Streamable HTTP batch responses, invalid JSON, premature SSE close, network errors, and disconnected guards', async () => {
    TestBed.configureTestingModule({});

    // Disconnected guards on refresh/callTool/readResource/getPrompt
    const disconnectedClient = TestBed.runInInjectionContext(() =>
      injectMcpClient({ url: 'https://guard.example.com/mcp', fetch: vi.fn<typeof fetch>() }),
    );
    await expect(disconnectedClient.refresh()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
    await expect(disconnectedClient.callTool('x')).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
    await expect(disconnectedClient.readResource('file:///a')).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });
    await expect(disconnectedClient.getPrompt('p')).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });

    // Batch JSON-RPC response + resources/prompts pagination + boolean needsApproval + outputSchema
    const batchFetch = vi.fn<typeof fetch>(async (_input, init) => {
      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        return createJsonResponse([
          {
            jsonrpc: '2.0',
            id: rpc.id,
            result: {
              serverInfo: { name: 'batch-mcp', version: '1.0' },
              capabilities: { tools: {}, resources: {}, prompts: {} },
            },
          },
        ]);
      }
      if (rpc.method === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      if (rpc.method === 'tools/list') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: {
            tools: [
              {
                name: 'schema_tool',
                title: 'Schema Tool',
                outputSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
              },
            ],
          },
        });
      }
      if (rpc.method === 'resources/list') {
        if (rpc.params?.['cursor'] === 'r2') {
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { resources: [{ uri: 'file:///2', name: 'two' }] },
          });
        }
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { resources: [{ uri: 'file:///1', name: 'one' }], nextCursor: 'r2' },
        });
      }
      if (rpc.method === 'prompts/list') {
        if (rpc.params?.['cursor'] === 'p2') {
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { prompts: [{ name: 'p2' }] },
          });
        }
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { prompts: [{ name: 'p1' }], nextCursor: 'p2' },
        });
      }
      if (rpc.method === 'tools/call') {
        const name = String(rpc.params?.['name']);
        if (name === 'bad_json') {
          return new Response('not-json', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (name === 'missing_batch_id') {
          return createJsonResponse([{ jsonrpc: '2.0', id: 99999, result: {} }]);
        }
        if (name === 'empty_sse') {
          return createSseStreamResponse([': comment only\n\n']);
        }
        if (name === 'network_fail') {
          throw new TypeError('Failed to fetch');
        }
        if (name === 'session_expired') {
          return new Response('Session not found', { status: 404, statusText: 'Not Found' });
        }
      }
      return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: {} });
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withToolRegistry())],
    });
    const registry = TestBed.inject(AiToolRegistry);
    const client = TestBed.runInInjectionContext(() =>
      injectMcpClient({
        url: 'https://batch.example.com/mcp',
        transport: 'streamable-http',
        terminateSessionOnDisconnect: false,
        registerTools: { needsApproval: true },
        fetch: batchFetch,
      }),
    );

    await client.connect();
    expect(client.resources().map((r) => r.name)).toEqual(['one', 'two']);
    expect(client.prompts().map((p) => p.name)).toEqual(['p1', 'p2']);
    expect(registry.get('schema_tool')?.needsApproval).toBe(true);
    expect(registry.get('schema_tool')?.outputSchema).toBeDefined();

    await expect(client.callTool('bad_json')).rejects.toMatchObject({ code: 'PROTOCOL_ERROR' });
    await expect(client.callTool('missing_batch_id')).rejects.toMatchObject({
      code: 'PROTOCOL_ERROR',
    });
    await expect(client.callTool('network_fail')).rejects.toMatchObject({ code: 'HTTP_ERROR' });
    await expect(client.callTool('empty_sse')).rejects.toMatchObject({ code: 'STREAM_CLOSED' });
    expect(client.status()).toBe('error');
    expect(registry.has('schema_tool')).toBe(false);

    // Reconnect and verify HTTP 404 on an active session disconnects and unregisters tools
    await client.connect();
    expect(registry.has('schema_tool')).toBe(true);
    await expect(client.callTool('session_expired')).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      status: 404,
    });
    expect(client.status()).toBe('error');
    expect(registry.has('schema_tool')).toBe(false);
  });

  it('supports direct transport: "sse" mode including inline HTTP 200 JSON, RPC errors, and handshake failures', async () => {
    const sseChannel = createControlledSseStream({ headers: { 'Mcp-Session-Id': 'sse-sess-1' } });
    const notifications: Array<{ method: string; params: unknown }> = [];

    const sseFetch = vi.fn<typeof fetch>(async (_input, init) => {
      const method = init?.method ?? 'GET';

      if (method === 'GET') {
        queueMicrotask(() => {
          sseChannel.push('event: endpoint\ndata: /msg\n\n');
        });
        return sseChannel.response;
      }

      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        // Inline HTTP 200 JSON-RPC response
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { serverInfo: { name: 'direct-sse', version: '1.0' }, capabilities: {} },
        });
      }
      if (rpc.method === 'fail_rpc') {
        queueMicrotask(() => {
          sseChannel.push(
            `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/tools/list_changed', params: { ok: true } })}\n\n`,
          );
          sseChannel.push(
            `data: ${JSON.stringify({ jsonrpc: '2.0', id: rpc.id, error: { code: -32000, message: 'Server boom' } })}\n\n`,
          );
        });
        return new Response(null, { status: 202 });
      }
      if (rpc.method === 'fail_http') {
        return new Response('Forbidden', { status: 403, statusText: 'Forbidden' });
      }
      return new Response(null, { status: 202 });
    });

    const transport = new McpHttpTransport(
      { url: 'https://direct-sse.example.com/events', transport: 'sse', fetch: sseFetch },
      { onNotification: (method, params) => notifications.push({ method, params }) },
    );

    expect(transport.getActiveMode()).toBe('sse');
    await transport.initialize({
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    });
    expect(transport.getSessionId()).toBe('sse-sess-1');

    await expect(transport.request('fail_rpc')).rejects.toBeInstanceOf(McpRpcError);
    expect(notifications).toEqual([
      { method: 'notifications/tools/list_changed', params: { ok: true } },
    ]);

    await expect(transport.request('fail_http')).rejects.toMatchObject({
      code: 'AUTH_ERROR',
      status: 403,
    });

    await transport.close();

    // SSE channel closing before endpoint event rejects initialize
    const closedEarlyFetch = vi.fn<typeof fetch>(async () =>
      createSseStreamResponse([': empty\n\n']),
    );
    const earlyTransport = new McpHttpTransport({
      url: 'https://closed.example.com/sse',
      transport: 'sse',
      fetch: closedEarlyFetch,
    });
    await expect(earlyTransport.initialize({})).rejects.toMatchObject({ code: 'STREAM_CLOSED' });

    // Unconnected SSE request throws NOT_CONNECTED
    await expect(earlyTransport.request('tools/list')).rejects.toMatchObject({
      code: 'NOT_CONNECTED',
    });
  });

  it('parses SSE streams with null body, multi-line data, abort mid-stream, and stream errors', async () => {
    // Response with null body falls back to response.text()
    const textOnlyResponse = {
      body: null,
      text: async () => 'event: custom\nid: 7\ndata: line1\ndata: line2\n\ndata: trailing',
    } as unknown as Response;

    const events = [];
    for await (const evt of parseMcpSseStream(textOnlyResponse)) {
      events.push(evt);
    }
    expect(events).toEqual([
      { event: 'custom', id: '7', data: 'line1\nline2' },
      { event: 'message', id: '7', data: 'trailing' },
    ]);

    // Pre-aborted signal with null body throws AbortError
    const preAborted = new AbortController();
    preAborted.abort('stop-now');
    await expect(async () => {
      for await (const _evt of parseMcpSseStream(textOnlyResponse, preAborted.signal)) {
        // no-op
      }
    }).rejects.toThrow('stop-now');

    // Mid-stream abort cancels reader
    const controlled = createControlledSseStream();
    const midAbort = new AbortController();
    const consumePromise = (async () => {
      for await (const _evt of parseMcpSseStream(controlled.response, midAbort.signal)) {
        // no-op
      }
    })();
    queueMicrotask(() => midAbort.abort());
    await expect(consumePromise).rejects.toMatchObject({ name: 'AbortError' });

    // Mid-stream error propagates
    const failing = createControlledSseStream();
    const failPromise = (async () => {
      for await (const _evt of parseMcpSseStream(failing.response)) {
        // no-op
      }
    })();
    queueMicrotask(() => failing.error(new Error('stream-broken')));
    await expect(failPromise).rejects.toThrow('stream-broken');

    // Trailing buffered line without final newline in ReadableStream + pre-aborted stream
    const trailingRes = createSseStreamResponse(['data: no-trailing-newline']);
    const trailingEvents = [];
    for await (const evt of parseMcpSseStream(trailingRes)) {
      trailingEvents.push(evt);
    }
    expect(trailingEvents).toEqual([{ event: 'message', data: 'no-trailing-newline' }]);

    const abortedErr = new Error('custom-abort-reason');
    const preAbortedStream = new AbortController();
    preAbortedStream.abort(abortedErr);
    await expect(async () => {
      for await (const _evt of parseMcpSseStream(
        createSseStreamResponse(['data: hi\n\n']),
        preAbortedStream.signal,
      )) {
        // no-op
      }
    }).rejects.toBe(abortedErr);
  });

  it('covers transport edge cases (missing fetch, pre-aborted request, SSE endpoint timeout, pending SSE abort, refresh errors)', async () => {
    // Missing fetch implementation
    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', undefined);
    try {
      const noFetchTransport = new McpHttpTransport({ url: 'https://nofetch.example.com' });
      await expect(noFetchTransport.request('tools/list')).rejects.toMatchObject({
        code: 'UNSUPPORTED_ENVIRONMENT',
      });
    } finally {
      vi.stubGlobal('fetch', originalFetch);
    }

    // Pre-aborted request signal
    const transport = new McpHttpTransport({
      url: 'https://abort.example.com',
      fetch: vi.fn<typeof fetch>(),
    });
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      transport.request('tools/list', undefined, { signal: aborted.signal }),
    ).rejects.toMatchObject({
      code: 'ABORTED',
    });

    // notify() HTTP error
    const failNotifyTransport = new McpHttpTransport({
      url: 'https://notify.example.com',
      fetch: vi.fn<typeof fetch>(
        async () => new Response('Bad', { status: 500, statusText: 'Err' }),
      ),
    });
    await expect(failNotifyTransport.notify('notifications/initialized')).rejects.toMatchObject({
      code: 'HTTP_ERROR',
      status: 500,
    });

    // Legacy SSE GET HTTP error
    const failSseGet = new McpHttpTransport({
      url: 'https://sse-err.example.com',
      transport: 'sse',
      fetch: vi.fn<typeof fetch>(async () => new Response('Denied', { status: 401 })),
    });
    await expect(failSseGet.initialize({})).rejects.toMatchObject({
      code: 'AUTH_ERROR',
      status: 401,
    });

    // Legacy SSE endpoint handshake timeout
    const hangingSse = createControlledSseStream();
    const timeoutSse = new McpHttpTransport({
      url: 'https://sse-timeout.example.com',
      transport: 'sse',
      timeoutMs: 20,
      fetch: vi.fn<typeof fetch>(async () => hangingSse.response),
    });
    await expect(timeoutSse.initialize({})).rejects.toMatchObject({ code: 'TIMEOUT' });
    await timeoutSse.close();

    // Legacy SSE pending request aborted via caller signal & stream error on active channel
    const liveSse = createControlledSseStream();
    const fatalErrors: McpTransportError[] = [];
    const liveTransport = new McpHttpTransport(
      {
        url: 'https://sse-live.example.com',
        transport: 'sse',
        fetch: vi.fn<typeof fetch>(async (_input, init) => {
          if ((init?.method ?? 'GET') === 'GET') {
            queueMicrotask(() => liveSse.push('event: endpoint\ndata: /rpc\n\n'));
            return liveSse.response;
          }
          const rpc = parseRequestBody(init);
          if (rpc.method === 'initialize') {
            return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: {} });
          }
          return new Response(null, { status: 202 });
        }),
      },
      { onFatalError: (err) => fatalErrors.push(err) },
    );
    await liveTransport.initialize({});
    const reqAbort = new AbortController();
    const pendingAbort = liveTransport.request('tools/list', undefined, {
      signal: reqAbort.signal,
    });
    reqAbort.abort();
    await expect(pendingAbort).rejects.toMatchObject({ code: 'ABORTED' });

    const pendingDrop = liveTransport.request('tools/list');
    queueMicrotask(() => liveSse.error(new Error('socket-reset')));
    await expect(pendingDrop).rejects.toMatchObject({ code: 'STREAM_CLOSED' });
    expect(fatalErrors.length).toBe(1);

    // refresh() non-fatal RPC error and fatal 401 error
    let refreshAttempt = 0;
    const refreshFetch = vi.fn<typeof fetch>(async (_input, init) => {
      const rpc = parseRequestBody(init);
      if (rpc.method === 'initialize') {
        return createJsonResponse({
          jsonrpc: '2.0',
          id: rpc.id,
          result: { serverInfo: { name: 'r', version: '1' }, capabilities: { tools: {} } },
        });
      }
      if (rpc.method === 'notifications/initialized') {
        return new Response(null, { status: 202 });
      }
      if (rpc.method === 'tools/list') {
        refreshAttempt++;
        if (refreshAttempt === 1) {
          return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: { tools: [] } });
        }
        if (refreshAttempt === 2) {
          return createJsonResponse({
            jsonrpc: '2.0',
            id: rpc.id,
            error: { code: -32001, message: 'Temporary failure' },
          });
        }
        return new Response('Unauthorized', { status: 401 });
      }
      return createJsonResponse({ jsonrpc: '2.0', id: rpc.id, result: {} });
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const refreshClient = TestBed.runInInjectionContext(() =>
      injectMcpClient({ url: 'https://refresh-err.example.com', fetch: refreshFetch }),
    );
    await refreshClient.connect();
    await expect(refreshClient.refresh()).rejects.toBeInstanceOf(McpRpcError);
    expect(refreshClient.status()).toBe('connected');
    await expect(refreshClient.refresh()).rejects.toMatchObject({ code: 'AUTH_ERROR' });
    expect(refreshClient.status()).toBe('error');
  });
});
