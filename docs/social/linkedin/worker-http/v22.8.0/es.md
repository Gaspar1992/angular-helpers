---
package: worker-http
release: 22.8.0
lang: es
title: 'Desacoplando colas HTTP offline con OfflineQueueStore en Web Workers'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/worker-http.png'
tags: ['Angular', 'WebWorkers', 'OfflineFirst', 'ArquitecturaLimpia', 'TypeScript']
---

Cuando un interceptor de sincronización offline habla directamente con IndexedDB, cada test unitario necesita mocks frágiles y los eventos de reconexión disparan drenados innecesarios sobre colas vacías.

En `@angular-helpers/worker-http@22.8.0` añadimos control de estado vacío al drenar colas online junto a escaneos de transferables y comprobaciones UTF-8 más rápidos, sobre nuestro puerto `OfflineQueueStore` (`IndexedDBQueueStore` e `InMemoryQueueStore`) y `WorkerHttpLogger`:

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

- Las colas vacías evitan trabajo innecesario cuando vuelve la conexión.
- La lógica de reintento FIFO se prueba en milisegundos con `InMemoryQueueStore`.
- Puedes conectar tu propio `OfflineQueueStore` cifrado o sobre OPFS sin tocar el interceptor.

Artículo completo y guía de migración:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-4-to-22-12-tree-shaking-di-and-breaking-cleanup?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0&utm_content=es

#Angular #WebWorkers #OfflineFirst #ArquitecturaLimpia #TypeScript
