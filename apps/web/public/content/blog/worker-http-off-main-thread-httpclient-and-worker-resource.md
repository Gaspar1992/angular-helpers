---
title: 'Off-Main-Thread HttpClient and workerHttpResource with @angular-helpers/worker-http'
publishedAt: '2026-12-30'
tags: ['worker-http', 'angular', 'web-workers', 'http', 'signals', 'performance']
package: 'worker-http'
spotlightImage: 'worker-http'
excerpt: 'Move Angular 20-22 HttpClient requests, JSON parsing, retries, caching, and WebCrypto HMAC signing off the main thread using provideWorkerHttpClient(), createWorkerPipeline(), and workerHttpResource().'
---

# Off-Main-Thread `HttpClient` and `workerHttpResource` with `@angular-helpers/worker-http`

Large JSON responses, retry pipelines, response caching, and cryptographic request signing can compete with animations and input handling when they execute on the browser main thread.

`@angular-helpers/worker-http` (`22.9.0`) routes Angular `HttpClient` and resource traffic through dedicated Web Workers with zero changes to existing service interfaces, while giving you composable worker-side interceptor pipelines and signal-first `workerHttpResource()` queries across Angular 20, 21, and 22 LTS.

---

## 1. Registering Worker Pools and Routes in `app.config.ts`

Configure worker pools and URL routing rules with `provideWorkerHttpClient()`, `withWorkerConfigs()`, and `withWorkerRoutes()`. Because `provideWorkerHttpClient(...)` registers `provideHttpClient(withFetch(), ...)` internally, pass any extra Angular `HttpFeature` helpers directly to it rather than calling `provideHttpClient()` separately:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideWorkerHttpClient,
  withWorkerConfigs,
  withWorkerRoutes,
} from '@angular-helpers/worker-http/backend';

export const appConfig: ApplicationConfig = {
  providers: [
    provideWorkerHttpClient(
      withWorkerConfigs([
        {
          id: 'http',
          workerUrl: new URL('./app.worker', import.meta.url),
          maxInstances: 2,
        },
      ]),
      withWorkerRoutes([{ pattern: /^\/api\//, worker: 'http' }]),
    ),
  ],
};
```

Requests matching `/^\/api\//` are automatically dispatched to the `http` worker pool, while unmatched URLs continue through standard `fetch` on the main thread.

---

## 2. Composing a Worker-Side Interceptor Pipeline

Inside `app.worker.ts`, assemble worker-side interceptors with `createWorkerPipeline(...)` from `@angular-helpers/worker-http/interceptors`:

```typescript
/// <reference lib="webworker" />

import {
  createWorkerPipeline,
  loggingInterceptor,
  retryInterceptor,
} from '@angular-helpers/worker-http/interceptors';

createWorkerPipeline([loggingInterceptor(), retryInterceptor({ maxRetries: 2 })]);
```

Beyond logging and retries, `@angular-helpers/worker-http/interceptors` also includes `cacheInterceptor`, `offlineCacheInterceptor`, and `offlineSyncQueueInterceptor` so caching and retry logic stay isolated from UI rendering.

---

## 3. Signal-First Queries with `workerHttpResource()`

In standalone components, `workerHttpResource()` integrates directly with Angular's resource model while letting you target a specific worker pool and per-request timeout:

```typescript
import { Component } from '@angular/core';
import { workerHttpResource } from '@angular-helpers/worker-http/backend';

interface User {
  id: string;
  name: string;
}

@Component({
  selector: 'app-users',
  template: `
    @for (user of users.value() ?? []; track user.id) {
      <p>{{ user.name }}</p>
    }
  `,
})
export class UsersComponent {
  readonly users = workerHttpResource<User[]>('/api/users', {
    worker: 'http',
    timeout: 5000,
  });
}
```

---

## 4. Modular Secondary Entry Points

`@angular-helpers/worker-http` separates optional capabilities into focused entry points:

- `@angular-helpers/worker-http/backend` — `provideWorkerHttpClient`, `withWorkerConfigs`, `withWorkerRoutes`, `WorkerHttpClient`, `workerHttpResource`, and `WORKER_TARGET`.
- `@angular-helpers/worker-http/interceptors` — `createWorkerPipeline`, `attachRequestLoop`, and built-in retry/cache/logging interceptors.
- `@angular-helpers/worker-http/serializer` — structured-clone, TOON, and auto-detect serializers for worker↔main payloads.
- `@angular-helpers/worker-http/crypto` — worker-isolated WebCrypto HMAC signing and SHA hashing.
- `@angular-helpers/worker-http/realtime` — off-main-thread WebSocket and SSE clients.

---

## Getting Started

```bash
ng add @angular-helpers/worker-http
```

The `ng add` schematic generates `tsconfig.worker.json` and registers `webWorkerTsConfig` in `angular.json` automatically. Read the full reference in the [Worker HTTP documentation](https://gaspar1992.github.io/angular-helpers/docs/worker-http) or try the [interactive Worker HTTP demo](https://gaspar1992.github.io/angular-helpers/demo/worker-http).
