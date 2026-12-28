---
package: worker-http
release: 22.9.0
lang: es
title: 'Pipeline de fallback, puente de HttpContext y streaming incremental en @angular-helpers/worker-http@22.9.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.9.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/worker-http.png'
tags: ['Angular', 'WebWorkers', 'HttpClient', 'Performance', 'TypeScript']
---

Mover las peticiones HTTP a Web Workers mantiene fluido el hilo principal, pero en producción sigue siendo clave degradar con seguridad si el worker falla y propagar metadatos de `HttpContext` al otro lado de `postMessage`.

`@angular-helpers/worker-http@22.9.0` incorpora pipeline de fallback (`withWorkerFallback`), puente de contexto (`withWorkerContextSerializers`), streaming incremental con `partialTextDelta` y `OfflineQueueStore.count()`:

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

Ventajas en producción:

- `withWorkerFallback('main-thread')` redirige automáticamente al `FetchBackend` de Angular si el worker no está disponible o falla al iniciarse.
- `withWorkerContextSerializers()` transporta tokens tipados de `HttpContext` sin acoplar el código de negocio.
- Las respuestas en streaming envían solo `partialTextDelta` en lugar de clonar todo el texto acumulado en cada evento.

Documentación de `@angular-helpers/worker-http`:
https://gaspar1992.github.io/angular-helpers/docs/worker-http?utm_source=linkedin&utm_medium=social&utm_campaign=worker-http-v22.9.0&utm_content=es

#Angular #WebWorkers #HttpClient #Performance #TypeScript
