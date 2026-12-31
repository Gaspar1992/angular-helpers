---
title: 'Almacenamiento reactivo L1/L2 con Signals, EntityStore y Web Workers en @angular-helpers/storage'
publishedAt: '2026-12-30'
lang: 'es'
tags: ['storage', 'angular', 'signals', 'indexeddb', 'cache-api', 'web-workers']
package: 'storage'
spotlightImage: 'storage'
excerpt: 'Implementa almacenamiento reactivo L1/L2 en Angular 20-22 con provideStorage(with*()), injectStorageSignal(), injectStorageResource(), EntityStore con señales O(1) y persistencia fuera del hilo principal.'
---

# Almacenamiento reactivo L1/L2 con Signals, `EntityStore` y Web Workers en `@angular-helpers/storage`

La persistencia en navegador suele obligar a elegir entre dos compromisos incómodos: `localStorage` es síncrono pero bloquea el hilo principal con cargas grandes, mientras que `IndexedDB` y la `Cache API` son asíncronos y requieren sincronizar manualmente el estado con los componentes.

`@angular-helpers/storage` (`22.9.0`) unifica ambas capas bajo un modelo L1/L2: señales síncronas rápidas en memoria respaldadas por transportes L2 asíncronos componibles, cifrado AES-GCM opcional, serialización TOON y un `EntityStore` reactivo en O(1).

---

## 1. Transportes componibles con `provideStorage(with*())`

El almacenamiento Web Storage en JSON con respaldo en memoria para SSR funciona de serie sin empaquetar IndexedDB, Cache API, workers ni criptografía. Cuando necesites transportes o capacidades adicionales, actívalos explícitamente:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideStorage,
  withCacheApi,
  withCrypto,
  withIndexedDB,
  withToon,
  withWebStorage,
} from '@angular-helpers/storage';

export const appConfig: ApplicationConfig = {
  providers: [
    provideStorage(
      withWebStorage(),
      withIndexedDB(),
      withCacheApi(),
      withCrypto('app-secret-passphrase'),
      withToon(),
    ),
  ],
};
```

Si solicitas `encrypt: true`, `serializer: 'toon'` o un `storageType` no registrado (como `'indexeddb'` o `'cacheapi'`) sin haber añadido el helper `with*()` correspondiente, la librería lanza un error claro en tiempo de ejecución en lugar de degradarse en silencio.

---

## 2. Claves reactivas con `injectStorageSignal()` e `injectStorageResource()`

Tanto `injectStorageSignal()` como `injectStorageResource()` aceptan claves `string` estáticas o claves reactivas `Signal<string>`, recargando automáticamente cuando la clave cambia:

```typescript
import { Component, signal } from '@angular/core';
import { injectStorageResource, injectStorageSignal } from '@angular-helpers/storage';

@Component({
  selector: 'app-preferences',
  template: `
    <p>Tema: {{ theme() }}</p>
    <p>Borrador: {{ draft.resource.value() }}</p>
    <button type="button" (click)="toggleTheme()">Cambiar tema</button>
  `,
})
export class PreferencesComponent {
  readonly docId = signal('draft:1');
  readonly theme = injectStorageSignal<'light' | 'dark'>('app-theme', 'dark');
  readonly draft = injectStorageResource(this.docId, '');

  toggleTheme(): void {
    this.theme.update((current) => (current === 'dark' ? 'light' : 'dark'));
  }
}
```

---

## 3. Entidades en O(1) con `@angular-helpers/storage/entity-store`

Para colecciones persistidas en IndexedDB o Web Storage, `@angular-helpers/storage/entity-store` ofrece `injectEntityStore()` con inmutabilidad al escribir y señales por identificador para que actualizar una entidad no dispare lecturas innecesarias en otros elementos:

```typescript
import { Component } from '@angular/core';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface Product {
  id: string;
  name: string;
}

@Component({
  selector: 'app-catalog',
  template: `
    <p>Destacado: {{ featured()?.name ?? 'Ninguno' }}</p>
    <button type="button" (click)="seed()">Añadir producto</button>
  `,
})
export class CatalogComponent {
  readonly store = injectEntityStore<string, Product>({
    idKey: 'id',
    persistKey: 'products',
    storageOptions: { storageType: 'indexeddb' },
  });

  readonly featured = this.store.entitySignal('p1');

  seed(): void {
    this.store.setOne({ id: 'p1', name: 'Guía de Angular' });
  }
}
```

---

## 4. Persistencia en Web Worker fuera del hilo principal

Para mover escrituras en IndexedDB, compresión TOON y cifrado AES-GCM fuera del hilo de interfaz, conecta el manejador en `storage.worker.ts` y registra `withWorker()` dentro de `provideStorage(...)`:

```typescript
/// <reference lib="webworker" />
import { attachStorageWorker } from '@angular-helpers/storage/worker';

attachStorageWorker();
```

Para colas de mutaciones sin conexión y reenvío al recuperar red, `@angular-helpers/storage/offline-sync` expone `OfflineSyncService` en su propio punto de entrada secundario.

---

## Primeros pasos

```bash
ng add @angular-helpers/storage
```

Consulta la referencia completa en la [documentación de Storage](https://gaspar1992.github.io/angular-helpers/docs/storage) o prueba la [demo interactiva de Storage](https://gaspar1992.github.io/angular-helpers/demo/storage).
