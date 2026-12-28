---
package: core
release: 22.9.0-router
lang: es
title: 'Enrutamiento con Signals en Angular sin boilerplate de ActivatedRoute'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-router-signal-primitives?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-router&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/core-router.png'
tags: ['Angular', 'Angular22', 'Signals', 'Router', 'TypeScript']
---

¿Sigues inyectando `ActivatedRoute` y pasando `paramMap` por `toSignal()` en cada componente con rutas?

`@angular-helpers/core/router` encapsula el estado de navegación en cinco primitivas reactivas seguras en SSR — `injectParams()`, `injectQueryParams()`, `injectRouteData()`, `injectFragment()` e `injectNavigationEnd()` — inicializadas síncronamente desde `ActivatedRoute.snapshot`, con transformaciones integradas y limpieza automática mediante `DestroyRef`:

```typescript
import { Component, computed } from '@angular/core';
import { injectParams, injectQueryParams, injectFragment } from '@angular-helpers/core/router';

@Component({
  selector: 'app-product-catalog',
  template: `
    <h1>Categoría #{{ categoryId() }}</h1>
    <p>Página {{ page() }} · Sección {{ section() }}</p>
    <p>{{ summary() }}</p>
  `,
})
export class ProductCatalogComponent {
  readonly categoryId = injectParams('categoryId', { transform: Number, defaultValue: 0 });
  readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
  readonly section = injectFragment({ defaultValue: 'overview' });

  readonly summary = computed(() => `Categoría ${this.categoryId()} — Página ${this.page()}`);
}
```

Por qué elegir `@angular-helpers/core/router`:

- Sin parpadeos `undefined` en el primer render ni en SSR gracias a la lectura síncrona del snapshot.
- Dependencia opcional de `@angular/router` aislada en un punto de entrada secundario para un tree-shaking limpio.
- Compatible con Angular 20, 21 y 22 LTS.

Guía completa y ejemplos:
https://gaspar1992.github.io/angular-helpers/blog/core-router-signal-primitives?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-router&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-router&utm_content=es

#Angular #Angular22 #Signals #Router #TypeScript
