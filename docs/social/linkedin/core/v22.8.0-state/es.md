---
package: core
release: 22.8.0-state
lang: es
title: 'Estado reactivo profundo con Signals y sincronización SSR-safe en @angular-helpers/core/state'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-signal-state-and-storage-sync?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0-state&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/core-state.png'
tags: ['Angular', 'Angular22', 'Signals', 'StateManagement', 'TypeScript']
---

¿Necesitas estado reactivo de solo lectura con persistencia en almacenamiento local en Angular 22 sin introducir boilerplate pesado?

`@angular-helpers/core/state` ofrece un punto de entrada secundario ligero y tree-shakable con `signalState()`, `patchState()`, `withStorageSync()` y tipado `DeepSignal<T>` para árboles de objetos anidados:

```typescript
import { Injectable } from '@angular/core';
import {
  type DeepSignal,
  patchState,
  signalState,
  withStorageSync,
} from '@angular-helpers/core/state';

interface FilterState {
  query: string;
  pagination: { page: number; pageSize: number };
}

@Injectable({ providedIn: 'root' })
export class FilterStore {
  readonly state = signalState<FilterState>({
    query: '',
    pagination: { page: 1, pageSize: 25 },
  });

  readonly pagination: DeepSignal<FilterState['pagination']> = this.state.pagination;
  readonly sync = withStorageSync(this.state, { key: 'catalog-filters' });

  setQuery(query: string): void {
    patchState(this.state, { query }, (s) => ({
      pagination: { ...s.pagination, page: 1 },
    }));
  }
}
```

Por qué elegir `@angular-helpers/core/state`:

- Lecturas granulares con `DeepSignal` (`state.pagination.page()`) para actualizar solo lo necesario en plantillas y `computed()`.
- `patchState()` combina múltiples objetos parciales o funciones actualizadoras en una única escritura atómica.
- `withStorageSync()` hidrata y persiste en adaptadores síncronos o asíncronos degradando de forma segura en SSR.

Guía completa y ejemplos:
https://gaspar1992.github.io/angular-helpers/blog/core-signal-state-and-storage-sync?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0-state&utm_content=es

#Angular #Angular22 #Signals #StateManagement #TypeScript
