---
package: yjs
release: 22.4.0
lang: es
title: 'Estado colaborativo multi-documento en Angular 22 con YjsDocService y Signals'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/yjs-collaborative-signals-and-multi-doc-di?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.4.0&utm_content=es'
image: 'apps/web/public/assets/social/spotlights/yjs.png'
tags: ['Angular', 'Yjs', 'CRDT', 'Signals', 'LocalFirst']
---

La colaboración en tiempo real con CRDTs de Yjs es potente, pero gestionar a mano los observadores de `Y.Map`, el ciclo de vida de múltiples `Y.Doc` por sala y la detección de cambios en Angular se complica rápido.

`@angular-helpers/yjs@22.4.0` conecta los tipos compartidos de Yjs directamente a Angular Signals y aísla salas multi-documento mediante `YjsDocService`, `provideYjsDoc()` y soporte DI alineado para Angular 20–22:

```typescript
import { Component, inject } from '@angular/core';
import { YJS_DOC, provideYjsDoc, yjsSignal } from '@angular-helpers/yjs';

interface NoteMeta {
  title: string;
  updatedBy: string;
}

@Component({
  selector: 'app-collab-note',
  providers: [provideYjsDoc('roadmap-2026')],
  template: `
    <h2>{{ meta().title }}</h2>
    <button (click)="rename('Plan de Arquitectura Q1')">Renombrar</button>
  `,
})
export class CollabNoteComponent {
  private readonly doc = inject(YJS_DOC);
  readonly meta = yjsSignal<NoteMeta>(this.doc.getMap('meta'), {
    initialValue: { title: 'Sin título', updatedBy: 'anónimo' },
    batching: 'microtask',
  });

  rename(title: string): void {
    this.meta.update((curr) => ({ ...curr, title }));
  }
}
```

Claves de arquitectura:

- `YjsDocService` gestiona documentos por sala (`getDoc`, `hasDoc`, `destroyDoc`) y destruye todos limpiamente en `ngOnDestroy()`.
- `batching: 'microtask'` agrupa ráfagas de actualizaciones remotas CRDT en una sola notificación de Signal.
- Sub-entry points independientes (`@angular-helpers/yjs/websocket`, `/indexeddb`, `/awareness`) para cargar solo lo necesario.

Guía completa y demo colaborativa:
https://gaspar1992.github.io/angular-helpers/blog/yjs-collaborative-signals-and-multi-doc-di?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.4.0&utm_content=es

Prueba la demo interactiva en vivo:
https://gaspar1992.github.io/angular-helpers/demo/yjs?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.4.0&utm_content=es

#Angular #Yjs #CRDT #Signals #LocalFirst
