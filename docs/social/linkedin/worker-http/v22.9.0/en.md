---
package: worker-http
release: 22.9.0
lang: en
title: 'Worker HTTP fallback pipelines, context bridges, and incremental streaming in @angular-helpers/worker-http@22.9.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.9.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/worker-http.png'
tags: ['Angular', 'WebWorkers', 'HttpClient', 'Performance', 'TypeScript']
---

Offloading HTTP traffic to Web Workers keeps the main thread responsive, but production apps still need graceful fallback in restricted environments and typed `HttpContext` propagation across the worker boundary.

`@angular-helpers/worker-http@22.9.0` adds a built-in fallback pipeline (`withWorkerFallback`), custom `HttpContext` serialization (`withWorkerContextSerializers`), incremental `partialTextDelta` streaming, and `OfflineQueueStore.count()`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import { HttpContextToken } from '@angular/common/http';
import {
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerContextSerializers,
  withWorkerFallback,
  withWorkerRoutes,
} from '@angular-helpers/worker-http/backend';

const TRACE_ID = new HttpContextToken<string>(() => '');

export const appConfig: ApplicationConfig = {
  providers: [
    provideWorkerHttpClient(
      withWorkerConfigs([{ id: 'api', workerUrl: new URL('./api.worker', import.meta.url) }]),
      withWorkerRoutes([{ pattern: /^\/api\//, worker: 'api' }]),
      withWorkerFallback('main-thread'),
      withWorkerContextSerializers([
        {
          token: TRACE_ID,
          key: 'traceId',
          serialize: (value) => value,
        },
      ]),
    ),
  ],
};
```

Why this matters in production:

- `withWorkerFallback('main-thread')` automatically falls back to Angular's `FetchBackend` when workers are unavailable or fail to boot.
- `withWorkerContextSerializers()` preserves typed `HttpContext` tokens across `postMessage`.
- Streaming responses send incremental `partialTextDelta` chunks instead of re-cloning the full accumulated buffer on every event.

Explore `@angular-helpers/worker-http` docs:
https://gaspar1992.github.io/angular-helpers/docs/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.9.0&utm_content=en

#Angular #WebWorkers #HttpClient #Performance #TypeScript
