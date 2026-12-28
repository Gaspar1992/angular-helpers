---
package: core
release: 22.9.0-rxjs-interop
lang: es
title: 'Orquestación limpia de Signals + RxJS con rxMethod() y rxMutationSignal()'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/core-rxjs-interop-rx-method-and-mutation-signal?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-rxjs-interop&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/core-rxjs-interop.png'
tags: ['Angular', 'Angular22', 'Signals', 'RxJS', 'TypeScript']
---

Los Signals simplifican el estado síncrono de la interfaz, mientras que RxJS sigue siendo imbatible para búsquedas con debounce, cancelación con `switchMap` y flujos de `HttpClient`.

`@angular-helpers/core/rxjs-interop` une ambos mundos en un punto de entrada secundario aislado mediante `rxMethod()` y `rxMutationSignal()`, seguros en SSR, listos para zoneless y con limpieza automática vía `DestroyRef`:

```typescript
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { debounceTime, distinctUntilChanged, pipe, switchMap, tap } from 'rxjs';
import { rxMethod, rxMutationSignal } from '@angular-helpers/core/rxjs-interop';

@Injectable({ providedIn: 'root' })
export class CatalogStore {
  private readonly http = inject(HttpClient);
  readonly items = signal<string[]>([]);

  readonly search = rxMethod<string>(
    pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((q) => this.http.get<string[]>(`/api/catalog?q=${encodeURIComponent(q)}`)),
      tap((results) => this.items.set(results)),
    ),
  );

  readonly saveItem = rxMutationSignal((name: string) =>
    this.http.post<{ ok: boolean }>('/api/catalog', { name }),
  );
}
```

Puntos clave de arquitectura:

- `rxMethod()` acepta valores planos, `Signal<T>` u `Observable<T>` sin crear `Subject` manuales.
- `rxMutationSignal()` expone signals `status`, `isPending`, `value` y `error`, cancelando peticiones previas en vuelo automáticamente.
- Mantiene `rxjs` como dependencia opcional para proyectos que solo usan `@angular-helpers/core`.

Guía completa y ejemplos:
https://gaspar1992.github.io/angular-helpers/blog/core-rxjs-interop-rx-method-and-mutation-signal?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-rxjs-interop&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/core?utm_source=linkedin&utm_medium=social&utm_campaign=core-v22.9.0-rxjs-interop&utm_content=es

#Angular #Angular22 #Signals #RxJS #TypeScript
