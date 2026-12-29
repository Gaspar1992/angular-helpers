---
title: 'Enrutamiento en Angular orientado a Signals con @angular-helpers/core/router'
publishedAt: '2026-12-25'
lang: 'es'
tags: ['core', 'angular', 'router', 'signals', 'ssr', 'zoneless']
package: 'core'
spotlightImage: 'core-router'
excerpt: 'Reemplaza las suscripciones a ActivatedRoute por primitivas reactivas, síncronas y seguras para SSR de @angular-helpers/core/router: injectParams(), injectQueryParams(), injectRouteData(), injectFragment() e injectNavigationEnd().'
---

# Enrutamiento en Angular orientado a Signals con `@angular-helpers/core/router`

Leer parámetros de ruta, query params, datos resueltos y fragmentos de URL en Angular tradicionalmente implicaba inyectar `ActivatedRoute`, transformar observables con `map()` y convertirlos con `toSignal()`, repitiendo el mismo código en cada componente.

`@angular-helpers/core/router` es un punto de entrada secundario dedicado con `@angular/router` como peer dependency opcional. Expone cinco primitivas de Signals que se inicializan de forma síncrona desde `ActivatedRoute.snapshot`, se mantienen reactivas entre navegaciones, funcionan con seguridad en SSR y se limpian automáticamente con `DestroyRef`.

---

## 1. Parámetros de ruta y consulta tipados sin código repetitivo

`injectParams()` e `injectQueryParams()` aceptan una clave opcional, una función `transform` síncrona y un `defaultValue` para que las señales del componente estén fuertemente tipadas desde el primer render:

```typescript
import { Component, computed } from '@angular/core';
import { injectParams, injectQueryParams } from '@angular-helpers/core/router';

@Component({
  selector: 'app-product-catalog',
  template: `
    <h1>Categoría #{{ categoryId() }}</h1>
    <p>Página {{ page() }} — Búsqueda: {{ query() }}</p>
    <p>{{ summary() }}</p>
  `,
})
export class ProductCatalogComponent {
  readonly categoryId = injectParams('categoryId', { transform: Number, defaultValue: 0 });
  readonly page = injectQueryParams('page', { transform: Number, defaultValue: 1 });
  readonly query = injectQueryParams('q', { defaultValue: '' });

  readonly summary = computed(
    () =>
      `Mostrando página ${this.page()} de la categoría ${this.categoryId()} (${this.query() || 'todos'})`,
  );
}
```

### Ventajas frente a `toSignal(route.paramMap)`

- **Inicialización síncrona**: lee directamente desde `ActivatedRoute.snapshot`, evitando parpadeos con `undefined` en SSR o en el primer pintado.
- **Transformaciones y valores por defecto integrados**: convierte IDs numéricos, booleanos o enumerados en línea sin envoltorios `computed()` adicionales.
- **Limpieza automática**: todas las suscripciones se liberan automáticamente mediante `DestroyRef`.

---

## 2. Datos de ruta resueltos, fragmentos hash y eventos de navegación

El mismo punto de entrada cubre el resto del estado reactivo de Angular Router:

- `injectRouteData(key?, options?)`: sigue los datos estáticos y resueltos de `ActivatedRoute.data`.
- `injectFragment(options?)`: sigue el fragmento hash activo de la URL (`#seccion`) para navegación interna y tablas de contenido.
- `injectNavigationEnd(options?)`: expone el último evento `NavigationEnd` de `Router.events`, inicializado de forma síncrona con `router.url`.

```typescript
import { Component, computed } from '@angular/core';
import { injectFragment, injectNavigationEnd, injectRouteData } from '@angular-helpers/core/router';

@Component({
  selector: 'app-docs-header',
  template: `
    <h1>{{ pageTitle() }}</h1>
    <p>Ruta: {{ currentUrl() }} · Sección: {{ activeSection() }}</p>
  `,
})
export class DocsHeaderComponent {
  readonly pageTitle = injectRouteData('title', { defaultValue: 'Documentación' });
  readonly activeSection = injectFragment({ defaultValue: 'overview' });
  readonly lastNavigation = injectNavigationEnd();

  readonly currentUrl = computed(() => this.lastNavigation()?.urlAfterRedirects ?? '/');
}
```

---

## 3. Tree-shaking limpio mediante punto de entrada secundario

Al aislar `@angular-helpers/core/router` en su propio punto de entrada secundario, las aplicaciones que solo importan utilidades base de `@angular-helpers/core` no cargan código del router, mientras las apps con enrutamiento disfrutan de tipado estricto en Angular 20, 21 y 22 LTS.

Explora toda la referencia en la [documentación de Core](https://gaspar1992.github.io/angular-helpers/docs/core).
