import {
  WebSocketHeartbeatScheduler,
  WebSocketReconnectController,
} from '@angular-helpers/core/utils';

/**
 * Worker-side message handler that attaches listeners to manage WebSocket and SSE connections.
 * Call this inside your web worker file.
 *
 * @param globalScope The worker global scope (defaults to `self`).
 */
export function attachRealtimeWorker(
  globalScope: any = typeof self !== 'undefined' ? self : {},
): void {
  const wsConnections = new Map<string, WebSocket>();
  const sseConnections = new Map<string, EventSource>();

  const wsCleanups = new Map<string, () => void>();

  globalScope.addEventListener('message', (event: MessageEvent) => {
    const msg = event.data;
    if (!msg || !msg.type || !msg.connectionId) return;

    const { type, connectionId } = msg;

    if (type === 'connect-ws') {
      connectWebSocket(msg);
    } else if (type === 'send-ws') {
      const socket = wsConnections.get(connectionId);
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(msg.data);
      }
    } else if (type === 'close-ws') {
      closeWebSocket(connectionId);
    } else if (type === 'connect-sse') {
      connectSse(msg);
    } else if (type === 'close-sse') {
      closeSse(connectionId);
    }
  });

  function postToMain(payload: any) {
    if (typeof globalScope.postMessage === 'function') {
      globalScope.postMessage(payload);
    }
  }

  function connectWebSocket(config: any) {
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

    function openSocket() {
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
      } catch (error: any) {
        postToMain({
          type: 'ws-status',
          connectionId,
          state: 'closed',
          error: error.message || 'WebSocket open failed',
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

  function closeWebSocket(connectionId: string) {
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

  function connectSse(config: any) {
    const { connectionId, url, withCredentials, events } = config;
    postToMain({ type: 'sse-status', connectionId, state: 'connecting', error: null });

    try {
      const sse = new EventSource(url, { withCredentials });
      sseConnections.set(connectionId, sse);

      sse.onopen = () => {
        postToMain({ type: 'sse-status', connectionId, state: 'open', error: null });
      };

      sse.onerror = () => {
        const closedState =
          typeof EventSource !== 'undefined' && typeof EventSource.CLOSED === 'number'
            ? EventSource.CLOSED
            : 2;

        if (sse.readyState === closedState) {
          if (sseConnections.get(connectionId) === sse) {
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
          data: e.data,
          lastEventId: e.lastEventId || null,
        });
      };

      if (events && Array.isArray(events)) {
        for (const eventName of events) {
          sse.addEventListener(eventName, (e: any) => {
            postToMain({
              type: 'sse-message',
              connectionId,
              id: e.lastEventId || null,
              event: eventName,
              data: e.data,
              lastEventId: e.lastEventId || null,
            });
          });
        }
      }
    } catch (error: any) {
      postToMain({
        type: 'sse-status',
        connectionId,
        state: 'closed',
        error: error.message || 'EventSource open failed',
      });
    }
  }

  function closeSse(connectionId: string) {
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
}
