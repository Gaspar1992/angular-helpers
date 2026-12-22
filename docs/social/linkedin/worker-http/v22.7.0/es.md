---
package: worker-http
release: 22.7.0
lang: es
title: 'Desacoplando colas HTTP offline con OfflineQueueStore en Web Workers'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'WebWorkers', 'OfflineFirst', 'ArquitecturaLimpia', 'TypeScript']
---

Cuando un interceptor de sincronización offline habla directamente con IndexedDB, cada test unitario necesita mocks frágiles de IndexedDB y cambiar el mecanismo de persistencia se vuelve costoso.

En `@angular-helpers/worker-http@22.7.0` extrajimos un puerto de persistencia limpio — `OfflineQueueStore` — con dos adaptadores incluidos (`IndexedDBQueueStore` para producción en navegador e `InMemoryQueueStore` para tests deterministas), junto a `WorkerHttpLogger` / `NOOP_WORKER_HTTP_LOGGER`:

```typescript
import {
  createWorkerPipeline,
  offlineSyncQueueInterceptor,
  IndexedDBQueueStore,
  InMemoryQueueStore,
  type OfflineQueueStore,
  type WorkerHttpLogger,
} from '@angular-helpers/worker-http/interceptors';

const store: OfflineQueueStore =
  typeof indexedDB !== 'undefined' ? new IndexedDBQueueStore() : new InMemoryQueueStore();

const logger: WorkerHttpLogger = {
  warn: (msg, ...args) => console.warn('[worker-http]', msg, ...args),
  error: (msg, ...args) => console.error('[worker-http]', msg, ...args),
};

export const pipeline = createWorkerPipeline([offlineSyncQueueInterceptor({ store, logger })]);
```

Beneficios de arquitectura:

- Cero ruido de `console.*` en workers de producción salvo que configures un logger.
- La lógica de reintento FIFO se prueba en milisegundos con `InMemoryQueueStore`.
- Puedes conectar tu propio `OfflineQueueStore` cifrado o sobre OPFS sin tocar el interceptor.

Artículo completo y demo interactiva de worker-http:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #WebWorkers #OfflineFirst #ArquitecturaLimpia #TypeScript
