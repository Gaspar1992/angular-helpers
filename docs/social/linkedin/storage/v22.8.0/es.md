---
package: storage
release: 22.8.0
lang: es
title: 'provideStorage(with*()) composable y entry points secundarios en Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/storage.png'
tags: ['Angular', 'IndexedDB', 'TreeShaking', 'Signals', 'Arquitectura']
---

Tres mejoras clave de arquitectura y bundle que lanzamos en `@angular-helpers/storage@22.8.0`:

1. `provideStorage(...)` ahora compone funciones tree-shakables — `withWebStorage()`, `withIndexedDB()`, `withCacheApi()`, `withWorker()`, `withCrypto()` y `withToon()` — evitando arrastrar transportes o WebCrypto que no utilizas.
2. Las primitivas especializadas pasan a entry points secundarios dedicados: `@angular-helpers/storage/entity-store`, `@angular-helpers/storage/offline-sync` y `@angular-helpers/storage/transports`.
3. `EntityStore` incorpora signals versionados lazy y seguimiento con `WeakRef`, manteniendo lecturas O(1) con `entitySignal(id)`.

```typescript
// app.config.ts
import {
  provideStorage,
  withWebStorage,
  withIndexedDB,
  withCrypto,
} from '@angular-helpers/storage';

export const appConfig = {
  providers: [provideStorage(withWebStorage(), withIndexedDB(), withCrypto())],
};
```

```typescript
// feature-store.ts
import { EntityStore } from '@angular-helpers/storage/entity-store';

const users = new EntityStore<string, { id: string; name: string }>({ idKey: 'id' });
const activeUser = users.entitySignal('user-42'); // Solo reacciona si cambia 'user-42'
```

Documentación completa de Storage y referencia de API:
https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=es

#Angular #IndexedDB #TreeShaking #Signals #Arquitectura
