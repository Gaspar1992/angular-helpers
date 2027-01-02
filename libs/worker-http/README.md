# 🚀 @angular-helpers/worker-http

Off-main-thread Angular 20–22 `HttpClient` and `httpResource` transport powered by Web Workers — keeping JSON parsing, retries, caching, and WebCrypto HMAC signing off the UI thread.

---

## Quick Path

### 1. Installation & Schematic

```bash
pnpm add @angular-helpers/worker-http
ng add @angular-helpers/worker-http
```

### 2. Provider Setup (`app.config.ts`)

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

> **Note:** `provideWorkerHttpClient(...)` already registers `provideHttpClient(withFetch(), ...httpFeatures)` internally. Do not call `provideHttpClient()` separately; pass any extra `HttpFeature` helpers (such as `withInterceptors(...)`) directly to `provideWorkerHttpClient(...)`.

### 3. Worker Entry (`app.worker.ts`)

```typescript
/// <reference lib="webworker" />

import {
  createWorkerPipeline,
  loggingInterceptor,
  retryInterceptor,
} from '@angular-helpers/worker-http/interceptors';

createWorkerPipeline([loggingInterceptor(), retryInterceptor({ maxRetries: 2 })]);
```

> **Manual setup:** If you configure `@angular-helpers/worker-http` manually instead of running `ng add @angular-helpers/worker-http`, create `tsconfig.worker.json` and register `webWorkerTsConfig` in `angular.json` (`ng add` configures both automatically).

### 4. Targeting Workers with `workerHttpResource`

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

## Secondary Entry Points

| Entry Point                                     | Description                                                                                                                                                                                                                                        |
| :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@angular-helpers/worker-http/backend`          | `provideWorkerHttpClient`, `withWorkerConfigs`, `withWorkerRoutes`, `WorkerHttpClient`, `workerHttpResource` (`.text()`, `.blob()`, `.arrayBuffer()`, per-request `timeout`), `workerHttpInfiniteResource`, `workerHttpMutation`, `WORKER_TARGET`. |
| `@angular-helpers/worker-http/testing`          | `provideWorkerHttpTesting`, `WorkerHttpTestingController`, `TestWorkerRequest`, and `WorkerHttpTestingBackend` for unit testing in Angular `TestBed` without Web Workers.                                                                          |
| `@angular-helpers/worker-http/transport`        | Low-level typed RPC bridge and worker pool primitives.                                                                                                                                                                                             |
| `@angular-helpers/worker-http/interceptors`     | `createWorkerPipeline`, `attachRequestLoop`, and composable interceptors (`retryInterceptor`, `loggingInterceptor`, `cacheInterceptor`, `offlineCacheInterceptor`, `offlineSyncQueueInterceptor`).                                                 |
| `@angular-helpers/worker-http/serializer`       | Zero-copy serializers (Structured Clone, TOON, auto-detect).                                                                                                                                                                                       |
| `@angular-helpers/worker-http/crypto`           | Worker-isolated WebCrypto HMAC signing and SHA hashing.                                                                                                                                                                                            |
| `@angular-helpers/worker-http/realtime`         | Off-main-thread WebSocket and SSE clients.                                                                                                                                                                                                         |
| `@angular-helpers/worker-http/esbuild-plugin`   | `workerHttpPlugin` for bundling and auto-discovering worker interceptors with esbuild.                                                                                                                                                             |
| `@angular-helpers/worker-http/streams-polyfill` | `ponyfillStreams`, `needsPolyfill`, `serializeStreamToPort`, and `deserializePortToStream` for Safari transferable streams support.                                                                                                                |

---

## Interactive Documentation & Demo

👉 **[Worker HTTP Docs](https://gaspar1992.github.io/angular-helpers/docs/worker-http)**
👉 **[Worker HTTP Live Demo](https://gaspar1992.github.io/angular-helpers/demo/worker-http)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
