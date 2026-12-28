---
package: core
release: 22.10.0
lang: es
title: 'Signals bidireccionales de URL, derivedAsync y mutaciones optimistas en @angular-helpers/core@22.10.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.10.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/core.png'
tags: ['Angular', 'Angular22', 'Signals', 'TypeScript', 'SSR']
---

Mantener sincronizados los query params de la URL, el estado asíncrono derivado y los rollbacks optimistas suele requerir `ActivatedRoute`, subjects de RxJS y limpieza manual en `effect()`.

`@angular-helpers/core@22.10.0` incorpora cuatro primitivas de Angular 22 con ejecución **SSR por defecto** (y opt-out explícito con `browserOnly: true`):

- `linkedQueryParam()` en `@angular-helpers/core/router` para estado bidireccional en la URL con batching y parsers (`paramToNumber`, `paramToBoolean`).
- `derivedAsync()` y `rxDerivedAsync()` para derivación asíncrona reactiva con cancelación automática.
- Hooks optimistas (`onMutate`, `onError`, `onSettled`) en `mutationSignal()` con snapshot tipado para rollback.

```typescript
import { Component, signal } from '@angular/core';
import { derivedAsync, mutationSignal } from '@angular-helpers/core';
import { linkedQueryParam, paramToNumber } from '@angular-helpers/core/router';

@Component({
  selector: 'app-catalog-view',
  template: `
    <p>Página: {{ page() }}</p>
    <p>Estado: {{ saveNote.status() }}</p>
  `,
})
export class CatalogViewComponent {
  readonly page = linkedQueryParam('page', {
    parse: paramToNumber({ defaultValue: 1 }),
  });

  readonly summary = derivedAsync(async ({ signal: abortSignal }) => {
    const res = await fetch(`/api/catalog?page=${this.page()}`, { signal: abortSignal });
    return (await res.json()) as { total: number };
  });

  readonly notes = signal<string[]>([]);
  readonly saveNote = mutationSignal(async (text: string) => text.trim(), {
    onMutate: (text) => {
      const prev = this.notes();
      this.notes.set([...prev, text]);
      return prev;
    },
    onError: (_err, _text, prev) => {
      if (prev) this.notes.set(prev);
    },
  });
}
```

Claves de arquitectura:

- El batching en microtareas de `linkedQueryParam()` evita navegaciones duplicadas al cambiar varios filtros a la vez.
- SSR por defecto mantiene vistas consistentes y permite excluir trabajo exclusivo de navegador con `browserOnly: true`.
- Cero antipatrones de escritura en `effect()` para rollbacks optimistas.

Documentación completa de `@angular-helpers/core`:
https://gaspar1992.github.io/angular-helpers/docs/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.10.0&utm_content=es

#Angular #Angular22 #Signals #TypeScript #SSR
