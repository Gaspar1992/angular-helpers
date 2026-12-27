---
package: worker-http
release: 22.8.0-realtime
lang: en
title: 'Off-main-thread WebSockets and SSE in Angular with @angular-helpers/worker-http/realtime'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/worker-http-realtime-websocket-and-sse?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0-realtime&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/worker-http-realtime.png'
tags: ['Angular', 'Angular22', 'WebWorkers', 'WebSockets', 'SSE', 'TypeScript']
---

High-frequency WebSocket feeds and Server-Sent Events (SSE) streams can stall UI frames when JSON parsing, heartbeats, and reconnect backoff all run on the main thread.

`@angular-helpers/worker-http/realtime` moves realtime socket management into a Web Worker with `attachRealtimeWorker()`, exposing signal-backed connection status and typed RxJS streams through `WorkerWebSocketClient` and `WorkerSseClient`:

```typescript
import { DestroyRef, inject } from '@angular/core';
import {
  WorkerSseClient,
  WorkerWebSocketClient,
  attachRealtimeWorker,
} from '@angular-helpers/worker-http/realtime';

// In realtime.worker.ts:
attachRealtimeWorker();

// In your Angular component or service:
const destroyRef = inject(DestroyRef);
const worker = new Worker(new URL('./realtime.worker', import.meta.url), { type: 'module' });

const ws = new WorkerWebSocketClient(
  worker,
  { url: 'wss://api.example.com/ws', reconnectInterval: 1000, maxReconnectAttempts: 5 },
  destroyRef,
);
const sse = new WorkerSseClient(
  worker,
  { url: 'https://api.example.com/events', events: ['alert'] },
  destroyRef,
);
```

Why teams use `@angular-helpers/worker-http/realtime`:

- Keeps socket lifecycle, heartbeats, and exponential-backoff reconnection off the main thread.
- Exposes readonly `status()` Signals alongside `messages$`, `messagesByType()`, and `events$` RxJS streams.
- Supports correlation-ID `request()` RPC calls and automatic teardown via Angular `DestroyRef`.

Full guide & examples:
https://gaspar1992.github.io/angular-helpers/blog/worker-http-realtime-websocket-and-sse?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0-realtime&utm_content=en

#Angular #Angular22 #WebWorkers #WebSockets #SSE #TypeScript
