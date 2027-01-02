import type { WebSocketState } from '@angular-helpers/core/utils';

export type SseState = 'idle' | 'connecting' | 'open' | 'closed';

export type SseTransport = 'auto' | 'event-source' | 'fetch';

export type SseRequestBody =
  | string
  | ArrayBuffer
  | ArrayBufferView
  | Blob
  | Record<string, unknown>
  | null;

export interface ConnectWebSocketCommand {
  readonly type: 'connect-ws';
  readonly connectionId: string;
  readonly url: string;
  readonly protocols?: string | string[];
  readonly reconnectInterval?: number;
  readonly maxReconnectAttempts?: number;
  readonly maxReconnectDelay?: number;
  readonly heartbeatInterval?: number;
  readonly heartbeatMessage?: unknown;
}

export interface SendWebSocketCommand {
  readonly type: 'send-ws';
  readonly connectionId: string;
  readonly data: string;
}

export interface CloseWebSocketCommand {
  readonly type: 'close-ws';
  readonly connectionId: string;
}

export interface ConnectSseCommand {
  readonly type: 'connect-sse';
  readonly connectionId: string;
  readonly url: string;
  readonly withCredentials?: boolean;
  readonly events?: string[];
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: SseRequestBody;
  readonly transport?: SseTransport;
  readonly parseJson?: boolean;
  readonly reconnectInterval?: number;
  readonly maxReconnectAttempts?: number;
  readonly maxReconnectDelay?: number;
}

export interface CloseSseCommand {
  readonly type: 'close-sse';
  readonly connectionId: string;
}

export type RealtimeWorkerCommand =
  | ConnectWebSocketCommand
  | SendWebSocketCommand
  | CloseWebSocketCommand
  | ConnectSseCommand
  | CloseSseCommand;

export interface WebSocketStatusResponse {
  readonly type: 'ws-status';
  readonly connectionId: string;
  readonly state?: WebSocketState;
  readonly error?: string | null;
  readonly reconnectAttempts?: number;
}

export interface WebSocketMessageResponse {
  readonly type: 'ws-message';
  readonly connectionId: string;
  readonly data: unknown;
}

export interface SseStatusResponse {
  readonly type: 'sse-status';
  readonly connectionId: string;
  readonly state: SseState;
  readonly error: string | null;
}

export interface SseMessageResponse {
  readonly type: 'sse-message';
  readonly connectionId: string;
  readonly id: string | null;
  readonly event: string;
  readonly data: unknown;
  readonly lastEventId: string | null;
  readonly parsed?: boolean;
}

export type RealtimeWorkerResponse =
  | WebSocketStatusResponse
  | WebSocketMessageResponse
  | SseStatusResponse
  | SseMessageResponse;

export interface RealtimeMessageTarget {
  addEventListener?(type: string, listener: EventListenerOrEventListenerObject): void;
  postMessage?(message: unknown): void;
  start?(): void;
}

export interface RealtimeSharedWorkerGlobalScope {
  onconnect: ((event: MessageEvent) => void) | null;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
}

export type RealtimeWorkerGlobalScope = RealtimeMessageTarget | RealtimeSharedWorkerGlobalScope;

export function isRealtimeWorkerCommand(value: unknown): value is RealtimeWorkerCommand {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record['type'] === 'string' && typeof record['connectionId'] === 'string';
}

export function isRealtimeWorkerResponse(value: unknown): value is RealtimeWorkerResponse {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record['type'] === 'string' && typeof record['connectionId'] === 'string';
}

export function parseSsePayload(raw: unknown, parseJson: boolean): unknown {
  if (!parseJson || typeof raw !== 'string') {
    return raw;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}
