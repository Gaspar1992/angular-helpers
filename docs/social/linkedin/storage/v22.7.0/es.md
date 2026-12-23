---
package: storage
release: 22.7.0
lang: es
title: 'Storage en Web Worker endurecido, StorageLogger y EntityStore O(1) en Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'IndexedDB', 'WebWorkers', 'Signals', 'Arquitectura']
---

Tres lecciones de arquitectura y endurecimiento que acabamos de lanzar en `@angular-helpers/storage@22.7.0`:

1. Nunca incluir una clave de cifrado por defecto en el código: `encrypt: true` ahora exige un `passphrase` explícito mediante `provideStorage({ passphrase })` o `SECURE_STORAGE_PASSPHRASE`.
2. Sustituir `console.*` directos por un `StorageLogger` con patrón Null Object (`NOOP_STORAGE_LOGGER` por defecto, configurable en `provideStorage({ logger })`).
3. Mantener lecturas O(1) con `EntityStore.entitySignal(id)` para que actualizar un registro no dispare renders en componentes ajenos, y delegar la persistencia en un worker con `createStorageWorkerHandler`.

```typescript
// storage.worker.ts
import { createStorageWorkerHandler } from '@angular-helpers/storage/worker';

const handler = createStorageWorkerHandler();
self.onmessage = (event) => void handler.handleMessage(event);
```

```typescript
// app.config.ts y store de entidades
import { provideStorage, type StorageLogger } from '@angular-helpers/storage';
import { EntityStore } from '@angular-helpers/storage/entity-store';

const logger: StorageLogger = {
  warn: (msg, ...args) => telemetry.warn(msg, args),
  error: (msg, ...args) => telemetry.error(msg, args),
};

provideStorage({ passphrase: runtimeSecret, logger });

const users = new EntityStore<string, { id: string; name: string }>({ idKey: 'id' });
const activeUser = users.entitySignal('user-42'); // Solo reacciona si cambia 'user-42'
```

Notas completas del lanzamiento y demo interactiva:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #IndexedDB #WebWorkers #Signals #Arquitectura
