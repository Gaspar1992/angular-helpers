import type { Signal } from '@angular/core';

/** Connection lifecycle state exposed by `injectMcpClient()`. */
export type McpClientStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

/**
 * Transport selection mode for remote MCP connections:
 * - `'auto'`: Prefer MCP Streamable HTTP (`POST`) and fall back to HTTP+SSE (`GET` + `endpoint`) when unsupported.
 * - `'streamable-http'`: Use MCP Streamable HTTP only.
 * - `'sse'`: Use legacy HTTP+SSE transport directly.
 */
export type McpTransportMode = 'auto' | 'streamable-http' | 'sse';

/** Identifying metadata sent by the MCP client during `initialize`. */
export interface McpClientInfo {
  readonly name: string;
  readonly version: string;
}

/** Identifying metadata returned by the remote MCP server during `initialize`. */
export interface McpServerInfo {
  readonly name: string;
  readonly version: string;
}

/** Capability flags advertised by a remote MCP server. */
export interface McpServerCapabilities {
  readonly tools?: { readonly listChanged?: boolean };
  readonly resources?: { readonly subscribe?: boolean; readonly listChanged?: boolean };
  readonly prompts?: { readonly listChanged?: boolean };
  readonly logging?: Readonly<Record<string, unknown>>;
  readonly experimental?: Readonly<Record<string, unknown>>;
}

/** Optional behavioral hints attached to an MCP tool definition. */
export interface McpToolAnnotations {
  readonly title?: string;
  readonly readOnlyHint?: boolean;
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly openWorldHint?: boolean;
}

/** Remote tool descriptor discovered via `tools/list`. */
export interface McpToolDefinition {
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly inputSchema?: Readonly<Record<string, unknown>>;
  readonly outputSchema?: Readonly<Record<string, unknown>>;
  readonly annotations?: McpToolAnnotations;
}

/** Text content block returned by MCP tools or prompts. */
export interface McpTextContent {
  readonly type: 'text';
  readonly text: string;
}

/** Base64-encoded image content block returned by MCP tools or prompts. */
export interface McpImageContent {
  readonly type: 'image';
  readonly data: string;
  readonly mimeType: string;
}

/** Base64-encoded audio content block returned by MCP tools or prompts. */
export interface McpAudioContent {
  readonly type: 'audio';
  readonly data: string;
  readonly mimeType: string;
}

/** Resource content item returned by `resources/read` or embedded in tool/prompt results. */
export interface McpResourceContent {
  readonly uri: string;
  readonly mimeType?: string;
  readonly text?: string;
  readonly blob?: string;
}

/** Embedded resource content block returned by MCP tools or prompts. */
export interface McpEmbeddedResourceContent {
  readonly type: 'resource';
  readonly resource: McpResourceContent;
}

/** Resource link content block returned by MCP tools or prompts. */
export interface McpResourceLinkContent {
  readonly type: 'resource_link';
  readonly uri: string;
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly mimeType?: string;
}

/** Union of content blocks returned by MCP `tools/call` and `prompts/get`. */
export type McpContentBlock =
  | McpTextContent
  | McpImageContent
  | McpAudioContent
  | McpEmbeddedResourceContent
  | McpResourceLinkContent;

/** Result returned by `tools/call`. */
export interface McpToolCallResult {
  readonly content: readonly McpContentBlock[];
  readonly structuredContent?: Readonly<Record<string, unknown>>;
  readonly isError?: boolean;
}

/** Remote resource metadata discovered via `resources/list`. */
export interface McpResourceDefinition {
  readonly uri: string;
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly mimeType?: string;
  readonly size?: number;
}

/** Result returned by `resources/read`. */
export interface McpReadResourceResult {
  readonly contents: readonly McpResourceContent[];
}

/** Argument metadata declared on an MCP prompt template. */
export interface McpPromptArgument {
  readonly name: string;
  readonly description?: string;
  readonly required?: boolean;
}

/** Remote prompt template metadata discovered via `prompts/list`. */
export interface McpPromptDefinition {
  readonly name: string;
  readonly title?: string;
  readonly description?: string;
  readonly arguments?: readonly McpPromptArgument[];
}

/** Prompt message entry returned by `prompts/get`. */
export interface McpPromptMessage {
  readonly role: 'user' | 'assistant';
  readonly content: McpContentBlock;
}

/** Result returned by `prompts/get`. */
export interface McpGetPromptResult {
  readonly description?: string;
  readonly messages: readonly McpPromptMessage[];
}

/** Options controlling automatic registration of discovered MCP tools into `AiToolRegistry`. */
export interface McpRegistryBindingOptions {
  /**
   * Optional namespace prefix prepended to remote tool names when registered in `AiToolRegistry`
   * (for example, `'github'` registers `'search_issues'` as `'github__search_issues'`).
   */
  readonly prefix?: string;
  /**
   * Separator inserted between `prefix` and the remote tool name.
   * Defaults to `'__'` unless `prefix` already ends with `:`, `/`, `.`, `_`, or `-`.
   */
  readonly separator?: string;
  /**
   * Approval policy attached to registered `AiToolDescriptor.needsApproval` for `injectAiAgent`:
   * - `boolean`: statically require or bypass approval for all tools from this server.
   * - predicate `(tool, args) => boolean | Promise<boolean>`: evaluate approval dynamically.
   * - omitted (`undefined`): automatically requires approval for tools annotated with
   *   `annotations.destructiveHint === true`.
   */
  readonly needsApproval?:
    | boolean
    | ((tool: McpToolDefinition, args: Record<string, unknown>) => boolean | Promise<boolean>);
}

/** Per-call cancellation and timeout overrides for MCP client operations. */
export interface McpRequestOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

