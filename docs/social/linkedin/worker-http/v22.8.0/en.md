---
package: worker-http
release: 22.8.0
lang: en
title: 'Decoupling offline HTTP sync queues with OfflineQueueStore in Web Workers'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/worker-http.png'
tags: ['Angular', 'WebWorkers', 'OfflineFirst', 'CleanArchitecture', 'TypeScript']
---

When offline HTTP replay logic talks directly to IndexedDB, every unit test needs brittle IndexedDB mocks and idle online events wake up unnecessary queue drains.

In `@angular-helpers/worker-http@22.8.0`, we added empty-state gating on online queue drains alongside faster transferable scans and UTF-8 checks — building on our clean `OfflineQueueStore` persistence port (`IndexedDBQueueStore` and `InMemoryQueueStore`) and `WorkerHttpLogger`:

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

Architecture payoff:

- Idle queues skip unnecessary replay work when connectivity returns.
- Queue replay orchestration is 100% testable in milliseconds using `InMemoryQueueStore`.
- Drop in a custom encrypted or OPFS-backed `OfflineQueueStore` without touching interceptor logic.

Full Worker HTTP documentation & API reference:
https://gaspar1992.github.io/angular-helpers/docs/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.8.0&utm_content=en

#Angular #WebWorkers #OfflineFirst #CleanArchitecture #TypeScript
