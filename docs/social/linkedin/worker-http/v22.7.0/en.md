---
package: worker-http
release: 22.7.0
lang: en
title: 'Decoupling offline HTTP sync queues with OfflineQueueStore in Web Workers'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'WebWorkers', 'OfflineFirst', 'CleanArchitecture', 'TypeScript']
---

When offline HTTP replay logic talks directly to IndexedDB, every unit test needs brittle IndexedDB mocks and swapping persistence layers becomes painful.

In `@angular-helpers/worker-http@22.7.0`, we extracted a clean persistence port — `OfflineQueueStore` — with two built-in adapters (`IndexedDBQueueStore` for browsers and `InMemoryQueueStore` for fast deterministic tests), alongside `WorkerHttpLogger` / `NOOP_WORKER_HTTP_LOGGER`:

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

- Zero direct `console.*` noise in production workers unless you opt in.
- Queue replay orchestration is 100% testable in milliseconds using `InMemoryQueueStore`.
- Drop in a custom encrypted or OPFS-backed `OfflineQueueStore` without touching interceptor logic.

Full release article & live worker-http demo:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #WebWorkers #OfflineFirst #CleanArchitecture #TypeScript
