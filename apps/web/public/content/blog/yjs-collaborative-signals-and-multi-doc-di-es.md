---
title: 'Aplicaciones colaborativas en Angular con @angular-helpers/yjs: Signals e inyección multi-documento'
publishedAt: '2026-12-30'
lang: 'es'
tags: ['yjs', 'crdt', 'angular', 'signals', 'collaboration', 'offline-first']
package: 'yjs'
spotlightImage: 'yjs'
excerpt: 'Descubre cómo @angular-helpers/yjs conecta tipos compartidos CRDT de Yjs directamente a Angular Signals, gestiona salas multi-documento con YjsDocService y provideYjsDoc(), y enlaza sincronización WebSocket y persistencia IndexedDB.'
---

# Aplicaciones colaborativas en Angular con `@angular-helpers/yjs`: Signals e inyección multi-documento

Construir colaboración en tiempo real sin conflictos en Angular suele obligar a coordinar dos modelos mentales distintos: observadores CRDT imperativos (`yMap.observe(...)`, `yArray.observe(...)`) por un lado y el grafo reactivo de Signals de Angular por otro.

`@angular-helpers/yjs` une ambos mundos de forma limpia. Vincula tipos compartidos de Yjs (`Y.Map`, `Y.Array`, `Y.Text`) directamente a `WritableSignal` de Angular, gestiona la limpieza automática vía `DestroyRef` y delimita salas multi-documento mediante la inyección de dependencias de Angular.

---

## 1. Ciclo de vida multi-documento con `YjsDocService` y `provideYjsDoc()`

Las aplicaciones colaborativas reales rara vez viven dentro de un único `Y.Doc` global. Los usuarios cambian entre espacios de trabajo, notas o pizarras, y cada sala necesita un `Y.Doc` aislado que se destruya correctamente al dejar de usarse.

`YjsDocService` gestiona tanto un documento compartido por defecto como documentos por sala (`getDoc(name)`, `hasDoc(name)`, `destroyDoc(name)`), y destruye automáticamente todos los documentos administrados en `ngOnDestroy()`.

Usa `provideYjsDoc(name?, options?)` a nivel de componente o ruta para vincular `YJS_DOC` a una sala concreta. Los inyectores activos que comparten el mismo nombre de sala se contabilizan por referencia automáticamente: el `Y.Doc` subyacente permanece vivo mientras exista algún consumidor activo y se destruye al desmontarse el último inyector (pasa `{ autoDestroy: false }` para mantener una sala activa entre navegaciones):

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
    <p>Última edición por: {{ meta().updatedBy }}</p>
    <button type="button" (click)="rename('Plan de arquitectura Q1')">Renombrar</button>
  `,
})
export class CollabNoteComponent {
  private readonly doc = inject(YJS_DOC);
  readonly meta = yjsSignal<NoteMeta>(this.doc.getMap('meta'), {
    initialValue: { title: 'Nota sin título', updatedBy: 'anonymous' },
    batching: 'microtask',
  });

  rename(title: string): void {
    this.meta.update((current) => ({ ...current, title }));
  }
}
```

### Decisiones de arquitectura clave

- **Reconciliación bidireccional**: llamar a `meta.set(...)` o `meta.update(...)` aplica diferencias sobre el `Y.Map` dentro de una transacción Yjs, preservando tipos CRDT anidados en lugar de sobrescribir ediciones concurrentes.
- **Agrupación de actualizaciones**: ante ráfagas de sincronización remota, configurar `batching: 'microtask'` o `'animationFrame'` consolida múltiples eventos CRDT en una sola notificación de señal de Angular.
- **Limpieza automática**: los observadores se desconectan automáticamente mediante `DestroyRef` al destruirse el componente.

---

## 2. Deshacer/rehacer colaborativo y enlace de texto

`@angular-helpers/yjs` también incluye:

- `yjsSignal(yArray)` y `yjsSignal(yText)` para listas y texto plano o enriquecido.
- `injectYjsUndoManager(scope)` envolviendo `Y.UndoManager` con señales reactivas `canUndo()` y `canRedo()` más métodos `undo()` / `redo()`.
- `YjsTextDirective` para enlazar `Y.Text` colaborativo directamente a `<input>` y `<textarea>` preservando la posición del cursor.

---

## 3. Puntos de entrada secundarios para sincronización y persistencia

Los transportes de sincronización y adaptadores de persistencia viven en puntos de entrada secundarios con tree-shaking para que solo empaquetes lo que utilizas:

- `@angular-helpers/yjs/websocket` — `injectYjsWebsocket` con señales de estado de conexión y sincronización.
- `@angular-helpers/yjs/indexeddb` — `injectYjsIndexeddb` para persistencia CRDT local offline-first y señales de hidratación.
- `@angular-helpers/yjs/awareness` — `injectYjsAwareness` para presencia de usuarios en vivo y estado de cursores seguro para SSR.

---

## Primeros pasos

```bash
ng add @angular-helpers/yjs
```

Explora la [documentación de Yjs](https://gaspar1992.github.io/angular-helpers/docs/yjs) o prueba la [demo interactiva colaborativa de Yjs](https://gaspar1992.github.io/angular-helpers/demo/yjs).
