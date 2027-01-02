import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Injector,
  PLATFORM_ID,
  assertInInjectionContext,
  inject,
  signal,
} from '@angular/core';
import { AiToolRegistry, type AnyAiToolDescriptor } from '@angular-helpers/ai';
import { McpHttpTransport } from './mcp-transport';
import {
  McpTransportError,
  type McpClientHandle,
  type McpClientOptions,
  type McpClientStatus,
  type McpGetPromptResult,
  type McpPromptDefinition,
  type McpReadResourceResult,
  type McpRegistryBindingOptions,
  type McpRequestOptions,
  type McpResourceDefinition,
  type McpServerCapabilities,
  type McpServerInfo,
  type McpToolCallResult,
  type McpToolDefinition,
} from './mcp.types';

const DEFAULT_CLIENT_INFO = {
  name: '@angular-helpers/ai/mcp',
  version: '1.0.0',
} as const;

const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const PREFIX_TERMINATORS = new Set([':', '/', '.', '_', '-']);

interface InitializeResult {
  readonly protocolVersion?: string;
  readonly capabilities?: McpServerCapabilities;
  readonly serverInfo?: McpServerInfo;
}

interface ToolsListResult {
  readonly tools?: readonly McpToolDefinition[];
  readonly nextCursor?: string;
}

interface ResourcesListResult {
  readonly resources?: readonly McpResourceDefinition[];
  readonly nextCursor?: string;
}

interface PromptsListResult {
  readonly prompts?: readonly McpPromptDefinition[];
  readonly nextCursor?: string;
}

function normalizeError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function resolveBindingOptions(
  registerTools: McpClientOptions['registerTools'],
): McpRegistryBindingOptions | null {
  if (!registerTools) {
    return null;
  }
  return registerTools === true ? {} : registerTools;
}

function formatRegisteredToolName(toolName: string, binding: McpRegistryBindingOptions): string {
  const prefix = binding.prefix?.trim();
  if (!prefix) {
    return toolName;
  }
  const separator =
    binding.separator ?? (PREFIX_TERMINATORS.has(prefix[prefix.length - 1] ?? '') ? '' : '__');
  return `${prefix}${separator}${toolName}`;
}

function extractToolErrorText(result: McpToolCallResult): string {
  const texts = result.content
    .filter(
      (block): block is { readonly type: 'text'; readonly text: string } => block.type === 'text',
    )
    .map((block) => block.text.trim())
    .filter((text) => text.length > 0);
  return texts.length > 0 ? texts.join('\n') : 'Remote MCP tool execution returned an error.';
}

function shouldDisconnectOnError(error: unknown): boolean {
  if (!(error instanceof McpTransportError)) {
    return false;
  }
  return (
    error.code === 'AUTH_ERROR' ||
    error.code === 'STREAM_CLOSED' ||
    (error.code === 'HTTP_ERROR' && error.status === 404)
  );
}

/**
 * Signal-first, zero-dependency remote MCP client tied to Angular's `DestroyRef`.
 *
 * Connects explicitly via `connect()` over MCP Streamable HTTP (with `Mcp-Session-Id`
 * and SSE response streams) or HTTP+SSE fallback, exposes reactive `tools`, `resources`,
 * `prompts`, `status`, `error`, and `sessionId` signals, and optionally binds discovered
 * remote tools into `AiToolRegistry` for execution inside `injectAiAgent()`.
 */