/** Configuration options for `injectMcpClient()`. */
export interface McpClientOptions {
  /** Remote MCP server endpoint URL. */
  readonly url: string;
  /** Transport mode. Defaults to `'auto'` (Streamable HTTP with HTTP+SSE fallback). */
  readonly transport?: McpTransportMode;
  /** MCP protocol version sent in `initialize` and `MCP-Protocol-Version` header. Defaults to `'2025-03-26'`. */
  readonly protocolVersion?: string;
  /** Client identity sent in the `initialize` handshake. */
  readonly clientInfo?: McpClientInfo;
  /** Static HTTP headers sent on every request. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Dynamic header provider called before each HTTP request (e.g. rotating OAuth headers). */
  readonly getAuthHeaders?: () =>
    | Readonly<Record<string, string>>
    | Promise<Readonly<Record<string, string>>>
    | undefined;
  /** Convenience dynamic Bearer token provider; sets `Authorization: Bearer <token>` when non-empty. */
  readonly getAccessToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /** Fetch credentials mode (`'include'`, `'same-origin'`, `'omit'`). */
  readonly credentials?: RequestCredentials;
  /** Default per-request timeout in milliseconds. Defaults to `30_000`. Set `<= 0` to disable. */
  readonly timeoutMs?: number;
  /** Optional custom `fetch` implementation (useful for tests or custom runtimes). */
  readonly fetch?: typeof fetch;
  /**
   * When `true` or a binding configuration object, automatically registers discovered remote MCP tools
   * into Angular DI's `AiToolRegistry` and unregisters them on `disconnect()`, refresh, transport/auth
   * errors, or `DestroyRef` cleanup. Defaults to `false`.
   */
  readonly registerTools?: boolean | McpRegistryBindingOptions;
  /**
   * By default, `injectMcpClient()` is an SSR-safe no-op on non-browser platforms.
   * Set `allowSsr: true` to explicitly opt into server-side MCP execution.
   */
  readonly allowSsr?: boolean;
  /**
   * When `true` (default), sends a best-effort HTTP `DELETE` request with `Mcp-Session-Id`
   * on `disconnect()` in Streamable HTTP mode.
   */
  readonly terminateSessionOnDisconnect?: boolean;
}

/** Reactive signal-first handle returned by `injectMcpClient()`. */
export interface McpClientHandle {
  /** Current connection lifecycle status. */
  readonly status: Signal<McpClientStatus>;
  /** Discovered remote MCP tools. */
  readonly tools: Signal<readonly McpToolDefinition[]>;
  /** Discovered remote MCP resources. */
  readonly resources: Signal<readonly McpResourceDefinition[]>;
  /** Discovered remote MCP prompt templates. */
  readonly prompts: Signal<readonly McpPromptDefinition[]>;
  /** Last transport, HTTP, or JSON-RPC error encountered by the client. */
  readonly error: Signal<Error | null>;
  /** Active `Mcp-Session-Id` assigned by the remote server, if any. */
  readonly sessionId: Signal<string | null>;
  /** Server identity returned during `initialize`. */
  readonly serverInfo: Signal<McpServerInfo | null>;
  /** Server capability flags returned during `initialize`. */
  readonly serverCapabilities: Signal<McpServerCapabilities | null>;
  /** Names of remote tools currently registered into `AiToolRegistry` by this client. */
  readonly registeredToolNames: Signal<readonly string[]>;
  /** Explicitly connects to the remote MCP server, runs `initialize`, and discovers capabilities. */
  connect(options?: McpRequestOptions): Promise<void>;
  /** Aborts in-flight requests, closes active streams, unregisters tools, and resets session state. */
  disconnect(): Promise<void>;
  /** Re-fetches tools, resources, and prompts from the connected server and updates `AiToolRegistry`. */
  refresh(options?: McpRequestOptions): Promise<void>;
  /** Invokes a remote MCP tool via `tools/call`. */
  callTool(
    name: string,
    args?: Record<string, unknown>,
    options?: McpRequestOptions,
  ): Promise<McpToolCallResult>;
  /** Reads a remote MCP resource via `resources/read`. */
  readResource(uri: string, options?: McpRequestOptions): Promise<McpReadResourceResult>;
  /** Resolves a remote MCP prompt template via `prompts/get`. */
  getPrompt(
    name: string,
    args?: Record<string, string>,
    options?: McpRequestOptions,
  ): Promise<McpGetPromptResult>;
}

/** Error category for `McpTransportError`. */
export type McpTransportErrorCode =
  | 'HTTP_ERROR'
  | 'AUTH_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'PROTOCOL_ERROR'
  | 'STREAM_CLOSED'
  | 'NOT_CONNECTED'
  | 'UNSUPPORTED_ENVIRONMENT';

/** Error thrown on HTTP, network, SSE framing, timeout, or lifecycle failures in `@angular-helpers/ai/mcp`. */
export class McpTransportError extends Error {
  readonly code: McpTransportErrorCode;
  readonly status?: number;
  readonly statusText?: string;
  readonly body?: string;

  constructor(
    message: string,
    options: {
      readonly code: McpTransportErrorCode;
      readonly status?: number;
      readonly statusText?: string;
      readonly body?: string;
      readonly cause?: unknown;
    },
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'McpTransportError';
    this.code = options.code;
    if (options.status !== undefined) {
      this.status = options.status;
    }
    if (options.statusText !== undefined) {
      this.statusText = options.statusText;
    }
    if (options.body !== undefined) {
      this.body = options.body;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Error thrown when a remote MCP server returns a JSON-RPC 2.0 error response. */
export class McpRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'McpRpcError';
    this.code = code;
    if (data !== undefined) {
      this.data = data;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
