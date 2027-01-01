import {
  WebSocketHeartbeatScheduler,
  WebSocketReconnectController,
} from '@angular-helpers/core/utils';
import {
  isRealtimeWorkerCommand,
  parseSsePayload,
  type ConnectSseCommand,
  type ConnectWebSocketCommand,
  type RealtimeMessageTarget,
  type RealtimeSharedWorkerGlobalScope,
  type RealtimeWorkerGlobalScope,
  type RealtimeWorkerResponse,
} from './realtime-protocol';
import { connectFetchSse, type FetchSseConnectionHandle } from './sse-fetch-transport';

interface SseConnectionHandle {
  close(): void;
}

function isSharedWorkerScope(
  scope: RealtimeWorkerGlobalScope,
): scope is RealtimeSharedWorkerGlobalScope {
  return 'onconnect' in scope;
}

function shouldUseFetchTransport(config: ConnectSseCommand): boolean {
  if (config.transport === 'fetch') return true;
  if (config.transport === 'event-source') return false;

  const method = config.method?.toUpperCase();
  const hasNonGetMethod = Boolean(method && method !== 'GET');
  const hasHeaders = Boolean(config.headers && Object.keys(config.headers).length > 0);
  const hasBody = config.body !== undefined && config.body !== null;

  return hasNonGetMethod || hasHeaders || hasBody;
}

