---
package: storage
release: 22.7.0
lang: en
title: 'Hardened Web Worker storage, StorageLogger, and O(1) EntityStore signals in Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx'
tags: ['Angular', 'IndexedDB', 'WebWorkers', 'Signals', 'Architecture']
---

Three production-hardening lessons we just shipped in `@angular-helpers/storage@22.7.0`:

1. Never ship a hardcoded fallback encryption passphrase — `encrypt: true` now requires an explicit passphrase via `provideStorage({ passphrase })` or `SECURE_STORAGE_PASSPHRASE`.
2. Replace scattered `console.*` calls with a Null Object `StorageLogger` (`NOOP_STORAGE_LOGGER` by default, configurable via `provideStorage({ logger })`).
3. Keep entity reads O(1) with `EntityStore.entitySignal(id)` so updating one item never re-evaluates unrelated components — and offload IndexedDB RPC cleanly with `createStorageWorkerHandler`.

```typescript
// storage.worker.ts
import { createStorageWorkerHandler } from '@angular-helpers/storage/worker';

const handler = createStorageWorkerHandler();
self.onmessage = (event) => void handler.handleMessage(event);
```

```typescript
// app.config.ts & feature store
import { provideStorage, type StorageLogger } from '@angular-helpers/storage';
import { EntityStore } from '@angular-helpers/storage/entity-store';

const logger: StorageLogger = {
  warn: (msg, ...args) => telemetry.warn(msg, args),
  error: (msg, ...args) => telemetry.error(msg, args),
};

provideStorage({ passphrase: runtimeSecret, logger });

const users = new EntityStore<string, { id: string; name: string }>({ idKey: 'id' });
const activeUser = users.entitySignal('user-42'); // Only triggers when 'user-42' changes
```

Full release notes & interactive storage demo:
https://gaspar1992.github.io/angular-helpers/blog/angular-helpers-22-7-to-22-11-architecture-and-dx

#Angular #IndexedDB #WebWorkers #Signals #Architecture
