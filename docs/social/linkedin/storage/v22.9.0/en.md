---
package: storage
release: 22.9.0
lang: en
title: 'HKDF per-message AES-GCM keys and EntityStore lazy transport in @angular-helpers/storage@22.9.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.9.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/storage.png'
tags: ['Angular', 'IndexedDB', 'WebCrypto', 'Signals', 'TypeScript']
---

Encrypting client-side storage often forces a painful tradeoff: re-running PBKDF2 on every write tanks latency, while reusing a single static AES key weakens per-record isolation.

`@angular-helpers/storage@22.9.0` resolves both issues by deriving **per-message AES-GCM keys via HKDF** from a cached PBKDF2 master key, and brings **lazy transport resolution + storage option parity** to `EntityStore`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideStorage,
  withCrypto,
  withIndexedDB,
  withWebStorage,
} from '@angular-helpers/storage';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface Note {
  id: string;
  title: string;
}

export const appConfig: ApplicationConfig = {
  providers: [provideStorage(withWebStorage(), withIndexedDB(), withCrypto())],
};

export function createNoteStore() {
  return injectEntityStore<string, Note>({
    idKey: 'id',
    persistKey: 'notes-v1',
  });
}
```

Engineering takeaways:

- Per-message HKDF derivation eliminates repeated PBKDF2 stalls while giving every encrypted payload its own derived AES-GCM key.
- `EntityStore` resolves its transport lazily and shares configuration parity with `storageSignal()`.
- `storageResource()` guards `res.value()` safely with `res.hasValue()` and types loaders with `ResourceLoaderParams`.

Explore `@angular-helpers/storage` docs:
https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.9.0&utm_content=en

#Angular #IndexedDB #WebCrypto #Signals #TypeScript
