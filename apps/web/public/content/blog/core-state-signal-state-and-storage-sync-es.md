---
title: 'Estado reactivo profundo con Signals y persistencia sin código repetitivo: @angular-helpers/core/state'
publishedAt: '2027-01-02'
lang: 'es'
tags: ['core', 'angular', 'state', 'signals', 'zoneless', 'ssr']
package: 'core'
spotlightImage: 'core-state'
excerpt: 'Construye stores ligeros y profundamente reactivos con Signals en Angular 20-22 usando signalState(), patchState(), withStorageSync(), withAsyncStorageSync() y actualizadores de entidades componibles de @angular-helpers/core/state.'
---

# Estado reactivo profundo con Signals y persistencia sin código repetitivo: `@angular-helpers/core/state`

Cuando una funcionalidad supera un puñado de campos `signal()` independientes, los equipos suelen enfrentarse a una brecha incómoda: conectar manualmente selectores `computed()` anidados, actualizaciones inmutables y sincronización con `localStorage`, o introducir una abstracción de store pesada con acciones, reducers y ceremonia adicional.

`@angular-helpers/core/state` es un punto de entrada secundario con tree-shaking disponible en `@angular-helpers/core@22.11.0` que cierra esa brecha para aplicaciones Angular 20–22 zoneless. Te ofrece árboles de señales de solo lectura profundamente reactivos con `signalState()`, actualizaciones inmutables atómicas con `patchState()`, persistencia síncrona y asíncrona segura para SSR con `withStorageSync()` y `withAsyncStorageSync()`, y actualizadores componibles para colecciones normalizadas, todo sin dependencias externas de gestión de estado:

```bash
npm install @angular-helpers/core
```

---

## 1. Estado anidado de grano fino: `signalState()` y `patchState()`

`signalState()` envuelve un objeto de estado plano en un `SignalState<T>` de solo lectura donde cada propiedad de objeto plano anidada se expone de forma diferida como su propio `DeepSignal`. Los consumidores leen hojas de grano fino como `state.pagination.page()` sin disparar recálculos no relacionados, mientras todas las escrituras pasan por `patchState()` en una única actualización atómica:

```typescript
import { Injectable } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

interface CatalogFilterState {
  query: string;
  pagination: {
    page: number;
    pageSize: number;
  };
}

@Injectable({ providedIn: 'root' })
export class CatalogFilterStore {
  readonly state = signalState<CatalogFilterState>({
    query: '',
    pagination: { page: 1, pageSize: 25 },
  });

  // Lecturas anidadas de grano fino:
  // this.state.query()
  // this.state.pagination.page()

  setQuery(query: string): void {
    patchState(this.state, { query }, (current) => ({
      pagination: { ...current.pagination, page: 1 },
    }));
  }

  nextPage(): void {
    patchState(this.state, (current) => ({
      pagination: { ...current.pagination, page: current.pagination.page + 1 },
    }));
  }
}
```

### Por qué `signalState()` + `patchState()` funciona tan bien en aplicaciones zoneless

- **Solo lectura por defecto**: los consumidores pueden leer cualquier rama como `Signal` sin llamar por accidente a `.set()` o `.update()` fuera del store propietario.
- **Una sola emisión atómica**: pasar múltiples objetos parciales y funciones `(state) => Partial<T>` a `patchState()` los combina secuencialmente y confirma una sola vez, omitiendo la emisión por completo cuando todos los valores aplicados son iguales según `Object.is`.
- **Sin contexto de inyección obligatorio**: `signalState()` y `patchState()` funcionan por igual en servicios, componentes y pruebas unitarias, con total seguridad en SSR.

---

## 2. Persistencia segura para SSR: `withStorageSync()` y `withAsyncStorageSync()`

Persistir preferencias de usuario o borradores de filtros suele implicar protegerse frente a SSR (`window` no existe en el servidor), capturar errores `QuotaExceededError` o JSON corrupto, y conectar un `effect()` de Angular para mantener el almacenamiento sincronizado.

`withStorageSync()` gestiona adaptadores síncronos (`localStorage`, `sessionStorage` o cualquier `StateStorageAdapter` con `{ getItem, setItem, removeItem? }`), mientras `withAsyncStorageSync()` apunta a adaptadores asíncronos (`AsyncStateStorageAdapter`) o backends estructurales `StateStorageTransport` como IndexedDB o los transportes de `@angular-helpers/storage`:

