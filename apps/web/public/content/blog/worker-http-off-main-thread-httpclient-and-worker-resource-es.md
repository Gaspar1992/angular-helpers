---
title: 'HttpClient fuera del hilo principal y workerHttpResource con @angular-helpers/worker-http'
publishedAt: '2026-12-30'
lang: 'es'
tags: ['worker-http', 'angular', 'web-workers', 'http', 'signals', 'performance']
package: 'worker-http'
spotlightImage: 'worker-http'
excerpt: 'Mueve peticiones HttpClient de Angular 20-22, parseo JSON, reintentos, caché y firma HMAC con WebCrypto fuera del hilo principal usando provideWorkerHttpClient(), createWorkerPipeline() y workerHttpResource().'
---

# `HttpClient` fuera del hilo principal y `workerHttpResource` con `@angular-helpers/worker-http`

Las respuestas JSON voluminosas, las cadenas de reintentos, la caché de red y la firma criptográfica de peticiones compiten con las animaciones y la respuesta táctil cuando se ejecutan en el hilo principal del navegador.

`@angular-helpers/worker-http` (`22.9.0`) enruta el tráfico de `HttpClient` y recursos de Angular a través de Web Workers dedicados sin cambiar la interfaz de tus servicios, ofreciendo pipelines de interceptores dentro del worker y consultas reactivas con `workerHttpResource()` para Angular 20, 21 y 22 LTS.

---

## 1. Registro de pools de workers y rutas en `app.config.ts`

Configura los pools de workers y las reglas de enrutamiento con `provideWorkerHttpClient()`, `withWorkerConfigs()` y `withWorkerRoutes()`. Como `provideWorkerHttpClient(...)` registra internamente `provideHttpClient(withFetch(), ...)`, pasa cualquier `HttpFeature` adicional directamente en esta llamada en lugar de invocar `provideHttpClient()` por separado:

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

Las peticiones que coinciden con `/^\/api\//` se despachan automáticamente al pool `http`, mientras que el resto continúa usando `fetch` estándar en el hilo principal.

---

## 2. Pipeline de interceptores dentro del Web Worker

Dentro de `app.worker.ts`, compone interceptores en el worker con `createWorkerPipeline(...)` desde `@angular-helpers/worker-http/interceptors`:

```typescript
/// <reference lib="webworker" />

import {
  createWorkerPipeline,
  loggingInterceptor,
  retryInterceptor,
} from '@angular-helpers/worker-http/interceptors';

createWorkerPipeline([loggingInterceptor(), retryInterceptor({ maxRetries: 2 })]);
```

Además de registro y reintentos, `@angular-helpers/worker-http/interceptors` incluye `cacheInterceptor`, `offlineCacheInterceptor` y `offlineSyncQueueInterceptor` para mantener la caché y las colas de reintento aisladas del renderizado de la UI.

---

## 3. Consultas orientadas a Signals con `workerHttpResource()`

En componentes standalone, `workerHttpResource()` se integra con el modelo de recursos de Angular permitiendo indicar el worker destino y el tiempo de espera por petición:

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

## 4. Puntos de entrada secundarios modulares

`@angular-helpers/worker-http` separa cada capacidad en puntos de entrada independientes:

- `@angular-helpers/worker-http/backend` — `provideWorkerHttpClient`, `withWorkerConfigs`, `withWorkerRoutes`, `WorkerHttpClient`, `workerHttpResource` y `WORKER_TARGET`.
- `@angular-helpers/worker-http/interceptors` — `createWorkerPipeline`, `attachRequestLoop` e interceptores integrados de reintento, caché y logging.
- `@angular-helpers/worker-http/serializer` — serializadores Structured Clone, TOON y detección automática para cargas entre worker e hilo principal.
- `@angular-helpers/worker-http/crypto` — firma HMAC y hashing SHA con WebCrypto aislados en el worker.
- `@angular-helpers/worker-http/realtime` — clientes WebSocket y SSE fuera del hilo principal.

---

## Primeros pasos

```bash
ng add @angular-helpers/worker-http
```

El schematic `ng add` genera `tsconfig.worker.json` y registra `webWorkerTsConfig` en `angular.json` automáticamente. Consulta la referencia completa en la [documentación de Worker HTTP](https://gaspar1992.github.io/angular-helpers/docs/worker-http) o prueba la [demo interactiva de Worker HTTP](https://gaspar1992.github.io/angular-helpers/demo/worker-http).
