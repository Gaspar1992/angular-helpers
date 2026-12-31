---
title: 'Compatibilidad con Angular 20-22 LTS y migraciones automáticas con ng-update'
publishedAt: '2026-12-30'
lang: 'es'
tags: ['schematics', 'angular', 'lts', 'migration', 'ng-update', 'cli']
package: 'schematics'
spotlightImage: 'schematics-lts-migrations'
excerpt: 'Cada paquete de @angular-helpers/* soporta Angular 20, 21 y 22 LTS con matrices de compatibilidad verificadas en CI y manifiestos de migración ng-update mediante @angular-helpers/schematics.'
---

# Compatibilidad con Angular 20–22 LTS y migraciones automáticas con `ng-update`

Los equipos empresariales de Angular rara vez actualizan todos sus workspaces el primer día de una versión mayor. Convivir simultáneamente con Angular 20 LTS, Angular 21 y Angular 22 es habitual, y actualizar librerías no debería imponer refactorizaciones manuales frágiles.

Los 9 paquetes estables publicados de `@angular-helpers/*` declaran compatibilidad completa con **Angular 20, 21 y 22 LTS** (`^20.0.0 || ^21.0.0 || ^22.0.0`), verificada automáticamente en CI, junto con manifiestos estandarizados de migración `ng-update` y generadores CLI en `@angular-helpers/schematics`.

---

## 1. Actualizaciones automáticas con `ng update`

Cada paquete declara `"ng-update": { "migrations": "./schematics/migrations.json" }` (y `@angular-helpers/schematics` distribuye `./migrations.json`), validado en cada compilación con `publint`, `attw` y nuestras comprobaciones de integridad de paquetes:

```bash
# Actualiza paquetes y ejecuta migraciones AST automáticas cuando estén disponibles
ng update @angular-helpers/browser-web-apis
ng update @angular-helpers/storage
ng update @angular-helpers/security

# O incorpora Angular Helpers en una app Angular 20-22 con un solo comando
ng add @angular-helpers/schematics
```

Las migraciones automáticas cubren las principales transiciones de API en v22:

- `@angular-helpers/browser-web-apis` (`v22.11.0`): migra la configuración heredada por objeto hacia `provideBrowserWebApis()` componible.
- `@angular-helpers/storage` (`v22.8.0`): actualiza importaciones de puntos de entrada y proveedores componibles de transporte.
- `@angular-helpers/security` (`v22.12.0`): migra hacia características con tree-shaking `provideSecurity(with*())`.

---

## 2. Generación de código para Angular 20, 21 y 22

Con `@angular-helpers/schematics`, los equipos en Angular 20, 21 o 22 pueden generar servicios preparados para SSR/zoneless y signal stores consistentes:

```bash
# Genera un servicio envoltorio de Browser Web API seguro para SSR + spec
ng generate @angular-helpers/schematics:api-service user-location --api=geolocation

# Genera un signal store zoneless respaldado por @angular-helpers/core/state + spec
ng generate @angular-helpers/schematics:signal-store todos --entity=Todo
```

Los signal stores generados se construyen directamente sobre `@angular-helpers/core/state`:

```typescript
import { Injectable, computed } from '@angular/core';
import { patchState, signalState } from '@angular-helpers/core/state';

export interface TodoItem {
  id: string;
  title: string;
  done: boolean;
}

@Injectable({ providedIn: 'root' })
export class TodosStore {
  readonly state = signalState<{ items: TodoItem[] }>({ items: [] });
  readonly remaining = computed(() => this.state.items().filter((item) => !item.done).length);

  add(item: TodoItem): void {
    patchState(this.state, (current) => ({ items: [...current.items, item] }));
  }
}
```

---

## 3. Verificado contra Angular 20, 21 y 22 en CI

Cada pull request compila los paquetes publicables y ejecuta nuestra matriz de compatibilidad Angular LTS (`node scripts/verify-angular-lts.mjs --angular 20|21|22`) frente a TypeScript 5.8, 5.9 y 6.0 para que las actualizaciones sean predecibles en todas las líneas activas de soporte.

Explora la referencia CLI completa en la [documentación de Schematics](https://gaspar1992.github.io/angular-helpers/docs/schematics) o prueba la [demo interactiva de Schematics](https://gaspar1992.github.io/angular-helpers/demo/schematics).