```typescript
import { Injectable } from '@angular/core';
import {
  patchState,
  signalState,
  withAsyncStorageSync,
  withStorageSync,
  type AsyncStateStorageAdapter,
} from '@angular-helpers/core/state';

@Injectable({ providedIn: 'root' })
export class WorkspacePreferencesStore {
  readonly state = signalState({
    theme: 'light' as 'light' | 'dark',
    sidebarCollapsed: false,
    transientBanner: '',
  });

  // Hidratación síncrona desde localStorage + persistencia automática (no-op en SSR)
  readonly localSync = withStorageSync(this.state, {
    key: 'app:workspace-preferences',
    select: (s) => ({ theme: s.theme, sidebarCollapsed: s.sidebarCollapsed }),
    onError: (err, op) => console.warn(`Storage sync ${op} failed:`, err),
  });

  toggleTheme(): void {
    patchState(this.state, (s) => ({
      theme: s.theme === 'light' ? ('dark' as const) : ('light' as const),
    }));
  }
}

export function attachAsyncDraftSync(
  adapter: AsyncStateStorageAdapter,
  draft = signalState({ title: '', body: '' }),
) {
  return withAsyncStorageSync(draft, {
    key: 'app:article-draft',
    storage: adapter,
    onError: (err, op) => console.warn(`Async storage ${op} failed:`, err),
  });
}
```

Ambos helpers devuelven un manejador de control (`StorageSyncRef` / `AsyncStorageSyncRef`) que expone `hydrate()`, `persist()`, `clear()` y `destroy()` para forzar una rehidratación, limpiar claves persistidas al cerrar sesión o detener el efecto de persistencia explícitamente. En el servidor, ambos devuelven manejadores seguros sin efecto y sin tocar globales del navegador.

---

## 3. Colecciones normalizadas componibles: actualizadores y selectores de entidades

Para stores con colecciones intensivas, `@angular-helpers/core/state` ofrece helpers puros `PartialStateUpdater` que encajan directamente en `patchState()`, junto con selectores `computed()` de grano fino (`selectEntities`, `selectEntityCount` y `selectEntityById`). Usa `entityConfig()` cuando necesites una función `selectId` personalizada o múltiples colecciones con nombre en un mismo store:

```typescript
import { Injectable } from '@angular/core';
import {
  addEntity,
  entityConfig,
  initialEntityState,
  patchState,
  removeEntity,
  selectEntities,
  selectEntityById,
  selectEntityCount,
  signalState,
  updateEntity,
  upsertEntity,
} from '@angular-helpers/core/state';

interface Task {
  readonly code: string;
  readonly title: string;
  readonly completed: boolean;
}

const taskConfig = entityConfig<Task, 'tasks'>({
  collection: 'tasks',
  selectId: (task) => task.code,
});

@Injectable({ providedIn: 'root' })
export class TaskBoardStore {
  readonly state = signalState({
    ...initialEntityState(taskConfig),
    selectedCode: null as string | null,
  });

  readonly tasks = selectEntities(this.state, taskConfig);
  readonly totalTasks = selectEntityCount(this.state, taskConfig);
  readonly selectedTask = selectEntityById(this.state, this.state.selectedCode, taskConfig);

  add(task: Task): void {
    patchState(this.state, addEntity(task, taskConfig));
  }

  rename(code: string, title: string): void {
    patchState(this.state, updateEntity({ id: code, changes: { title } }, taskConfig));
  }

  save(task: Task): void {
    patchState(this.state, upsertEntity(task, taskConfig));
  }

  remove(code: string): void {
    patchState(this.state, removeEntity(code, taskConfig));
  }
}
```

Como `selectEntities()` y `selectEntityCount()` leen las señales hoja `ids` y `entityMap` directamente desde `SignalState`, actualizar campos no relacionados como `selectedCode` nunca fuerza el recálculo de la colección.

---

## Explora la documentación y la demo interactiva

- Referencia de API: [`signalState`](https://gaspar1992.github.io/angular-helpers/docs/core/signal-state), [`patchState`](https://gaspar1992.github.io/angular-helpers/docs/core/patch-state) y [`withStorageSync`](https://gaspar1992.github.io/angular-helpers/docs/core/with-storage-sync)
- Playground en vivo: prueba la [demo interactiva de `@angular-helpers/core`](/demo/core)
