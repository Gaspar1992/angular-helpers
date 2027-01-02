import { parseMcpSseStream } from './mcp-sse';
import {
  McpRpcError,
  McpTransportError,
  type McpClientOptions,
  type McpRequestOptions,
} from './mcp.types';

const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const DEFAULT_TIMEOUT_MS = 30_000;

export interface JsonRpcRequest {
  readonly jsonrpc: '2.0';
  readonly id: number;
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

export interface JsonRpcNotification {
  readonly jsonrpc: '2.0';
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

export interface JsonRpcErrorObject {
  readonly code: number;
  readonly message: string;
  readonly data?: unknown;
}

export interface JsonRpcResponse {
  readonly jsonrpc?: string;
  readonly id?: string | number | null;
  readonly result?: unknown;
  readonly error?: JsonRpcErrorObject;
  readonly method?: string;
  readonly params?: unknown;
}

export interface McpTransportCallbacks {
  readonly onSessionId?: (sessionId: string | null) => void;
  readonly onNotification?: (method: string, params: unknown) => void;
  readonly onFatalError?: (error: McpTransportError) => void;
}

interface PendingRpcRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

function createCombinedSignal(
  signals: readonly (AbortSignal | undefined)[],
  timeoutMs: number | undefined,
): {
  readonly signal: AbortSignal;
  readonly isTimedOut: () => boolean;
  readonly dispose: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners: Array<{ readonly target: AbortSignal; readonly fn: () => void }> = [];

  for (const sig of signals) {
    if (!sig) {
      continue;
    }
    if (sig.aborted) {
      controller.abort(sig.reason);
      break;
    }
    const onAbort = (): void => {
      if (!controller.signal.aborted) {
        controller.abort(sig.reason);
      }
    };
    sig.addEventListener('abort', onAbort, { once: true });
    listeners.push({ target: sig, fn: onAbort });
  }

  if (
    !controller.signal.aborted &&
    typeof timeoutMs === 'number' &&
    Number.isFinite(timeoutMs) &&
    timeoutMs > 0
  ) {
    timer = setTimeout(() => {
      timedOut = true;
      if (!controller.signal.aborted) {
        controller.abort(
          new McpTransportError(`MCP request timed out after ${timeoutMs}ms.`, {
            code: 'TIMEOUT',
          }),
        );
      }
    }, timeoutMs);
  }

  return {
    signal: controller.signal,
    isTimedOut: () => timedOut,
    dispose: (): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      for (const { target, fn } of listeners) {
        target.removeEventListener('abort', fn);
      }
    },
  };
}

function resolveResponsePayload(message: JsonRpcResponse): unknown {
  if (message.error) {
    throw new McpRpcError(message.error.code, message.error.message, message.error.data);
  }
  return message.result;
}

function tryParseJsonRpc(raw: string): JsonRpcResponse | readonly JsonRpcResponse[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      return parsed as JsonRpcResponse | readonly JsonRpcResponse[];
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Zero-dependency JSON-RPC 2.0 MCP transport supporting Streamable HTTP
 * (with `Mcp-Session-Id` and SSE response streams) and HTTP+SSE fallback.
 */
export class McpHttpTransport {
  private readonly options: McpClientOptions;
  private readonly callbacks: McpTransportCallbacks;
  private readonly protocolVersion: string;
  private readonly defaultTimeoutMs: number;

  private activeMode: 'streamable-http' | 'sse';
  private sessionId: string | null = null;
  private nextRequestId = 1;
  private lifecycleController = new AbortController();

  // HTTP+SSE fallback state
  private sseMessageEndpoint: string | null = null;
  private sseStreamController: AbortController | null = null;
  private readonly pendingSseRequests = new Map<number, PendingRpcRequest>();

  constructor(options: McpClientOptions, callbacks: McpTransportCallbacks = {}) {
    this.options = options;
    this.callbacks = callbacks;
    this.protocolVersion = options.protocolVersion ?? DEFAULT_PROTOCOL_VERSION;
    this.defaultTimeoutMs =
      options.timeoutMs !== undefined ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
    this.activeMode = options.transport === 'sse' ? 'sse' : 'streamable-http';
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  getActiveMode(): 'streamable-http' | 'sse' {
    return this.activeMode;
  }

  resetLifecycle(): void {
    this.lifecycleController = new AbortController();
    this.activeMode = this.options.transport === 'sse' ? 'sse' : 'streamable-http';
    this.sessionId = null;
    this.sseMessageEndpoint = null;
  }

  async initialize(
    params: Record<string, unknown>,
    requestOptions?: McpRequestOptions,
  ): Promise<unknown> {
    if (this.options.transport === 'sse') {
      await this.openLegacySseChannel(requestOptions);
      return this.request('initialize', params, requestOptions);
    }

    try {
      return await this.request('initialize', params, requestOptions);
    } catch (error: unknown) {
      if (this.options.transport !== 'streamable-http' && this.shouldFallbackToSse(error)) {
        this.activeMode = 'sse';
        await this.openLegacySseChannel(requestOptions);
        return this.request('initialize', params, requestOptions);
      }
      throw error;
    }
  }

  async request<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    requestOptions?: McpRequestOptions,
  ): Promise<T> {
    const id = this.nextRequestId++;
    const payload: JsonRpcRequest = {
      jsonrpc: '2.0',
      id,
      method,
      ...(params !== undefined ? { params } : {}),
    };

    if (this.activeMode === 'sse') {
      return (await this.sendViaLegacySse(payload, requestOptions)) as T;
    }

    return (await this.sendViaStreamableHttp(payload, requestOptions)) as T;
  }

  async notify(
    method: string,
    params?: Record<string, unknown>,
    requestOptions?: McpRequestOptions,
  ): Promise<void> {
    const payload: JsonRpcNotification = {
      jsonrpc: '2.0',
      method,
      ...(params !== undefined ? { params } : {}),
    };

    const url =
      this.activeMode === 'sse' && this.sseMessageEndpoint
        ? this.sseMessageEndpoint
        : this.options.url;

    const timeoutMs = requestOptions?.timeoutMs ?? this.defaultTimeoutMs;
    const combined = createCombinedSignal(
      [this.lifecycleController.signal, requestOptions?.signal],
      timeoutMs,
    );

    try {
      const response = await this.performFetch(
        url,
        {
          method: 'POST',
          headers: await this.buildHeaders({
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          }),
          body: JSON.stringify(payload),
        },
        combined.signal,
        combined.isTimedOut,
      );

      this.captureSessionId(response);

      if (!response.ok) {
        throw await this.createHttpError(response);
      }
    } finally {
      combined.dispose();
    }
  }

  async close(): Promise<void> {
    const activeSessionId = this.sessionId;
    const shouldTerminate =
      this.activeMode === 'streamable-http' &&
      activeSessionId !== null &&
      this.options.terminateSessionOnDisconnect !== false;

    this.abortAll('MCP client disconnected.');
    this.sessionId = null;
    this.sseMessageEndpoint = null;
    this.callbacks.onSessionId?.(null);

    if (shouldTerminate) {
      await this.terminateSession(activeSessionId);
    }
  }

  abortAll(reason = 'MCP client aborted.'): void {
    const abortError = new McpTransportError(reason, { code: 'ABORTED' });

    if (this.sseStreamController && !this.sseStreamController.signal.aborted) {
      this.sseStreamController.abort(abortError);
    }
    this.sseStreamController = null;

    if (!this.lifecycleController.signal.aborted) {
      this.lifecycleController.abort(abortError);
    }

    for (const [, pending] of this.pendingSseRequests) {
      pending.reject(abortError);
    }
    this.pendingSseRequests.clear();
  }

  private shouldFallbackToSse(error: unknown): boolean {
    if (!(error instanceof McpTransportError)) {
      return false;
    }
    return error.status === 404 || error.status === 405 || error.status === 406;
  }

  private getFetchImpl(): typeof fetch {
    const impl = this.options.fetch ?? globalThis.fetch;
    if (typeof impl !== 'function') {
      throw new McpTransportError(
        'No fetch implementation available for @angular-helpers/ai/mcp.',
        { code: 'UNSUPPORTED_ENVIRONMENT' },
      );
    }
    return impl;
  }

  private async buildHeaders(
    baseHeaders: Readonly<Record<string, string>>,
  ): Promise<Record<string, string>> {
    const dynamicHeaders = this.options.getAuthHeaders
      ? await this.options.getAuthHeaders()
      : undefined;
    const token = this.options.getAccessToken ? await this.options.getAccessToken() : undefined;

    const merged: Record<string, string> = {
      ...baseHeaders,
      'MCP-Protocol-Version': this.protocolVersion,
      ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
      ...this.options.headers,
      ...dynamicHeaders,
    };

    if (typeof token === 'string' && token.trim().length > 0) {
      const hasAuthHeader = Object.keys(merged).some((k) => k.toLowerCase() === 'authorization');
      if (!hasAuthHeader) {
        merged['Authorization'] = `Bearer ${token.trim()}`;
      }
    }

    return merged;
  }

  private captureSessionId(response: Response): void {
    const headerValue = response.headers?.get('mcp-session-id');
    if (headerValue && headerValue.trim().length > 0 && headerValue !== this.sessionId) {
      this.sessionId = headerValue.trim();
      this.callbacks.onSessionId?.(this.sessionId);
    }
  }

  private async createHttpError(response: Response): Promise<McpTransportError> {
    let body = '';
    try {
      body = await response.text();
    } catch {
      body = '';
    }

    const isAuthFailure = response.status === 401 || response.status === 403;
    return new McpTransportError(
      `MCP HTTP ${response.status} ${response.statusText || 'Error'}${body ? `: ${body}` : ''}`,
      {
        code: isAuthFailure ? 'AUTH_ERROR' : 'HTTP_ERROR',
        status: response.status,
        statusText: response.statusText,
        body,
      },
    );
  }

  private async performFetch(
    url: string,
    init: RequestInit,
    signal: AbortSignal,
    isTimedOut: () => boolean,
  ): Promise<Response> {
    if (signal.aborted) {
      if (isTimedOut() || signal.reason instanceof McpTransportError) {
        throw signal.reason instanceof McpTransportError
          ? signal.reason
          : new McpTransportError('MCP request timed out.', { code: 'TIMEOUT' });
      }
      throw new McpTransportError('MCP request was aborted.', {
        code: 'ABORTED',
        cause: signal.reason,
      });
    }

    const fetchImpl = this.getFetchImpl();
    try {
      return await fetchImpl(url, {
        ...init,
        ...(this.options.credentials ? { credentials: this.options.credentials } : {}),
        signal,
      });
    } catch (error: unknown) {
      if (error instanceof McpTransportError) {
        throw error;
      }
      if (isTimedOut() || signal.reason instanceof McpTransportError) {
        throw signal.reason instanceof McpTransportError
          ? signal.reason
          : new McpTransportError('MCP request timed out.', { code: 'TIMEOUT', cause: error });
      }
      if (signal.aborted || isAbortError(error)) {
        throw new McpTransportError('MCP request was aborted.', {
          code: 'ABORTED',
          cause: error,
        });
      }
      throw new McpTransportError(
        error instanceof Error ? error.message : 'MCP network request failed.',
        { code: 'HTTP_ERROR', cause: error },
      );
    }
  }

  private async sendViaStreamableHttp(
    payload: JsonRpcRequest,
    requestOptions?: McpRequestOptions,
  ): Promise<unknown> {
    const timeoutMs = requestOptions?.timeoutMs ?? this.defaultTimeoutMs;
    const combined = createCombinedSignal(
      [this.lifecycleController.signal, requestOptions?.signal],
      timeoutMs,
    );

    try {
      const response = await this.performFetch(
        this.options.url,
        {
          method: 'POST',
          headers: await this.buildHeaders({
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          }),
          body: JSON.stringify(payload),
        },
        combined.signal,
        combined.isTimedOut,
      );

      this.captureSessionId(response);

      if (!response.ok) {
        throw await this.createHttpError(response);
      }

      if (response.status === 202 || response.status === 204) {
        return undefined;
      }

      const contentType = (response.headers?.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/event-stream')) {
        return await this.readStreamableHttpSseResponse(
          response,
          payload.id,
          combined.signal,
          combined.isTimedOut,
        );
      }

      const text = await response.text();
      if (text.trim().length === 0) {
        return undefined;
      }

      const parsed = tryParseJsonRpc(text);
      if (!parsed) {
        throw new McpTransportError('MCP server returned invalid JSON-RPC payload.', {
          code: 'PROTOCOL_ERROR',
          body: text,
        });
      }

      if (Array.isArray(parsed)) {
        const matched = parsed.find((item) => item.id === payload.id);
        if (!matched) {
          throw new McpTransportError(
            `MCP batch response did not contain matching id ${payload.id}.`,
            { code: 'PROTOCOL_ERROR', body: text },
          );
        }
        return resolveResponsePayload(matched);
      }

      return resolveResponsePayload(parsed as JsonRpcResponse);
    } finally {
      combined.dispose();
    }
  }

  private async readStreamableHttpSseResponse(
    response: Response,
    requestId: number,
    signal: AbortSignal,
    isTimedOut: () => boolean,
  ): Promise<unknown> {
    try {
      for await (const frame of parseMcpSseStream(response, signal)) {
        if (!frame.data || frame.data === '[DONE]') {
          continue;
        }
        const parsed = tryParseJsonRpc(frame.data);
        if (!parsed) {
          continue;
        }
        const messages = Array.isArray(parsed) ? parsed : [parsed];
        for (const msg of messages) {
          if (msg.id === requestId) {
            return resolveResponsePayload(msg);
          }
          if (typeof msg.method === 'string' && msg.id === undefined) {
            this.callbacks.onNotification?.(msg.method, msg.params);
          }
        }
      }
    } catch (error: unknown) {
      if (error instanceof McpRpcError || error instanceof McpTransportError) {
        throw error;
      }
      if (isTimedOut() || signal.reason instanceof McpTransportError) {
        throw signal.reason instanceof McpTransportError
          ? signal.reason
          : new McpTransportError('MCP SSE response timed out.', {
              code: 'TIMEOUT',
              cause: error,
            });
      }
      if (signal.aborted || isAbortError(error)) {
        throw new McpTransportError('MCP SSE response was aborted.', {
          code: 'ABORTED',
          cause: error,
        });
      }
      throw new McpTransportError(
        error instanceof Error ? error.message : 'MCP SSE stream failed.',
        { code: 'STREAM_CLOSED', cause: error },
      );
    }

    throw new McpTransportError(
      `MCP SSE stream closed before a response for request id ${requestId} was received.`,
      { code: 'STREAM_CLOSED' },
    );
  }

  private async openLegacySseChannel(requestOptions?: McpRequestOptions): Promise<void> {
    const streamController = new AbortController();
    this.sseStreamController = streamController;

    const timeoutMs = requestOptions?.timeoutMs ?? this.defaultTimeoutMs;
    const handshakeSignal = createCombinedSignal(
      [this.lifecycleController.signal, streamController.signal, requestOptions?.signal],
      timeoutMs,
    );

    const response = await this.performFetch(
      this.options.url,
      {
        method: 'GET',
        headers: await this.buildHeaders({
          Accept: 'text/event-stream',
        }),
      },
      handshakeSignal.signal,
      handshakeSignal.isTimedOut,
    );

    this.captureSessionId(response);

    if (!response.ok) {
      handshakeSignal.dispose();
      throw await this.createHttpError(response);
    }

    const endpointPromise = new Promise<string>((resolve, reject) => {
      let resolved = false;

      const onHandshakeAbort = (): void => {
        if (resolved) {
          return;
        }
        resolved = true;
        const err = handshakeSignal.isTimedOut()
          ? new McpTransportError('Timed out waiting for MCP SSE endpoint event.', {
              code: 'TIMEOUT',
            })
          : new McpTransportError('Aborted while waiting for MCP SSE endpoint event.', {
              code: 'ABORTED',
            });
        reject(err);
      };

      handshakeSignal.signal.addEventListener('abort', onHandshakeAbort, { once: true });

      const consumeLoop = async (): Promise<void> => {
        try {
          for await (const frame of parseMcpSseStream(response, streamController.signal)) {
            if (frame.event === 'endpoint') {
              const resolvedUrl = new URL(frame.data.trim(), this.options.url).toString();
              this.sseMessageEndpoint = resolvedUrl;
              if (!resolved) {
                resolved = true;
                handshakeSignal.signal.removeEventListener('abort', onHandshakeAbort);
                handshakeSignal.dispose();
                resolve(resolvedUrl);
              }
              continue;
            }

            if (!frame.data || frame.data === '[DONE]') {
              continue;
            }

            const parsed = tryParseJsonRpc(frame.data);
            if (!parsed) {
              continue;
            }
            const messages = Array.isArray(parsed) ? parsed : [parsed];
            for (const msg of messages) {
              if (typeof msg.id === 'number') {
                const pending = this.pendingSseRequests.get(msg.id);
                if (pending) {
                  this.pendingSseRequests.delete(msg.id);
                  if (msg.error) {
                    pending.reject(
                      new McpRpcError(msg.error.code, msg.error.message, msg.error.data),
                    );
                  } else {
                    pending.resolve(msg.result);
                  }
                }
              } else if (typeof msg.method === 'string') {
                this.callbacks.onNotification?.(msg.method, msg.params);
              }
            }
          }

          const closedErr = new McpTransportError('MCP SSE stream closed by server.', {
            code: 'STREAM_CLOSED',
          });
          if (!resolved) {
            resolved = true;
            handshakeSignal.signal.removeEventListener('abort', onHandshakeAbort);
            handshakeSignal.dispose();
            reject(closedErr);
          } else if (!streamController.signal.aborted && !this.lifecycleController.signal.aborted) {
            this.failPendingSseRequests(closedErr);
            this.callbacks.onFatalError?.(closedErr);
          }
        } catch (error: unknown) {
          if (streamController.signal.aborted || this.lifecycleController.signal.aborted) {
            return;
          }
          const transportError =
            error instanceof McpTransportError
              ? error
              : new McpTransportError(
                  error instanceof Error ? error.message : 'MCP SSE stream disconnected.',
                  { code: 'STREAM_CLOSED', cause: error },
                );
          if (!resolved) {
            resolved = true;
            handshakeSignal.signal.removeEventListener('abort', onHandshakeAbort);
            handshakeSignal.dispose();
            reject(transportError);
          } else {
            this.failPendingSseRequests(transportError);
            this.callbacks.onFatalError?.(transportError);
          }
        }
      };

      void consumeLoop();
    });

    await endpointPromise;
  }

  private failPendingSseRequests(error: Error): void {
    for (const [, pending] of this.pendingSseRequests) {
      pending.reject(error);
    }
    this.pendingSseRequests.clear();
  }

  private async sendViaLegacySse(
    payload: JsonRpcRequest,
    requestOptions?: McpRequestOptions,
  ): Promise<unknown> {
    if (!this.sseMessageEndpoint) {
      throw new McpTransportError('MCP SSE transport is not connected to a message endpoint.', {
        code: 'NOT_CONNECTED',
      });
    }

    const timeoutMs = requestOptions?.timeoutMs ?? this.defaultTimeoutMs;
    const combined = createCombinedSignal(
      [this.lifecycleController.signal, requestOptions?.signal],
      timeoutMs,
    );

    const responsePromise = new Promise<unknown>((resolve, reject) => {
      const onAbort = (): void => {
        this.pendingSseRequests.delete(payload.id);
        reject(
          combined.isTimedOut()
            ? new McpTransportError(`MCP request timed out after ${timeoutMs}ms.`, {
                code: 'TIMEOUT',
              })
            : new McpTransportError('MCP request was aborted.', {
                code: 'ABORTED',
                cause: combined.signal.reason,
              }),
        );
      };

      if (combined.signal.aborted) {
        onAbort();
        return;
      }

      combined.signal.addEventListener('abort', onAbort, { once: true });
      this.pendingSseRequests.set(payload.id, {
        resolve: (value) => {
          combined.signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        reject: (err) => {
          combined.signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      });
    });
    // Prevent unhandled rejection if abort or performFetch fails before awaiting responsePromise
    responsePromise.catch(() => {});

    try {
      const response = await this.performFetch(
        this.sseMessageEndpoint,
        {
          method: 'POST',
          headers: await this.buildHeaders({
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          }),
          body: JSON.stringify(payload),
        },
        combined.signal,
        combined.isTimedOut,
      );

      this.captureSessionId(response);

      if (!response.ok) {
        this.pendingSseRequests.delete(payload.id);
        throw await this.createHttpError(response);
      }

      // Some SSE servers return a direct JSON-RPC response on HTTP 200 instead of 202 Accepted
      if (response.status === 200) {
        const contentType = (response.headers?.get('content-type') ?? '').toLowerCase();
        if (contentType.includes('application/json')) {
          const text = await response.text();
          const parsed = text.trim().length > 0 ? tryParseJsonRpc(text) : null;
          if (parsed && !Array.isArray(parsed) && (parsed as JsonRpcResponse).id === payload.id) {
            this.pendingSseRequests.delete(payload.id);
            return resolveResponsePayload(parsed as JsonRpcResponse);
          }
        }
      }

      return await responsePromise;
    } catch (error: unknown) {
      this.pendingSseRequests.delete(payload.id);
      throw error;
    } finally {
      combined.dispose();
    }
  }

  private async terminateSession(sessionId: string): Promise<void> {
    try {
      const fetchImpl = this.options.fetch ?? globalThis.fetch;
      if (typeof fetchImpl !== 'function') {
        return;
      }
      const headers = await this.buildHeaders({ 'Mcp-Session-Id': sessionId });
      await fetchImpl(this.options.url, {
        method: 'DELETE',
        headers,
        ...(this.options.credentials ? { credentials: this.options.credentials } : {}),
      });
    } catch {
      // Best-effort session termination; ignore network or 405 errors on disconnect.
    }
  }
}
