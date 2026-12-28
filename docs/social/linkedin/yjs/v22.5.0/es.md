---
package: yjs
release: 22.5.0
lang: es
title: 'Reconciliación incremental de awareness y parcheo recursivo de Y.Array en @angular-helpers/yjs@22.5.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/yjs?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.5.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/yjs.png'
tags: ['Angular', 'Yjs', 'CRDT', 'Signals', 'Colaboración']
---

En aplicaciones colaborativas con Angular, reconstruir toda la lista de presencia o clonar colecciones `Y.Array` completas en cada latido remoto desperdicia CPU y provoca renders innecesarios.

`@angular-helpers/yjs@22.5.0` reconcilia la presencia de forma incremental a partir de deltas (`added`, `updated`, `removed`) en `@angular-helpers/yjs/awareness` y aplica deltas remotos de `Y.YEvent` recursivamente con igualdad estructural:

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

Mejoras de rendimiento en `v22.5.0`:

- Las actualizaciones incrementales mantienen rápidos los signals `users()` y `remoteUsers()` cuando aumenta el tráfico de cursores.
- La reconciliación recursiva de `Y.Array` preserva referencias sin cambios para un `@for` fluido.
- Limpieza automática con `DestroyRef` al desmontar componentes y resincronización al volver a enfocar la pestaña.

Documentación de `@angular-helpers/yjs`:
https://gaspar1992.github.io/angular-helpers/docs/yjs?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.5.0&utm_content=es

#Angular #Yjs #CRDT #Signals #Colaboración
