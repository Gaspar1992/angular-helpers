---
package: core
release: 22.8.0
lang: es
title: 'Cómo rastrear el valor anterior de un Signal en Angular 22 sin effect()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-signal-primitives-previous-signal-and-worker-pool?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/core.png'
tags: ['Angular', 'Angular22', 'Signals', 'TypeScript', 'DesarrolloWeb']
---

¿Cómo rastreas el valor anterior de un Signal en Angular sin recurrir a `effect()`?

Usar `effect()` para copiar el valor anterior en otro signal escribible introduce desfases asíncronos y código repetitivo. En `@angular-helpers/core@22.8.0`, `previousSignal()` resuelve este caso directamente sobre `linkedSignal()` y `computed()`, manteniéndose 100% síncrono dentro del grafo reactivo, ahora junto con tokens DI centralizados de navegador y soporte de `{ injector }`.

Combínalo con `debouncedSignal()` e `injectPlatform()` para estado zoneless y seguro en SSR:

```typescript
import { Component, computed, signal } from '@angular/core';
import { debouncedSignal, previousSignal, injectPlatform } from '@angular-helpers/core';

@Component({
  selector: 'app-price-ticker',
  template: `
    <p>Actual: {{ debounced() }} (Anterior: {{ prev() ?? '—' }})</p>
    <p>Delta: {{ delta() }}</p>
  `,
})
export class PriceTickerComponent {
  readonly raw = signal(100);
  readonly debounced = debouncedSignal(this.raw, 200);
  readonly prev = previousSignal(this.debounced);
  readonly platform = injectPlatform();

  readonly delta = computed(() => {
    const p = this.prev();
    return p === undefined ? 0 : this.debounced() - p;
  });
}
```

Puntos clave de arquitectura:

- Estado derivado puro: sin frames intermedios desactualizados.
- Evita escribir en signals dentro de `effect()`.
- Limpieza automática con `DestroyRef` para temporizadores e `injectWorkerPool()`, más soporte explícito de `{ injector }`.

Guía completa y ejemplos:
https://gaspar1992.github.io/angular-helpers/blog/core-signal-primitives-previous-signal-and-worker-pool?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.8.0&utm_content=es

#Angular #Angular22 #Signals #TypeScript #DesarrolloWeb