export function injectMcpClient(options: McpClientOptions): McpClientHandle {
  assertInInjectionContext(injectMcpClient);

  const platformId = inject(PLATFORM_ID);
  const destroyRef = inject(DestroyRef);
  const injector = inject(Injector);
  const registry = inject(AiToolRegistry, { optional: true });
  const isEnabledPlatform = isPlatformBrowser(platformId) || options.allowSsr === true;
  const bindingOptions = resolveBindingOptions(options.registerTools);

  const status = signal<McpClientStatus>('disconnected');
  const tools = signal<readonly McpToolDefinition[]>([]);
  const resources = signal<readonly McpResourceDefinition[]>([]);
  const prompts = signal<readonly McpPromptDefinition[]>([]);
  const error = signal<Error | null>(null);
  const sessionId = signal<string | null>(null);
  const serverInfo = signal<McpServerInfo | null>(null);
  const serverCapabilities = signal<McpServerCapabilities | null>(null);
  const registeredToolNames = signal<readonly string[]>([]);

  let disposers: Array<() => void> = [];
  let destroyed = false;
  let connectionGeneration = 0;

  function unregisterBoundTools(): void {
    for (const dispose of disposers) {
      dispose();
    }
    disposers = [];
    registeredToolNames.set([]);
  }

  function bindToolsToRegistry(discoveredTools: readonly McpToolDefinition[]): void {
    unregisterBoundTools();
    if (!bindingOptions || !registry || destroyed) {
      return;
    }

    const nextDisposers: Array<() => void> = [];
    const nextNames: string[] = [];

    for (const tool of discoveredTools) {
      const registeredName = formatRegisteredToolName(tool.name, bindingOptions);

      let needsApproval: AnyAiToolDescriptor['needsApproval'];
      if (typeof bindingOptions.needsApproval === 'function') {
        const predicate = bindingOptions.needsApproval;
        needsApproval = (args: never) => predicate(tool, (args ?? {}) as Record<string, unknown>);
      } else if (typeof bindingOptions.needsApproval === 'boolean') {
        needsApproval = bindingOptions.needsApproval;
      } else if (tool.annotations?.destructiveHint === true) {
        needsApproval = true;
      }

      const descriptor: AnyAiToolDescriptor = {
        name: registeredName,
        description: tool.description ?? tool.title ?? tool.name,
        ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
        ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
        ...(needsApproval !== undefined ? { needsApproval } : {}),
        execute: async (args: never) => {
          const result = await callTool(tool.name, (args ?? {}) as Record<string, unknown>);
          if (result.isError) {
            throw new McpTransportError(extractToolErrorText(result), {
              code: 'PROTOCOL_ERROR',
            });
          }
          return result;
        },
      };

      nextDisposers.push(registry.register(descriptor, injector));
      nextNames.push(registeredName);
    }

    disposers = nextDisposers;
    registeredToolNames.set(nextNames);
  }

  function handleFatalDisconnect(err: Error): void {
    unregisterBoundTools();
    sessionId.set(null);
    error.set(err);
    status.set('error');
  }

  const transport = new McpHttpTransport(options, {
    onSessionId: (nextSessionId) => {
      if (!destroyed) {
        sessionId.set(nextSessionId);
      }
    },
    onFatalError: (transportError) => {
      if (!destroyed) {
        handleFatalDisconnect(transportError);
      }
    },
  });

  async function listAllTools(requestOptions?: McpRequestOptions): Promise<McpToolDefinition[]> {
    const collected: McpToolDefinition[] = [];
    let cursor: string | undefined;

    do {
      const response = await transport.request<ToolsListResult>(
        'tools/list',
        cursor ? { cursor } : undefined,
        requestOptions,
      );
      if (Array.isArray(response?.tools)) {
        collected.push(...response.tools);
      }
      cursor = response?.nextCursor;
    } while (cursor);

    return collected;
  }

  async function listAllResources(
    requestOptions?: McpRequestOptions,
  ): Promise<McpResourceDefinition[]> {
    const collected: McpResourceDefinition[] = [];
    let cursor: string | undefined;

    do {
      const response = await transport.request<ResourcesListResult>(
        'resources/list',
        cursor ? { cursor } : undefined,
        requestOptions,
      );
      if (Array.isArray(response?.resources)) {
        collected.push(...response.resources);
      }
      cursor = response?.nextCursor;
    } while (cursor);

    return collected;
  }

  async function listAllPrompts(
    requestOptions?: McpRequestOptions,
  ): Promise<McpPromptDefinition[]> {
    const collected: McpPromptDefinition[] = [];
    let cursor: string | undefined;

    do {
      const response = await transport.request<PromptsListResult>(
        'prompts/list',
        cursor ? { cursor } : undefined,
        requestOptions,
      );
      if (Array.isArray(response?.prompts)) {
        collected.push(...response.prompts);
      }
      cursor = response?.nextCursor;
    } while (cursor);

    return collected;
  }

  async function discoverCapabilities(
    capabilities: McpServerCapabilities | null,
    requestOptions?: McpRequestOptions,
  ): Promise<{
    readonly tools: readonly McpToolDefinition[];
    readonly resources: readonly McpResourceDefinition[];
    readonly prompts: readonly McpPromptDefinition[];
  }> {
    const [nextTools, nextResources, nextPrompts] = await Promise.all([
      capabilities?.tools !== undefined ? listAllTools(requestOptions) : Promise.resolve([]),
      capabilities?.resources !== undefined
        ? listAllResources(requestOptions)
        : Promise.resolve([]),
      capabilities?.prompts !== undefined ? listAllPrompts(requestOptions) : Promise.resolve([]),
    ]);

    return {
      tools: nextTools,
      resources: nextResources,
      prompts: nextPrompts,
    };
  }

  async function connect(requestOptions?: McpRequestOptions): Promise<void> {
    if (!isEnabledPlatform || destroyed) {
      return;
    }

    const generation = ++connectionGeneration;
    transport.abortAll('Reconnecting MCP client.');
    transport.resetLifecycle();
    unregisterBoundTools();

    status.set('connecting');
    error.set(null);
    sessionId.set(null);

    try {
      const initResult = (await transport.initialize(
        {
          protocolVersion: options.protocolVersion ?? DEFAULT_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: options.clientInfo ?? DEFAULT_CLIENT_INFO,
        },
        requestOptions,
      )) as InitializeResult | undefined;

      if (destroyed || generation !== connectionGeneration) {
        return;
      }

      const nextServerInfo = initResult?.serverInfo ?? null;
      const nextCapabilities = initResult?.capabilities ?? {};

      serverInfo.set(nextServerInfo);
      serverCapabilities.set(nextCapabilities);

      await transport.notify('notifications/initialized', undefined, requestOptions);

      if (destroyed || generation !== connectionGeneration) {
        return;
      }

      const discovered = await discoverCapabilities(nextCapabilities, requestOptions);

      if (destroyed || generation !== connectionGeneration) {
        return;
      }

      tools.set(discovered.tools);
      resources.set(discovered.resources);
      prompts.set(discovered.prompts);
      bindToolsToRegistry(discovered.tools);
      status.set('connected');
    } catch (err: unknown) {
      const normalized = normalizeError(err);
      if (!destroyed && generation === connectionGeneration) {
        handleFatalDisconnect(normalized);
      }
      throw normalized;
    }
  }

  async function disconnect(): Promise<void> {
    connectionGeneration++;
    unregisterBoundTools();
    if (!isEnabledPlatform) {
      status.set('disconnected');
      return;
    }

    await transport.close();
    if (!destroyed) {
      status.set('disconnected');
      sessionId.set(null);
      serverInfo.set(null);
      serverCapabilities.set(null);
      tools.set([]);
      resources.set([]);
      prompts.set([]);
    }
  }

  async function refresh(requestOptions?: McpRequestOptions): Promise<void> {
    if (!isEnabledPlatform || destroyed) {
      return;
    }
    if (status() !== 'connected') {
      throw new McpTransportError('MCP client is not connected. Call connect() first.', {
        code: 'NOT_CONNECTED',
      });
    }

    const generation = connectionGeneration;
    try {
      const discovered = await discoverCapabilities(serverCapabilities(), requestOptions);
      if (destroyed || generation !== connectionGeneration) {
        return;
      }
      tools.set(discovered.tools);
      resources.set(discovered.resources);
      prompts.set(discovered.prompts);
      bindToolsToRegistry(discovered.tools);
      error.set(null);
    } catch (err: unknown) {
      const normalized = normalizeError(err);
      if (!destroyed && generation === connectionGeneration) {
        if (shouldDisconnectOnError(normalized)) {
          handleFatalDisconnect(normalized);
        } else {
          error.set(normalized);
        }
      }
      throw normalized;
    }
  }

  function ensureConnected(operation: string): void {
    if (!isEnabledPlatform) {
      throw new McpTransportError(
        `MCP client cannot execute ${operation} during SSR unless allowSsr is true.`,
        { code: 'UNSUPPORTED_ENVIRONMENT' },
      );
    }
    if (status() !== 'connected') {
      throw new McpTransportError(`MCP client must be connected before calling ${operation}.`, {
        code: 'NOT_CONNECTED',
      });
    }
  }

  async function executeConnectedRequest<T>(
    operation: string,
    method: string,
    params: Record<string, unknown>,
    requestOptions?: McpRequestOptions,
  ): Promise<T> {
    ensureConnected(operation);
    const generation = connectionGeneration;

    try {
      const result = await transport.request<T>(method, params, requestOptions);
      if (!destroyed && generation === connectionGeneration) {
        error.set(null);
      }
      return result;
    } catch (err: unknown) {
      const normalized = normalizeError(err);
      if (!destroyed && generation === connectionGeneration) {
        if (shouldDisconnectOnError(normalized)) {
          handleFatalDisconnect(normalized);
        } else {
          error.set(normalized);
        }
      }
      throw normalized;
    }
  }

  async function callTool(
    name: string,
    args?: Record<string, unknown>,
    requestOptions?: McpRequestOptions,
  ): Promise<McpToolCallResult> {
    return executeConnectedRequest<McpToolCallResult>(
      `callTool("${name}")`,
      'tools/call',
      {
        name,
        arguments: args ?? {},
      },
      requestOptions,
    );
  }

  async function readResource(
    uri: string,
    requestOptions?: McpRequestOptions,
  ): Promise<McpReadResourceResult> {
    return executeConnectedRequest<McpReadResourceResult>(
      `readResource("${uri}")`,
      'resources/read',
      { uri },
      requestOptions,
    );
  }

  async function getPrompt(
    name: string,
    args?: Record<string, string>,
    requestOptions?: McpRequestOptions,
  ): Promise<McpGetPromptResult> {
    return executeConnectedRequest<McpGetPromptResult>(
      `getPrompt("${name}")`,
      'prompts/get',
      {
        name,
        ...(args !== undefined ? { arguments: args } : {}),
      },
      requestOptions,
    );
  }

  destroyRef.onDestroy(() => {
    destroyed = true;
    connectionGeneration++;
    unregisterBoundTools();
    void transport.close();
  });

  return {
    status: status.asReadonly(),
    tools: tools.asReadonly(),
    resources: resources.asReadonly(),
    prompts: prompts.asReadonly(),
    error: error.asReadonly(),
    sessionId: sessionId.asReadonly(),
    serverInfo: serverInfo.asReadonly(),
    serverCapabilities: serverCapabilities.asReadonly(),
    registeredToolNames: registeredToolNames.asReadonly(),
    connect,
    disconnect,
    refresh,
    callTool,
    readResource,
    getPrompt,
  };
}
