---
package: storage
release: 22.9.0
lang: es
title: 'Claves AES-GCM por mensaje con HKDF y transporte lazy en EntityStore con @angular-helpers/storage@22.9.0'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.9.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/storage.png'
tags: ['Angular', 'IndexedDB', 'WebCrypto', 'Signals', 'TypeScript']
---

Cifrar almacenamiento en el cliente suele imponer un dilema: ejecutar PBKDF2 en cada escritura dispara la latencia, pero reutilizar una única clave AES reduce el aislamiento por registro.

`@angular-helpers/storage@22.9.0` resuelve ambos frentes derivando **claves AES-GCM por mensaje mediante HKDF** a partir de una clave maestra PBKDF2 en caché, y añade **transporte lazy y paridad de opciones** en `EntityStore`:

```typescript
import type { ApplicationConfig } from '@angular/core';
import {
  provideStorage,
  withCrypto,
  withIndexedDB,
  withWebStorage,
} from '@angular-helpers/storage';
import { injectEntityStore } from '@angular-helpers/storage/entity-store';

interface Note {
  id: string;
  title: string;
}

export const appConfig: ApplicationConfig = {
  providers: [provideStorage(withWebStorage(), withIndexedDB(), withCrypto())],
};

export function createNoteStore() {
  return injectEntityStore<string, Note>({
    idKey: 'id',
    persistKey: 'notes-v1',
  });
}
```

Puntos clave de arquitectura:

- La derivación HKDF por mensaje evita bloqueos repetidos de PBKDF2 y asigna una clave AES-GCM única a cada payload cifrado.
- `EntityStore` resuelve el transporte de forma perezosa y comparte paridad de configuración con `storageSignal()`.
- `storageResource()` protege `res.value()` con `res.hasValue()` y tipa los loaders con `ResourceLoaderParams`.

Documentación de `@angular-helpers/storage`:
https://gaspar1992.github.io/angular-helpers/docs/storage?utm_source=linkedin&utm_medium=social&utm_campaign=storage-v22.9.0&utm_content=es

#Angular #IndexedDB #WebCrypto #Signals #TypeScript
