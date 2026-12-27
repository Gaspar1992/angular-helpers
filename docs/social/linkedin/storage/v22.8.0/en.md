---
package: storage
release: 22.8.0
lang: en
title: 'Composable provideStorage(with*()) and secondary entry points in Angular 22'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/storage.png'
tags: ['Angular', 'IndexedDB', 'TreeShaking', 'Signals', 'Architecture']
---

Three bundle and architecture upgrades shipped in `@angular-helpers/storage@22.8.0`:

1. `provideStorage(...)` now composes tree-shakable features — `withWebStorage()`, `withIndexedDB()`, `withCacheApi()`, `withWorker()`, `withCrypto()`, and `withToon()` — so unused transports and crypto never enter your bundle.
2. Specialized primitives moved to dedicated secondary entry points: `@angular-helpers/storage/entity-store`, `@angular-helpers/storage/offline-sync`, and `@angular-helpers/storage/transports`.
3. `EntityStore` adds lazy versioned signals and `WeakRef` tracking while keeping per-item reads O(1) with `entitySignal(id)`.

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
const activeUser = users.entitySignal('user-42'); // Only triggers when 'user-42' changes
```

Full Storage documentation & API reference:
https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.8.0&utm_content=en

#Angular #IndexedDB #TreeShaking #Signals #Architecture
