---
package: yjs
release: 22.5.0
lang: en
title: 'Incremental Yjs awareness reconciliation and recursive Y.Array delta patching in @angular-helpers/yjs@22.5.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/yjs?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.5.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/yjs.png'
tags: ['Angular', 'Yjs', 'CRDT', 'Signals', 'Collaboration']
---

In collaborative Angular apps, rebuilding the entire presence roster or cloning whole `Y.Array` collections on every remote heartbeat wastes CPU cycles and causes unnecessary DOM churn.

`@angular-helpers/yjs@22.5.0` reconciles awareness state incrementally from `added`, `updated`, and `removed` client deltas in `@angular-helpers/yjs/awareness` and patches remote `Y.YEvent` deltas recursively with structural equality:

```typescript
import { inject } from '@angular/core';
import { YjsDocService, provideYjsDoc } from '@angular-helpers/yjs';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';
import { Awareness } from 'y-protocols/awareness';

interface Presence {
  name: string;
  color: string;
}

export const docProviders = [provideYjsDoc('design-board')];

export function useBoardPresence() {
  const docs = inject(YjsDocService);
  const awareness = new Awareness(docs.getDoc('design-board'));
  return injectYjsAwareness<Presence>(awareness);
}
```

Performance wins in `v22.5.0`:

- Incremental roster updates keep `users()` and `remoteUsers()` fast as cursor heartbeats scale up.
- Recursive `Y.Array` delta reconciliation preserves unchanged object references for smooth `@for` tracking.
- Automatic `DestroyRef` cleanup clears local presence when components unmount and resyncs when tabs regain visibility.

Explore `@angular-helpers/yjs` docs:
https://gaspar1992.github.io/angular-helpers/docs/yjs?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.5.0&utm_content=en

#Angular #Yjs #CRDT #Signals #Collaboration
