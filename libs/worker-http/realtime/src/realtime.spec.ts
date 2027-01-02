import '@angular/compiler';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { WorkerWebSocketClient } from './websocket-client';
import { WorkerSseClient } from './sse-client';
import { attachRealtimeWorker } from './worker-handler';

// Mock Worker implementation
class MockWorker implements Writable {
  listeners: Array<(e: MessageEvent) => void> = [];
  postedMessages: any[] = [];

  addEventListener(type: string, listener: any) {
    if (type === 'message') {
      this.listeners.push(listener);
    }
  }

  removeEventListener(type: string, listener: any) {
    if (type === 'message') {
      const idx = this.listeners.indexOf(listener);
      if (idx !== -1) {
        this.listeners.splice(idx, 1);
      }
    }
  }

  postMessage(message: any) {
    this.postedMessages.push(message);
  }

  // Helper to trigger message event from worker to client
  triggerMessage(data: any) {
    for (const listener of this.listeners) {
      listener({ data } as MessageEvent);
    }
  }
}

// Mock MessagePort implementation (queues messages until start() is called)
class MockMessagePort {
  listeners: Array<(e: MessageEvent) => void> = [];
  postedMessages: any[] = [];
  queuedMessages: any[] = [];
  callOrder: string[] = [];
  started = false;
  startSpy = vi.fn();

  start() {
    this.callOrder.push('start');
    this.startSpy();
    this.started = true;
    while (this.queuedMessages.length > 0) {
      const data = this.queuedMessages.shift();
      for (const listener of this.listeners) {
        listener({ data } as MessageEvent);
      }
    }
  }

  addEventListener(type: string, listener: any) {
    if (type === 'message') {
      this.callOrder.push('addEventListener');
      this.listeners.push(listener);
    }
  }

  removeEventListener(type: string, listener: any) {
    if (type === 'message') {
      const idx = this.listeners.indexOf(listener);
      if (idx !== -1) {
        this.listeners.splice(idx, 1);
      }
    }
  }

  postMessage(message: any) {
    this.callOrder.push('postMessage');
    this.postedMessages.push(message);
  }

  triggerMessage(data: any) {
    if (!this.started) {
      this.queuedMessages.push(data);
      return;
    }
    for (const listener of this.listeners) {
      listener({ data } as MessageEvent);
    }
  }
}

// Mock WebSocket class
class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  static instances: MockWebSocket[] = [];

  readyState = 0; // CONNECTING
  url: string;
  protocols?: string | string[];

  onopen: (() => void) | null = null;
  onclose: ((e: any) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: any) => void) | null = null;

  sendSpy = vi.fn();
  closeSpy = vi.fn();

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sendSpy(data);
  }

  close() {
    this.readyState = 3; // CLOSED
    this.closeSpy();
    if (this.onclose) {
      this.onclose({ wasClean: true, code: 1000, reason: '' });
    }
  }

  triggerOpen() {
    this.readyState = 1; // OPEN
    if (this.onopen) this.onopen();
  }

  triggerClose(wasClean: boolean, code: number, reason: string) {
    this.readyState = 3; // CLOSED
    if (this.onclose) {
      this.onclose({ wasClean, code, reason });
    }
  }

  triggerMessage(data: string) {
    if (this.onmessage) {
      this.onmessage({ data } as MessageEvent);
    }
  }
}

// Mock EventSource class
class MockEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;

  static instances: MockEventSource[] = [];

  readyState = MockEventSource.CONNECTING;
  url: string;
  config?: any;

  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: any) => void) | null = null;

  listeners = new Map<string, Array<(e: any) => void>>();
  closeSpy = vi.fn();

  constructor(url: string, config?: any) {
    this.url = url;
    this.config = config;
    MockEventSource.instances.push(this);
  }

  addEventListener(event: string, cb: (e: any) => void) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event)!.push(cb);
  }

  close() {
    this.readyState = MockEventSource.CLOSED;
    this.closeSpy();
  }

  triggerOpen() {
    this.readyState = MockEventSource.OPEN;
    if (this.onopen) this.onopen();
  }

  triggerError(readyState = MockEventSource.CONNECTING) {
    this.readyState = readyState;
    if (this.onerror) this.onerror();
  }

  triggerMessage(data: string, lastEventId = '', type = 'message') {
    const event = { data, lastEventId, type };
    if (type === 'message' && this.onmessage) {
      this.onmessage(event as MessageEvent);
    } else {
      const list = this.listeners.get(type);
      if (list) {
        for (const cb of list) {
          cb(event);
        }
      }
    }
  }
}

