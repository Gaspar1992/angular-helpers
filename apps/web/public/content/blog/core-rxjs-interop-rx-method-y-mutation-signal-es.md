---
title: 'Integrando Signals y RxJS con claridad usando @angular-helpers/core/rxjs-interop'
publishedAt: '2026-12-24'
lang: 'es'
tags: ['core', 'angular', 'rxjs', 'signals', 'zoneless']
package: 'core'
spotlightImage: 'core-rxjs-interop'
excerpt: 'Usa rxMethod() y rxMutationSignal() de @angular-helpers/core/rxjs-interop para combinar Angular Signals con switchMap, debounceTime y cancelación automática de peticiones.'
---

# Integrando Signals y RxJS con claridad usando `@angular-helpers/core/rxjs-interop`

Las aplicaciones modernas con Angular 20–22 priorizan Signals para el estado local y derivado, pero la orquestación asíncrona compleja —búsquedas con debounce, cancelación de peticiones con `switchMap`, reintentos y mutaciones HTTP— sigue siendo el terreno donde RxJS brilla.

`@angular-helpers/core/rxjs-interop` aísla la interoperabilidad con RxJS en un punto de entrada secundario dedicado (manteniendo `rxjs` opcional para `@angular-helpers/core`) y aporta dos primitivas listas para producción: `rxMethod()` y `rxMutationSignal()`.

---

## 1. Pipelines reactivos de efectos secundarios con `rxMethod()`

`rxMethod()` crea una función invocable respaldada por un pipeline de operadores RxJS. Puedes llamarla con un valor simple, una `Signal<T>` de Angular o un `Observable<T>`, dejando que `DestroyRef` gestione la limpieza automáticamente:

```typescript
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { debounceTime, distinctUntilChanged, pipe, switchMap, tap } from 'rxjs';
import { rxMethod } from '@angular-helpers/core/rxjs-interop';

@Injectable({ providedIn: 'root' })
export class CatalogSearchStore {
  private readonly http = inject(HttpClient);
  readonly query = signal('');
  readonly results = signal<string[]>([]);

  readonly loadResults = rxMethod<string>(
    pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((term) => this.http.get<string[]>(`/api/catalog?q=${encodeURIComponent(term)}`)),
      tap((items) => this.results.set(items)),
    ),
  );

  constructor() {
    // Se ejecuta automáticamente cuando cambia query() y se limpia con DestroyRef
    this.loadResults(this.query);
  }
}
```

### Garantías integradas en `rxMethod()`

- **Seguro para SSR**: omite suscripciones y planificación de efectos durante el renderizado en servidor.
- **Cancelación granular**: cada invocación devuelve un `RxMethodRef` con `destroy()`, además del método `destroy()` global del runner.
- **Sin código repetitivo de `Subject` + `takeUntilDestroyed()`**.

---

## 2. Mutaciones imperativas con `HttpClient` mediante `rxMutationSignal()`

Para operaciones de escritura (guardar un formulario, eliminar un registro o confirmar un pedido), `rxMutationSignal()` envuelve cualquier función que devuelva un `Observable<TResult>` o `Promise<TResult>` con señales reactivas (`status`, `isPending`, `value`, `error`) y cancelación automática de peticiones en vuelo:

```typescript
import { Component, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { rxMutationSignal } from '@angular-helpers/core/rxjs-interop';

@Component({
  selector: 'app-profile-editor',
  template: `
    <button (click)="save.mutate({ name: 'Ada' })" [disabled]="save.isPending()">
      {{ save.isPending() ? 'Guardando...' : 'Guardar perfil' }}
    </button>
    @if (save.error()) {
      <p role="alert">Error al guardar. Inténtalo de nuevo.</p>
    }
  `,
})
export class ProfileEditorComponent {
  private readonly http = inject(HttpClient);

  readonly save = rxMutationSignal((payload: { name: string }) =>
    this.http.post<{ ok: boolean }>('/api/profile', payload),
  );
}
```

Llamar a `mutate()` mientras hay una solicitud anterior en curso, invocar `reset()` o destruir el componente cancela automáticamente el `Observable` activo y aborta el `AbortSignal` subyacente.

---

## Primeros pasos

Ambas primitivas forman parte de `@angular-helpers/core` bajo el punto de entrada secundario `@angular-helpers/core/rxjs-interop`, sin instalaciones adicionales si ya utilizas `@angular-helpers/core`.

Consulta la documentación de [rxMethod](https://gaspar1992.github.io/angular-helpers/docs/core/rx-method) y [rxMutationSignal](https://gaspar1992.github.io/angular-helpers/docs/core/rx-mutation-signal).
