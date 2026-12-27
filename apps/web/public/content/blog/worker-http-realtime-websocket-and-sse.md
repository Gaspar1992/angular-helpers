---
title: 'Off-Main-Thread WebSockets and SSE in Angular with @angular-helpers/worker-http/realtime'
publishedAt: '2026-12-27'
tags: ['worker-http', 'angular', 'web-workers', 'websockets', 'sse', 'signals', 'performance']
package: 'worker-http'
excerpt: 'Move high-frequency WebSocket and Server-Sent Events streams into a Web Worker with attachRealtimeWorker(), WorkerWebSocketClient, and WorkerSseClient from @angular-helpers/worker-http/realtime.'
---

# Off-Main-Thread WebSockets and SSE in Angular with `@angular-helpers/worker-http/realtime`

High-frequency WebSocket feeds and Server-Sent Events (SSE) streams can saturate the browser main thread with JSON parsing, heartbeats, and reconnect timers — causing frame drops right when users are scrolling or interacting with live dashboards.

`@angular-helpers/worker-http/realtime` moves WebSocket and `EventSource` connection management into a dedicated Web Worker (or `SharedWorker` `MessagePort`). You wire the worker in one line with `attachRealtimeWorker()`, then consume connection status via Angular Signals and parsed messages via RxJS streams from `WorkerWebSocketClient` and `WorkerSseClient`.

---

## 1. Attach the Realtime Worker Once

Inside your Web Worker entry file, register the realtime protocol handler with `attachRealtimeWorker()`. It manages multiple multiplexed WebSocket and SSE connections, exponential-backoff reconnects with jitter, and periodic heartbeats off the main thread:

```typescript
import { attachRealtimeWorker } from '@angular-helpers/worker-http/realtime';

attachRealtimeWorker();
```

---

## 2. Consume WebSockets and SSE with Signals and RxJS

On the main thread, connect `WorkerWebSocketClient` and `WorkerSseClient` to the worker instance and pass Angular's `DestroyRef` so sockets and listeners close cleanly when the component or service is destroyed:

```typescript
import { Component, DestroyRef, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { WorkerSseClient, WorkerWebSocketClient } from '@angular-helpers/worker-http/realtime';

interface PriceTick {
  symbol: string;
  price: number;
}

@Component({
  selector: 'app-market-feed',
  template: `
    <p>WebSocket: {{ ws.status().state }} · SSE: {{ sse.status().state }}</p>
    <p>Latest tick: {{ latestTick()?.data?.symbol }} {{ latestTick()?.data?.price }}</p>
  `,
})
export class MarketFeedComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly worker = new Worker(new URL('./realtime.worker', import.meta.url), {
    type: 'module',
  });

  readonly ws = new WorkerWebSocketClient(
    this.worker,
    {
      url: 'wss://api.example.com/ws/market',
      reconnectInterval: 1000,
      maxReconnectAttempts: 5,
      heartbeatInterval: 15000,
    },
    this.destroyRef,
  );

  readonly sse = new WorkerSseClient(
    this.worker,
    {
      url: 'https://api.example.com/events/alerts',
      events: ['alert', 'heartbeat'],
    },
    this.destroyRef,
  );

  readonly latestTick = toSignal(this.ws.messagesByType<PriceTick>('tick'));

  subscribeSymbol(symbol: string): void {
    this.ws.send({ type: 'subscribe', data: { symbol } });
  }
}
```

### Key Architectural Benefits

- **Off-main-thread framing and reconnects**: Heartbeats, backoff timers, and socket lifecycle events run in the worker instead of competing with Angular rendering.
- **Correlation-ID RPC**: Call `ws.request<TRes>('quote', { symbol: 'NG' })` to send a typed WebSocket request and await the correlated response as a `Promise`.
- **Signal-first status**: Read `ws.status().state` and `sse.status().state` directly in zoneless templates without extra subscriptions.

---

## 3. Explore More

Read the full Worker HTTP and Realtime API reference in the [Worker HTTP documentation](https://gaspar1992.github.io/angular-helpers/docs/worker-http).