describe('Worker Realtime module', () => {
  let originalWebSocket: any;
  let originalEventSource: any;

  beforeEach(() => {
    vi.useFakeTimers();
    originalWebSocket = globalThis.WebSocket;
    originalEventSource = globalThis.EventSource;

    MockWebSocket.instances = [];
    MockEventSource.instances = [];

    globalThis.WebSocket = MockWebSocket as any;
    globalThis.EventSource = MockEventSource as any;
  });

  afterEach(() => {
    globalThis.WebSocket = originalWebSocket;
    globalThis.EventSource = originalEventSource;
    vi.useRealTimers();
  });

  describe('WorkerWebSocketClient', () => {
    it('should connect to WebSocket in worker', () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
        protocols: 'chat',
      });

      expect(worker.postedMessages.length).toBe(1);
      const connMsg = worker.postedMessages[0];
      expect(connMsg.type).toBe('connect-ws');
      expect(connMsg.url).toBe('wss://echo.websocket.org');
      expect(connMsg.protocols).toBe('chat');

      // Emulate worker status message
      const connId = connMsg.connectionId;
      worker.triggerMessage({
        type: 'ws-status',
        connectionId: connId,
        state: 'open',
        error: null,
      });

      expect(client.status().state).toBe('open');
      client.close();
    });

    it('should send messages to worker', () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });

      const messagePayload = { type: 'test', data: 'hello' };
      client.send(messagePayload);

      expect(worker.postedMessages.length).toBe(2);
      expect(worker.postedMessages[1].type).toBe('send-ws');
      const data = JSON.parse(worker.postedMessages[1].data);
      expect(data.data).toBe('hello');
      client.close();
    });

    it('should handle request-response correlation', async () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });

      const responsePromise = client.request('greeting', { name: 'Alice' });

      // Emulate worker send
      expect(worker.postedMessages.length).toBe(2);
      const sendMsg = worker.postedMessages[1];
      expect(sendMsg.type).toBe('send-ws');
      const sentData = JSON.parse(sendMsg.data);
      expect(sentData.type).toBe('greeting');

      const correlationId = sentData.correlationId;
      expect(correlationId).toBeDefined();

      // Trigger message back from worker
      const responseData = { greeting: 'Hello Alice' };
      worker.triggerMessage({
        type: 'ws-message',
        connectionId: sendMsg.connectionId,
        data: JSON.stringify({
          correlationId,
          type: 'greeting-response',
          data: responseData,
        }),
      });

      const result = await responsePromise;
      expect(result).toEqual(responseData);
      client.close();
    });

    it('should timeout request if no response received', async () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });

      const requestPromise = client.request('greeting', { name: 'Alice' }, { timeout: 1000 });

      vi.advanceTimersByTime(1000);

      await expect(requestPromise).rejects.toThrow('timeout');
      client.close();
    });

    it('should throw error when calling send/sendRaw after closing', () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });
      client.close();
      expect(() => client.send({ type: 'test', data: 'hello' })).toThrow();
      expect(() => client.sendRaw('raw-data')).toThrow();
    });

    it('should support sendRaw method', () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });
      client.sendRaw('raw-test');
      expect(worker.postedMessages.length).toBe(2);
      expect(worker.postedMessages[1].data).toBe('raw-test');
      client.close();
    });

    it('should clean up with DestroyRef', () => {
      const worker = new MockWorker();
      let destroyCb: (() => void) | null = null;
      const destroyRefMock = {
        onDestroy: (cb: () => void) => {
          destroyCb = cb;
        },
      } as any;

      const client = new WorkerWebSocketClient(
        worker as any,
        {
          url: 'wss://echo.websocket.org',
        },
        destroyRefMock,
      );

      expect(destroyCb).toBeTypeOf('function');
      destroyCb!(); // trigger destroy
      expect(client.status().state).toBe('closed');
    });

    it('should fallback to generateId when crypto.randomUUID is not available', () => {
      const originalUUID = globalThis.crypto.randomUUID;
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: undefined,
        writable: true,
        configurable: true,
      });

      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });

      expect(worker.postedMessages[0].connectionId).toBeDefined();
      client.close();

      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: originalUUID,
        writable: true,
        configurable: true,
      });
    });

    it('should support messagesByType observable', () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });

      const messages: any[] = [];
      client.messagesByType('greeting').subscribe((msg) => messages.push(msg.data));

      const connMsg = worker.postedMessages[0];
      worker.triggerMessage({
        type: 'ws-message',
        connectionId: connMsg.connectionId,
        data: '{"type":"greeting","data":"hello"}',
      });

      worker.triggerMessage({
        type: 'ws-message',
        connectionId: connMsg.connectionId,
        data: '{"type":"other","data":"ignored"}',
      });

      expect(messages).toEqual(['hello']);
      client.close();
    });

    it('should handle raw messages in handleIncoming when JSON parsing fails', () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });

      const messages: any[] = [];
      client.messages$.subscribe((msg) => messages.push(msg));

      const connMsg = worker.postedMessages[0];
      worker.triggerMessage({
        type: 'ws-message',
        connectionId: connMsg.connectionId,
        data: 'plain-text-raw',
      });

      expect(messages.length).toBe(1);
      expect(messages[0].type).toBe('raw');
      expect(messages[0].data).toBe('plain-text-raw');
      client.close();
    });

    it('should reject pending requests if send fails (e.g. client is closed)', async () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });
      client.close(); // dispose the client

      const reqPromise = client.request('test-type', { data: 123 });
      await expect(reqPromise).rejects.toThrow('WebSocket client is closed');
    });

    it('should reject all pending requests on close', async () => {
      const worker = new MockWorker();
      const client = new WorkerWebSocketClient(worker as any, {
        url: 'wss://echo.websocket.org',
      });

      const reqPromise = client.request('test-type', { data: 123 });
      client.close(); // should trigger rejectAllPending

      await expect(reqPromise).rejects.toThrow('WebSocket closed');
    });

    it('should start MessagePort once after attaching listener and deliver incoming messages', () => {
      const port = new MockMessagePort();
      const client = new WorkerWebSocketClient(port as unknown as MessagePort, {
        url: 'wss://echo.websocket.org',
      });

      expect(port.startSpy).toHaveBeenCalledTimes(1);
      expect(port.callOrder).toEqual(['addEventListener', 'start', 'postMessage']);

      const connId = port.postedMessages[0].connectionId;
      const received: unknown[] = [];
      client.messages$.subscribe((msg) => received.push(msg));

      port.triggerMessage({
        type: 'ws-status',
        connectionId: connId,
        state: 'open',
        error: null,
      });
      port.triggerMessage({
        type: 'ws-message',
        connectionId: connId,
        data: JSON.stringify({ type: 'chat', data: 'from-port' }),
      });

      expect(client.status().state).toBe('open');
      expect(received).toEqual([{ type: 'chat', data: 'from-port' }]);
      client.close();
    });
  });

  describe('WorkerSseClient', () => {
    it('should connect to SSE in worker and receive events', () => {
      const worker = new MockWorker();
      const client = new WorkerSseClient(worker as any, {
        url: 'https://api.eventsource.org',
        events: ['custom-event'],
      });

      expect(worker.postedMessages.length).toBe(1);
      const sseMsg = worker.postedMessages[0];
      expect(sseMsg.type).toBe('connect-sse');
      expect(sseMsg.url).toBe('https://api.eventsource.org');
      expect(sseMsg.events).toEqual(['custom-event']);

      const connId = sseMsg.connectionId;
      worker.triggerMessage({
        type: 'sse-status',
        connectionId: connId,
        state: 'open',
        error: null,
      });

      expect(client.status().state).toBe('open');

      const events: any[] = [];
      client.events$.subscribe((e) => events.push(e));

      // Trigger sse message
      worker.triggerMessage({
        type: 'sse-message',
        connectionId: connId,
        data: '{"count": 1}',
        event: 'message',
        id: 'id-1',
      });

      expect(events.length).toBe(1);
      expect(events[0].data).toEqual({ count: 1 });
      expect(events[0].id).toBe('id-1');
      client.close();
    });

    it('should handle non-JSON data in parseData and fallback ID generation', () => {
      const originalUUID = globalThis.crypto.randomUUID;
      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: undefined,
        writable: true,
        configurable: true,
      });

      const worker = new MockWorker();
      const client = new WorkerSseClient(worker as any, {
        url: 'https://api.eventsource.org',
      });

      const events: any[] = [];
      client.events$.subscribe((e) => events.push(e));

      const sseMsg = worker.postedMessages[0];
      worker.triggerMessage({
        type: 'sse-message',
        connectionId: sseMsg.connectionId,
        data: 'plain-text',
      });

      worker.triggerMessage({
        type: 'sse-message',
        connectionId: sseMsg.connectionId,
        data: 1234, // non-string
      });

      expect(events.length).toBe(2);
      expect(events[0].data).toBe('plain-text');
      expect(events[1].data).toBe(1234);
      client.close();

      Object.defineProperty(globalThis.crypto, 'randomUUID', {
        value: originalUUID,
        writable: true,
        configurable: true,
      });
    });

    it('should clean up with DestroyRef', () => {
      const worker = new MockWorker();
      let destroyCb: (() => void) | null = null;
      const destroyRefMock = {
        onDestroy: (cb: () => void) => {
          destroyCb = cb;
        },
      } as any;

      const client = new WorkerSseClient(
        worker as any,
        {
          url: 'https://api.eventsource.org',
        },
        destroyRefMock,
      );

      expect(destroyCb).toBeTypeOf('function');
      destroyCb!();
      expect(client.status().state).toBe('closed');
    });

    it('should ignore messages with incorrect connectionId or null/undefined messages', () => {
      const worker = new MockWorker();
      const client = new WorkerSseClient(worker as any, {
        url: 'https://api.eventsource.org',
      });

      const events: any[] = [];
      client.events$.subscribe((e) => events.push(e));

      // Trigger message with wrong connection ID
      worker.triggerMessage({
        type: 'sse-message',
        connectionId: 'wrong-id',
        data: 'ignored-data',
      });

      // Trigger null message
      worker.triggerMessage(null);

      // Trigger undefined message
      worker.triggerMessage(undefined);

      expect(events.length).toBe(0);
      client.close();
    });

    it('should ignore unknown message types', () => {
      const worker = new MockWorker();
      const client = new WorkerSseClient(worker as any, {
        url: 'https://api.eventsource.org',
      });

      const sseMsg = worker.postedMessages[0];
      const connectionId = sseMsg.connectionId;

      const events: any[] = [];
      client.events$.subscribe((e) => events.push(e));

      worker.triggerMessage({
        type: 'unknown-sse-type',
        connectionId,
        data: 'ignored-data',
      });

      expect(events.length).toBe(0);
      client.close();
    });

    it('should do nothing on subsequent close calls', () => {
      const worker = new MockWorker();
      const client = new WorkerSseClient(worker as any, {
        url: 'https://api.eventsource.org',
      });

      const initialCount = worker.postedMessages.length;
      client.close();
      expect(worker.postedMessages.length).toBe(initialCount + 1);

      // Call close again
      client.close();
      expect(worker.postedMessages.length).toBe(initialCount + 1); // Should not post message again
    });

    it('should start MessagePort once after attaching listener and deliver incoming events', () => {
      const port = new MockMessagePort();
      const client = new WorkerSseClient(port as unknown as MessagePort, {
        url: 'https://api.eventsource.org',
      });

      expect(port.startSpy).toHaveBeenCalledTimes(1);
      expect(port.callOrder).toEqual(['addEventListener', 'start', 'postMessage']);

      const connId = port.postedMessages[0].connectionId;
      const received: unknown[] = [];
      client.events$.subscribe((msg) => received.push(msg.data));

      port.triggerMessage({
        type: 'sse-status',
        connectionId: connId,
        state: 'open',
        error: null,
      });
      port.triggerMessage({
        type: 'sse-message',
        connectionId: connId,
        data: '{"ok":true}',
        event: 'message',
        id: '1',
      });

      expect(client.status().state).toBe('open');
      expect(received).toEqual([{ ok: true }]);
      client.close();
    });
  });

  describe('attachRealtimeWorker', () => {
    it('should manage WebSocket native connection', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      // Trigger connect message
      const connectionId = 'ws-test-1';
      workerScope.triggerMessage({
        type: 'connect-ws',
        connectionId,
        url: 'wss://echo.org',
      });

      expect(MockWebSocket.instances.length).toBe(1);
      const socketInstance = MockWebSocket.instances[0];
      expect(socketInstance.url).toBe('wss://echo.org');

      // Emulate WebSocket open
      socketInstance.triggerOpen();

      const stateOpenMsg = workerScope.postedMessages.find(
        (m: any) => m.type === 'ws-status' && m.state === 'open',
      );
      expect(stateOpenMsg).toBeDefined();

      // Trigger message from native socket
      socketInstance.triggerMessage('{"ping":true}');
      const wsMessageMsg = workerScope.postedMessages.find(
        (m: any) => m.type === 'ws-message' && m.data === '{"ping":true}',
      );
      expect(wsMessageMsg).toBeDefined();

      // Send message to worker
      workerScope.triggerMessage({
        type: 'send-ws',
        connectionId,
        data: '{"hello":"worker"}',
      });
      expect(socketInstance.sendSpy).toHaveBeenCalledWith('{"hello":"worker"}');

      // Close WebSocket from client
      workerScope.triggerMessage({
        type: 'close-ws',
        connectionId,
      });
      expect(socketInstance.closeSpy).toHaveBeenCalled();
    });

    it('should auto-reconnect WebSocket connection on unclean close', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'ws-reconnect-1';
      workerScope.triggerMessage({
        type: 'connect-ws',
        connectionId,
        url: 'wss://echo.org',
        reconnectInterval: 100,
        maxReconnectAttempts: 3,
      });

      const socketInstance = MockWebSocket.instances[0];
      socketInstance.triggerOpen();

      // Unclean close
      socketInstance.triggerClose(false, 1006, 'Abnormal Closure');

      const reconnectingMsg = workerScope.postedMessages.find(
        (m: any) => m.type === 'ws-status' && m.state === 'reconnecting',
      );
      expect(reconnectingMsg).toBeDefined();
      expect(reconnectingMsg.reconnectAttempts).toBe(1);

      // Advance timers to trigger reconnect constructor
      vi.advanceTimersByTime(100);
      expect(MockWebSocket.instances.length).toBe(2);
    });

    it('should manage EventSource native connection', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'sse-test-1';
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId,
        url: 'https://api.org',
        events: ['custom-action'],
      });

      expect(MockEventSource.instances.length).toBe(1);
      const sseInstance = MockEventSource.instances[0];
      expect(sseInstance.url).toBe('https://api.org');

      sseInstance.triggerOpen();
      const openMsg = workerScope.postedMessages.find(
        (m: any) => m.type === 'sse-status' && m.state === 'open',
      );
      expect(openMsg).toBeDefined();

      // Trigger message
      sseInstance.triggerMessage('message-data', '123', 'custom-action');
      const messageMsg = workerScope.postedMessages.find(
        (m: any) => m.type === 'sse-message' && m.data === 'message-data',
      );
      expect(messageMsg).toBeDefined();
      expect(messageMsg.event).toBe('custom-action');

      // Close from client
      workerScope.triggerMessage({
        type: 'close-sse',
        connectionId,
      });
      expect(sseInstance.closeSpy).toHaveBeenCalled();
    });

    it('should manage WebSocket error and connection failure', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'ws-test-error';
      workerScope.triggerMessage({
        type: 'connect-ws',
        connectionId,
        url: 'wss://echo.org',
      });

      const socketInstance = MockWebSocket.instances[0];

      // Trigger error
      socketInstance.onerror!();
      const errorMsg = workerScope.postedMessages.find(
        (m: any) => m.connectionId === connectionId && m.error === 'WebSocket connection error',
      );
      expect(errorMsg).toBeDefined();
    });

    it('should start heartbeat interval and send ping messages', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'ws-test-heartbeat';
      workerScope.triggerMessage({
        type: 'connect-ws',
        connectionId,
        url: 'wss://echo.org',
        heartbeatInterval: 200,
        heartbeatMessage: 'ping-tick',
      });

      const socketInstance = MockWebSocket.instances[0];
      socketInstance.triggerOpen();

      // Advance timers to trigger interval
      vi.advanceTimersByTime(200);
      expect(socketInstance.sendSpy).toHaveBeenCalledWith('ping-tick');

      // Test with non-string heartbeat message
      const connectionId2 = 'ws-test-hb-json';
      workerScope.triggerMessage({
        type: 'connect-ws',
        connectionId: connectionId2,
        url: 'wss://echo.org',
        heartbeatInterval: 200,
        heartbeatMessage: { check: true },
      });

      const socketInstance2 = MockWebSocket.instances[1];
      socketInstance2.triggerOpen();
      vi.advanceTimersByTime(200);
      expect(socketInstance2.sendSpy).toHaveBeenCalledWith(
        '{"type":"heartbeat","data":{"check":true}}',
      );
    });

    it('should handle EventSource connection error and standard message event', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'sse-test-errors';
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId,
        url: 'https://api.org',
      });

      const sseInstance = MockEventSource.instances[0];

      // Trigger transient error (EventSource still reconnecting)
      sseInstance.triggerError(MockEventSource.CONNECTING);
      const errStatusMsg = workerScope.postedMessages.find(
        (m: any) =>
          m.connectionId === connectionId &&
          m.state === 'connecting' &&
          m.error === 'EventSource connection error, reconnecting...',
      );
      expect(errStatusMsg).toBeDefined();

      // Trigger standard message event
      sseInstance.triggerMessage('standard-data');
      const messageMsg = workerScope.postedMessages.find(
        (m: any) =>
          m.connectionId === connectionId && m.type === 'sse-message' && m.data === 'standard-data',
      );
      expect(messageMsg).toBeDefined();

      // Connection should still be tracked for close-sse after a transient error
      workerScope.triggerMessage({
        type: 'close-sse',
        connectionId,
      });
      expect(sseInstance.closeSpy).toHaveBeenCalledTimes(1);
    });

    it('should report closed and clean up sseConnections on terminal EventSource.CLOSED error', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'sse-test-terminal-error';
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId,
        url: 'https://api.org',
      });

      const sseInstance = MockEventSource.instances[0];

      // Trigger terminal error (browser stopped reconnecting)
      sseInstance.triggerError(MockEventSource.CLOSED);

      const closedStatusMsg = workerScope.postedMessages.find(
        (m: any) => m.connectionId === connectionId && m.state === 'closed' && m.error !== null,
      );
      expect(closedStatusMsg).toBeDefined();
      expect(closedStatusMsg.error).toBe('EventSource connection closed due to error');

      // Dead EventSource should already be deleted from sseConnections
      workerScope.triggerMessage({
        type: 'close-sse',
        connectionId,
      });
      expect(sseInstance.closeSpy).not.toHaveBeenCalled();
    });

    it('should not remove a newer EventSource when a replaced instance emits a delayed CLOSED error', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'sse-test-replaced';
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId,
        url: 'https://api.org/first',
      });
      const firstSse = MockEventSource.instances[0];

      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId,
        url: 'https://api.org/second',
      });
      const secondSse = MockEventSource.instances[1];

      // Delayed terminal error from the old instance must not delete the newer entry
      firstSse.triggerError(MockEventSource.CLOSED);

      workerScope.triggerMessage({
        type: 'close-sse',
        connectionId,
      });
      expect(firstSse.closeSpy).not.toHaveBeenCalled();
      expect(secondSse.closeSpy).toHaveBeenCalledTimes(1);
    });

    it('should fallback to numeric 2 when EventSource.CLOSED constant is unavailable', () => {
      class MinimalEventSource {
        static instances: MinimalEventSource[] = [];
        readyState = 0;
        onopen: (() => void) | null = null;
        onerror: (() => void) | null = null;
        onmessage: ((e: any) => void) | null = null;
        closeSpy = vi.fn();

        constructor(public url: string) {
          MinimalEventSource.instances.push(this);
        }

        close() {
          this.closeSpy();
        }
      }

      globalThis.EventSource = MinimalEventSource as any;

      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'sse-test-fallback-closed';
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId,
        url: 'https://api.org',
      });

      const sseInstance = MinimalEventSource.instances[0];

      // readyState 0 -> transient connecting error
      sseInstance.readyState = 0;
      sseInstance.onerror!();
      expect(
        workerScope.postedMessages.some(
          (m: any) =>
            m.connectionId === connectionId &&
            m.state === 'connecting' &&
            m.error === 'EventSource connection error, reconnecting...',
        ),
      ).toBe(true);

      // readyState 2 -> terminal closed error + cleanup
      sseInstance.readyState = 2;
      sseInstance.onerror!();
      expect(
        workerScope.postedMessages.some(
          (m: any) =>
            m.connectionId === connectionId &&
            m.state === 'closed' &&
            m.error === 'EventSource connection closed due to error',
        ),
      ).toBe(true);

      workerScope.triggerMessage({
        type: 'close-sse',
        connectionId,
      });
      expect(sseInstance.closeSpy).not.toHaveBeenCalled();
    });

    it('should catch exceptions in EventSource constructor', () => {
      // Mock EventSource constructor to throw
      const badEventSource = vi.fn().mockImplementation(() => {
        throw new Error('Invalid URL scheme');
      });
      globalThis.EventSource = badEventSource as any;

      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'sse-test-throw';
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId,
        url: 'bad-url',
      });
      const errStatusMsg = workerScope.postedMessages.find(
        (m: any) => m.connectionId === connectionId && m.state === 'closed',
      );
      expect(errStatusMsg).toBeDefined();
      expect(errStatusMsg.error).toBeDefined();
    });

    it('should clear reconnect timers and heartbeat intervals on WebSocket cleanup', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'ws-cleanup-test';
      workerScope.triggerMessage({
        type: 'connect-ws',
        connectionId,
        url: 'wss://echo.org',
        reconnectInterval: 100,
        maxReconnectAttempts: 3,
        heartbeatInterval: 200,
        heartbeatMessage: 'ping',
      });

      const socketInstance = MockWebSocket.instances[0];
      socketInstance.triggerOpen();

      // Unclean close to trigger reconnect scheduling
      socketInstance.triggerClose(false, 1006, 'Abnormal Closure');

      // Trigger cleanup by sending close message
      workerScope.triggerMessage({
        type: 'close-ws',
        connectionId,
      });

      // Wait to verify no reconnect happens
      vi.advanceTimersByTime(200);
      expect(MockWebSocket.instances.length).toBe(1);
    });

    it('should prevent actions if socket is already disposed', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      const connectionId = 'ws-disposed-test';
      workerScope.triggerMessage({
        type: 'connect-ws',
        connectionId,
        url: 'wss://echo.org',
      });

      const socketInstance = MockWebSocket.instances[0];

      // Trigger close immediately which disposes the socket
      workerScope.triggerMessage({
        type: 'close-ws',
        connectionId,
      });

      // Trigger socket.onclose manually
      const initialMsgsCount = workerScope.postedMessages.length;
      socketInstance.triggerClose(false, 1006, 'Abnormal Closure');

      // Should not have sent any additional status message
      expect(workerScope.postedMessages.length).toBe(initialMsgsCount);
    });
  });

  describe('SharedWorker port-scoped routing', () => {
    class MockSharedWorkerGlobalScope {
      onconnect: ((event: MessageEvent) => void) | null = null;
      connectListeners: Array<(event: MessageEvent) => void> = [];

      addEventListener(type: string, listener: EventListener) {
        if (type === 'connect') {
          this.connectListeners.push(listener as (event: MessageEvent) => void);
        }
      }

      connectPort(port: MockMessagePort) {
        const event = { ports: [port] } as unknown as MessageEvent;
        for (const listener of this.connectListeners) {
          listener(event);
        }
      }
    }

    function createConnectedPortPair(): {
      clientPort: MockMessagePort;
      workerPort: MockMessagePort;
    } {
      const clientPort = new MockMessagePort();
      const workerPort = new MockMessagePort();

      const originalClientPost = clientPort.postMessage.bind(clientPort);
      clientPort.postMessage = (message: any) => {
        originalClientPost(message);
        workerPort.triggerMessage(message);
      };

      const originalWorkerPost = workerPort.postMessage.bind(workerPort);
      workerPort.postMessage = (message: any) => {
        originalWorkerPost(message);
        clientPort.triggerMessage(message);
      };

      return { clientPort, workerPort };
    }

    it('should detect SharedWorker scope via onconnect, start ports after attaching listener, and isolate WebSocket lifecycles per port', () => {
      const sharedScope = new MockSharedWorkerGlobalScope();
      attachRealtimeWorker(sharedScope as any);

      const portA = new MockMessagePort();
      const portB = new MockMessagePort();

      sharedScope.connectPort(portA);
      sharedScope.connectPort(portB);

      expect(portA.startSpy).toHaveBeenCalledTimes(1);
      expect(portA.callOrder).toEqual(['addEventListener', 'start']);
      expect(portB.startSpy).toHaveBeenCalledTimes(1);
      expect(portB.callOrder).toEqual(['addEventListener', 'start']);

      // Both ports open a WebSocket with the same connectionId to verify strict per-port isolation
      portA.triggerMessage({
        type: 'connect-ws',
        connectionId: 'shared-ws-1',
        url: 'wss://a.example.test',
      });
      portB.triggerMessage({
        type: 'connect-ws',
        connectionId: 'shared-ws-1',
        url: 'wss://b.example.test',
      });

      expect(MockWebSocket.instances).toHaveLength(2);
      const [wsA, wsB] = MockWebSocket.instances;
      expect(wsA.url).toBe('wss://a.example.test');
      expect(wsB.url).toBe('wss://b.example.test');

      wsA.triggerOpen();
      wsA.triggerMessage('{"from":"A"}');
      wsB.triggerOpen();
      wsB.triggerMessage('{"from":"B"}');

      expect(
        portA.postedMessages.filter((m: any) => m.type === 'ws-message').map((m: any) => m.data),
      ).toEqual(['{"from":"A"}']);
      expect(
        portB.postedMessages.filter((m: any) => m.type === 'ws-message').map((m: any) => m.data),
      ).toEqual(['{"from":"B"}']);

      // Closing port A's socket must not affect port B
      portA.triggerMessage({ type: 'close-ws', connectionId: 'shared-ws-1' });
      expect(wsA.closeSpy).toHaveBeenCalledTimes(1);
      expect(wsB.closeSpy).not.toHaveBeenCalled();

      portB.triggerMessage({ type: 'send-ws', connectionId: 'shared-ws-1', data: 'hello-b' });
      expect(wsB.sendSpy).toHaveBeenCalledWith('hello-b');
    });

    it('should isolate SSE lifecycles per port in SharedWorker mode', () => {
      const sharedScope = new MockSharedWorkerGlobalScope();
      attachRealtimeWorker(sharedScope as any);

      const portA = new MockMessagePort();
      const portB = new MockMessagePort();
      sharedScope.connectPort(portA);
      sharedScope.connectPort(portB);

      portA.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-shared',
        url: 'https://a.example.test/events',
      });
      portB.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-shared',
        url: 'https://b.example.test/events',
      });

      expect(MockEventSource.instances).toHaveLength(2);
      const [sseA, sseB] = MockEventSource.instances;

      sseA.triggerOpen();
      sseA.triggerMessage('{"port":"A"}', 'a-1');
      sseB.triggerOpen();
      sseB.triggerMessage('{"port":"B"}', 'b-1');

      expect(
        portA.postedMessages.filter((m: any) => m.type === 'sse-message').map((m: any) => m.data),
      ).toEqual([{ port: 'A' }]);
      expect(
        portB.postedMessages.filter((m: any) => m.type === 'sse-message').map((m: any) => m.data),
      ).toEqual([{ port: 'B' }]);

      portA.triggerMessage({ type: 'close-sse', connectionId: 'sse-shared' });
      expect(sseA.closeSpy).toHaveBeenCalledTimes(1);
      expect(sseB.closeSpy).not.toHaveBeenCalled();
    });

    function createMockSseResponse(chunks: string[], status = 200, statusText = 'OK'): Response {
      const encoder = new TextEncoder();
      const encodedChunks = chunks.map((chunk) => encoder.encode(chunk));
      let index = 0;

      const body = {
        getReader() {
          return {
            async read() {
              if (index < encodedChunks.length) {
                const value = encodedChunks[index++];
                return { done: false as const, value };
              }
              return { done: true as const, value: undefined };
            },
            releaseLock() {
              /* noop */
            },
          };
        },
      };

      return {
        ok: status >= 200 && status < 300,
        status,
        statusText,
        body,
      } as unknown as Response;
    }

    it('should stream authenticated POST SSE end-to-end through SharedWorker ports without main-thread JSON.parse', async () => {
      const originalFetch = globalThis.fetch;
      const fetchSpy = vi
        .fn()
        .mockResolvedValue(createMockSseResponse(['id: evt-1\ndata: {"ok":true}\n\n']));
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      try {
        const sharedScope = new MockSharedWorkerGlobalScope();
        attachRealtimeWorker(sharedScope as any);

        const { clientPort, workerPort } = createConnectedPortPair();
        sharedScope.connectPort(workerPort);

        const jsonParseSpy = vi.spyOn(JSON, 'parse');
        const client = new WorkerSseClient(clientPort as unknown as MessagePort, {
          url: 'https://api.example.test/stream',
          method: 'POST',
          headers: { Authorization: 'Bearer secret-token' },
          body: { topic: 'metrics' },
          withCredentials: true,
          maxReconnectAttempts: 0,
        });

        const received: Array<{ id: string | null; data: unknown }> = [];
        client.events$.subscribe((evt) => received.push({ id: evt.id, data: evt.data }));

        // Flush microtasks for fetch + ReadableStream
        await vi.advanceTimersByTimeAsync(0);

        expect(MockEventSource.instances).toHaveLength(0);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        const [requestUrl, requestInit] = fetchSpy.mock.calls[0];
        expect(requestUrl).toBe('https://api.example.test/stream');
        expect(requestInit.method).toBe('POST');
        expect(requestInit.credentials).toBe('include');
        expect(requestInit.headers).toMatchObject({
          Authorization: 'Bearer secret-token',
          Accept: 'text/event-stream',
          'Content-Type': 'application/json',
        });
        expect(requestInit.body).toBe(JSON.stringify({ topic: 'metrics' }));

        expect(received).toEqual([{ id: 'evt-1', data: { ok: true } }]);
        // JSON.parse ran once inside the worker, not a second time on the main thread
        expect(jsonParseSpy).toHaveBeenCalledTimes(1);

        jsonParseSpy.mockRestore();
        client.close();
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe('Dual-transport fetch SSE and worker-side JSON parsing', () => {
    let originalFetch: typeof fetch;

    beforeEach(() => {
      originalFetch = globalThis.fetch;
    });

    afterEach(() => {
      globalThis.fetch = originalFetch;
    });

    function createChunkedResponse(chunks: string[], status = 200, statusText = 'OK'): Response {
      const encoder = new TextEncoder();
      const encodedChunks = chunks.map((chunk) => encoder.encode(chunk));
      let index = 0;

      const body = {
        getReader() {
          return {
            async read() {
              if (index < encodedChunks.length) {
                const value = encodedChunks[index++];
                return { done: false as const, value };
              }
              return { done: true as const, value: undefined };
            },
            releaseLock() {
              /* noop */
            },
          };
        },
      };

      return {
        ok: status >= 200 && status < 300,
        status,
        statusText,
        body,
      } as unknown as Response;
    }

    it('should keep native EventSource for plain GET requests and parse JSON in the worker', () => {
      const fetchSpy = vi.fn();
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-get-native',
        url: 'https://api.example.test/public',
      });

      expect(MockEventSource.instances).toHaveLength(1);
      expect(fetchSpy).not.toHaveBeenCalled();

      const sse = MockEventSource.instances[0];
      sse.triggerOpen();
      sse.triggerMessage('{"price":99}', 'p-1');
      sse.triggerMessage('not-json', 'p-2');

      const messages = workerScope.postedMessages.filter((m: any) => m.type === 'sse-message');
      expect(messages).toHaveLength(2);
      expect(messages[0]).toMatchObject({
        data: { price: 99 },
        id: 'p-1',
        lastEventId: 'p-1',
        parsed: true,
      });
      expect(messages[1]).toMatchObject({
        data: 'not-json',
        id: 'p-2',
        lastEventId: 'p-2',
        parsed: true,
      });
    });

    it('should skip JSON.parse on the main thread in WorkerSseClient when worker sets parsed: true', () => {
      const worker = new MockWorker();
      const client = new WorkerSseClient(worker as any, {
        url: 'https://api.example.test/events',
      });

      const connId = worker.postedMessages[0].connectionId;
      const received: unknown[] = [];
      client.events$.subscribe((e) => received.push(e.data));

      const parseSpy = vi.spyOn(JSON, 'parse');

      worker.triggerMessage({
        type: 'sse-message',
        connectionId: connId,
        data: { preParsed: true },
        event: 'message',
        id: '1',
        parsed: true,
      });
      worker.triggerMessage({
        type: 'sse-message',
        connectionId: connId,
        data: '{"rawString":"already-checked"}',
        event: 'message',
        id: '2',
        parsed: true,
      });

      expect(parseSpy).not.toHaveBeenCalled();
      expect(received).toEqual([{ preParsed: true }, '{"rawString":"already-checked"}']);

      parseSpy.mockRestore();
      client.close();
    });

    it('should respect parseJson: false in both worker and client', () => {
      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-raw-json',
        url: 'https://api.example.test/raw',
        parseJson: false,
      });

      const sse = MockEventSource.instances[0];
      sse.triggerMessage('{"keep":"string"}', 'r-1');

      const message = workerScope.postedMessages.find((m: any) => m.type === 'sse-message');
      expect(message.data).toBe('{"keep":"string"}');
      expect(message.parsed).toBe(true);
    });

    it('should parse multi-line data split across ReadableStream chunks, comments, CRLF splits, custom event filtering, id, retry, and Last-Event-ID reconnects', async () => {
      let callCount = 0;
      const fetchSpy = vi.fn().mockImplementation(async () => {
        callCount += 1;
        if (callCount === 1) {
          return createChunkedResponse([
            '\uFEFF: heartbeat comment\r',
            '\nid: 101\r\nretry: 250\r\nevent: update\r\n',
            'data: {"line":\r',
            '\ndata: 1}\n\n',
            'event: ignored\ndata: {"skip":true}\n\n',
            'data: line-a\ndata: line-b\n\n',
          ]);
        }
        return createChunkedResponse(['id: 102\ndata: {"reconnected":true}\n\n']);
      });
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-fetch-1',
        url: 'https://api.example.test/stream',
        transport: 'fetch',
        headers: { Authorization: 'Bearer token-1' },
        events: ['update'],
        maxReconnectAttempts: 1,
      });

      // Flush first stream
      await vi.advanceTimersByTimeAsync(0);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const firstMessages = workerScope.postedMessages.filter((m: any) => m.type === 'sse-message');
      expect(firstMessages).toHaveLength(2);
      expect(firstMessages[0]).toMatchObject({
        id: '101',
        lastEventId: '101',
        event: 'update',
        data: { line: 1 },
        parsed: true,
      });
      expect(firstMessages[1]).toMatchObject({
        id: '101',
        lastEventId: '101',
        event: 'message',
        data: 'line-a\nline-b',
        parsed: true,
      });

      // Advance by server-specified retry: 250ms
      await vi.advanceTimersByTimeAsync(250);

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const [, secondInit] = fetchSpy.mock.calls[1];
      expect(secondInit.headers['Last-Event-ID']).toBe('101');
      expect(secondInit.headers['Authorization']).toBe('Bearer token-1');

      const allMessages = workerScope.postedMessages.filter((m: any) => m.type === 'sse-message');
      expect(allMessages).toHaveLength(3);
      expect(allMessages[2]).toMatchObject({
        id: '102',
        lastEventId: '102',
        event: 'message',
        data: { reconnected: true },
        parsed: true,
      });
    });

    it('should abort active fetch stream, clear reconnect timers, and emit closed status on close-sse', async () => {
      let capturedSignal: AbortSignal | undefined;
      const fetchSpy = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          capturedSignal?.addEventListener('abort', () => {
            const abortError = new Error('The operation was aborted.');
            abortError.name = 'AbortError';
            reject(abortError);
          });
        });
      });
      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-abort-1',
        url: 'https://api.example.test/live',
        headers: { Authorization: 'Bearer abc' },
        reconnectInterval: 100,
        maxReconnectAttempts: 5,
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(capturedSignal?.aborted).toBe(false);

      workerScope.triggerMessage({
        type: 'close-sse',
        connectionId: 'sse-abort-1',
      });

      expect(capturedSignal?.aborted).toBe(true);
      const lastStatus = workerScope.postedMessages[workerScope.postedMessages.length - 1];
      expect(lastStatus).toEqual({
        type: 'sse-status',
        connectionId: 'sse-abort-1',
        state: 'closed',
        error: null,
      });

      // Ensure no reconnect is scheduled after close
      await vi.advanceTimersByTimeAsync(500);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('should close terminally on HTTP 401 and 204 without reconnecting, and retry on HTTP 503', async () => {
      const fetchSpy = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 401, statusText: 'Unauthorized' }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(
          new Response(null, { status: 503, statusText: 'Service Unavailable' }),
        )
        .mockResolvedValueOnce(createChunkedResponse(['data: {"recovered":true}\n\n']));

      globalThis.fetch = fetchSpy as unknown as typeof fetch;

      const workerScope = new MockWorker();
      attachRealtimeWorker(workerScope as any);

      // 401 terminal
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-401',
        url: 'https://api.example.test/401',
        transport: 'fetch',
        reconnectInterval: 100,
        maxReconnectAttempts: 3,
      });
      await vi.advanceTimersByTimeAsync(200);
      expect(
        workerScope.postedMessages.some(
          (m: any) =>
            m.connectionId === 'sse-401' &&
            m.state === 'closed' &&
            m.error === 'HTTP 401 Unauthorized',
        ),
      ).toBe(true);

      // 204 clean close
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-204',
        url: 'https://api.example.test/204',
        transport: 'fetch',
        reconnectInterval: 100,
        maxReconnectAttempts: 3,
      });
      await vi.advanceTimersByTimeAsync(200);
      expect(
        workerScope.postedMessages.some(
          (m: any) => m.connectionId === 'sse-204' && m.state === 'closed' && m.error === null,
        ),
      ).toBe(true);

      // 503 retry -> succeeds on second attempt
      workerScope.triggerMessage({
        type: 'connect-sse',
        connectionId: 'sse-503',
        url: 'https://api.example.test/503',
        transport: 'fetch',
        reconnectInterval: 100,
        maxReconnectAttempts: 2,
      });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(100);

      expect(
        workerScope.postedMessages.some(
          (m: any) =>
            m.connectionId === 'sse-503' &&
            m.type === 'sse-message' &&
            (m.data as { recovered?: boolean })?.recovered === true,
        ),
      ).toBe(true);
    });
  });
});
