---
package: worker-http
release: 22.8.0-realtime
lang: es
title: 'WebSockets y SSE fuera del hilo principal en Angular con @angular-helpers/worker-http/realtime'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/worker-http-realtime-websocket-and-sse?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0-realtime&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/worker-http-realtime.png'
tags: ['Angular', 'Angular22', 'WebWorkers', 'WebSockets', 'SSE', 'TypeScript']
---

Los flujos intensivos de WebSockets y Server-Sent Events (SSE) pueden degradar los FPS de la interfaz cuando el parseo JSON, los heartbeats y las reconexiones corren en el hilo principal.

`@angular-helpers/worker-http/realtime` traslada la gestión de conexiones en tiempo real a un Web Worker con `attachRealtimeWorker()`, exponiendo estado reactivo con Signals y streams RxJS tipados mediante `WorkerWebSocketClient` y `WorkerSseClient`:

```typescript
import { DestroyRef, inject } from '@angular/core';
import {
  WorkerSseClient,
  WorkerWebSocketClient,
  attachRealtimeWorker,
} from '@angular-helpers/worker-http/realtime';

// En realtime.worker.ts:
attachRealtimeWorker();

// En tu componente o servicio Angular:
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

Por qué elegir `@angular-helpers/worker-http/realtime`:

- Mueve el ciclo de vida del socket, los heartbeats y la reconexión con backoff exponencial fuera del hilo principal.
- Expone Signals de solo lectura `status()` junto a streams RxJS `messages$`, `messagesByType()` y `events$`.
- Incluye llamadas RPC `request()` con `correlationId` y cierre automático mediante `DestroyRef`.

Guía completa y ejemplos:
https://gaspar1992.github.io/angular-helpers/blog/worker-http-realtime-websocket-and-sse?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0-realtime&utm_content=es

#Angular #Angular22 #WebWorkers #WebSockets #SSE #TypeScript