function attachRealtimeChannel(target: RealtimeMessageTarget): void {
  const wsConnections = new Map<string, WebSocket>();
  const sseConnections = new Map<string, SseConnectionHandle>();
  const wsCleanups = new Map<string, () => void>();

  function postToMain(payload: RealtimeWorkerResponse): void {
    if (typeof target.postMessage === 'function') {
      target.postMessage(payload);
    }
  }

  function connectWebSocket(config: ConnectWebSocketCommand): void {
    const {
      connectionId,
      url,
      protocols,
      reconnectInterval = 0,
      maxReconnectAttempts = 0,
      maxReconnectDelay = 30000,
      heartbeatInterval,
      heartbeatMessage,
    } = config;

    let disposed = false;

    const reconnectController = new WebSocketReconnectController({
      reconnectInterval,
      maxReconnectAttempts,
      maxReconnectDelay,
      onAttempt: (reconnectAttempts) => {
        postToMain({
          type: 'ws-status',
          connectionId,
          state: 'reconnecting',
          reconnectAttempts,
        });
      },
      onReconnect: () => openSocket(),
      onMaxAttemptsReached: (error) => {
        postToMain({
          type: 'ws-status',
          connectionId,
          state: 'closed',
          error,
        });
      },
    });

    const heartbeat = new WebSocketHeartbeatScheduler({
      interval: heartbeatInterval,
      message: heartbeatMessage,
      onSend: (message) => {
        const socket = wsConnections.get(connectionId);
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(
            typeof message === 'string'
              ? message
              : JSON.stringify({ type: 'heartbeat', data: message }),
          );
        }
      },
    });

    function openSocket(): void {
      if (disposed) return;
      postToMain({ type: 'ws-status', connectionId, state: 'connecting', error: null });

      try {
        const socket = new WebSocket(url, protocols || undefined);
        wsConnections.set(connectionId, socket);

        socket.onopen = () => {
          reconnectController.reset();
          postToMain({
            type: 'ws-status',
            connectionId,
            state: 'open',
            error: null,
            reconnectAttempts: 0,
          });
          heartbeat.start();
        };

        socket.onclose = (e) => {
          heartbeat.stop();
          if (disposed) return;
          postToMain({
            type: 'ws-status',
            connectionId,
            state: 'closed',
            error: e.wasClean ? null : `closed: ${e.code} ${e.reason}`,
          });
          if (!e.wasClean) {
            reconnectController.schedule();
          }
        };

        socket.onerror = () => {
          postToMain({ type: 'ws-status', connectionId, error: 'WebSocket connection error' });
        };

        socket.onmessage = (e) => {
          postToMain({ type: 'ws-message', connectionId, data: e.data });
        };
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'WebSocket open failed';
        postToMain({
          type: 'ws-status',
          connectionId,
          state: 'closed',
          error: message || 'WebSocket open failed',
        });
        reconnectController.schedule();
      }
    }

    openSocket();

    wsCleanups.set(connectionId, () => {
      disposed = true;
      reconnectController.dispose();
      heartbeat.dispose();
    });
  }

  function closeWebSocket(connectionId: string): void {
    const cleanup = wsCleanups.get(connectionId);
    if (typeof cleanup === 'function') {
      cleanup();
      wsCleanups.delete(connectionId);
    }

    const socket = wsConnections.get(connectionId);
    if (socket) {
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      wsConnections.delete(connectionId);
    }
  }

  function connectNativeEventSource(config: ConnectSseCommand): void {
    const { connectionId, url, withCredentials, events, parseJson = true } = config;

    try {
      const sse = new EventSource(url, { withCredentials });
      const handle: SseConnectionHandle = {
        close: () => {
          sse.close();
        },
      };
      sseConnections.set(connectionId, handle);

      sse.onopen = () => {
        postToMain({ type: 'sse-status', connectionId, state: 'open', error: null });
      };

      sse.onerror = () => {
        const closedState =
          typeof EventSource !== 'undefined' && typeof EventSource.CLOSED === 'number'
            ? EventSource.CLOSED
            : 2;

        if (sse.readyState === closedState) {
          if (sseConnections.get(connectionId) === handle) {
            sseConnections.delete(connectionId);
          }
          postToMain({
            type: 'sse-status',
            connectionId,
            state: 'closed',
            error: 'EventSource connection closed due to error',
          });
          return;
        }

        postToMain({
          type: 'sse-status',
          connectionId,
          state: 'connecting',
          error: 'EventSource connection error, reconnecting...',
        });
      };

      sse.onmessage = (e) => {
        postToMain({
          type: 'sse-message',
          connectionId,
          id: e.lastEventId || null,
          event: e.type || 'message',
          data: parseSsePayload(e.data, parseJson),
          lastEventId: e.lastEventId || null,
          parsed: true,
        });
      };

      if (events && Array.isArray(events)) {
        for (const eventName of events) {
          sse.addEventListener(eventName, (event) => {
            const msgEvent = event as MessageEvent;
            postToMain({
              type: 'sse-message',
              connectionId,
              id: msgEvent.lastEventId || null,
              event: eventName,
              data: parseSsePayload(msgEvent.data, parseJson),
              lastEventId: msgEvent.lastEventId || null,
              parsed: true,
            });
          });
        }
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'EventSource open failed';
      postToMain({
        type: 'sse-status',
        connectionId,
        state: 'closed',
        error: message || 'EventSource open failed',
      });
    }
  }

  function connectSse(config: ConnectSseCommand): void {
    const { connectionId } = config;
    postToMain({ type: 'sse-status', connectionId, state: 'connecting', error: null });

    if (shouldUseFetchTransport(config)) {
      let handle: FetchSseConnectionHandle | null = null;
      handle = connectFetchSse(config, {
        onStatus: (status) => postToMain(status),
        onMessage: (message) => postToMain(message),
        onTerminalClose: () => {
          if (handle && sseConnections.get(connectionId) === handle) {
            sseConnections.delete(connectionId);
          }
        },
      });
      sseConnections.set(connectionId, handle);
      return;
    }

    connectNativeEventSource(config);
  }

  function closeSse(connectionId: string): void {
    const sse = sseConnections.get(connectionId);
    if (sse) {
      try {
        sse.close();
      } catch {
        /* ignore */
      }
      sseConnections.delete(connectionId);
    }
    postToMain({ type: 'sse-status', connectionId, state: 'closed', error: null });
  }

  target.addEventListener?.('message', ((event: MessageEvent) => {
    const msg = event.data;
    if (!isRealtimeWorkerCommand(msg)) return;

    switch (msg.type) {
      case 'connect-ws':
        connectWebSocket(msg);
        break;
      case 'send-ws': {
        const socket = wsConnections.get(msg.connectionId);
        if (socket && socket.readyState === WebSocket.OPEN) {
          socket.send(msg.data);
        }
        break;
      }
      case 'close-ws':
        closeWebSocket(msg.connectionId);
        break;
      case 'connect-sse':
        connectSse(msg);
        break;
      case 'close-sse':
        closeSse(msg.connectionId);
        break;
    }
  }) as EventListener);
}

/**
 * Worker-side message handler that attaches listeners to manage WebSocket and SSE connections.
 * Supports both Dedicated Workers (`self.onmessage`) and Shared Workers (`'onconnect' in globalScope`)
 * with isolated per-port connection state.
 * Call this inside your web worker file.
 *
 * @param globalScope The worker global scope (defaults to `self`).
 */
export function attachRealtimeWorker(
  globalScope: RealtimeWorkerGlobalScope = typeof self !== 'undefined'
    ? (self as unknown as RealtimeWorkerGlobalScope)
    : {},
): void {
  if (isSharedWorkerScope(globalScope)) {
    globalScope.addEventListener('connect', ((event: MessageEvent) => {
      const port = event.ports?.[0];
      if (!port) return;

      attachRealtimeChannel(port);
      if (typeof port.start === 'function') {
        port.start();
      }
    }) as EventListener);
    return;
  }

  attachRealtimeChannel(globalScope);
}

export type { RealtimeWorkerGlobalScope };
