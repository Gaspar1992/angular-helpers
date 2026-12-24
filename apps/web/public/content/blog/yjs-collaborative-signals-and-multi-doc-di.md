---
title: 'Collaborative Angular Apps with @angular-helpers/yjs: Signals and Multi-Doc DI'
publishedAt: '2026-12-19'
tags: ['yjs', 'crdt', 'angular', 'signals', 'collaboration', 'offline-first']
package: 'yjs'
excerpt: 'Learn how @angular-helpers/yjs bridges Yjs CRDT shared types directly to Angular Signals, manages multi-document rooms with YjsDocService and provideYjsDoc(), and wires WebSocket sync and IndexedDB persistence.'
---

# Collaborative Angular Apps with `@angular-helpers/yjs`: Signals and Multi-Doc DI

Building real-time, conflict-free collaboration in Angular typically means juggling two mental models: imperative CRDT observers (`yMap.observe(...)`, `yArray.observe(...)`) on one side and Angular's reactive signal graph on the other.

`@angular-helpers/yjs` bridges those two worlds cleanly. It binds Yjs shared types (`Y.Map`, `Y.Array`, `Y.Text`) directly to Angular `WritableSignal`s, handles `DestroyRef` cleanup automatically, and scopes multi-document rooms through Angular Dependency Injection.

---

## 1. Multi-Document Lifecycle Management with `YjsDocService` and `provideYjsDoc()`

Real collaborative applications rarely live inside a single global `Y.Doc`. Users switch between workspaces, notes, or whiteboards, and each room needs an isolated `Y.Doc` that gets destroyed cleanly when no longer needed.

`YjsDocService` manages both a default shared document and named room documents (`getDoc(name)`, `hasDoc(name)`, `destroyDoc(name)`), and automatically destroys all managed documents in `ngOnDestroy()`.

Use `provideYjsDoc(name?, options?)` at the component or route level to bind `YJS_DOC` to a specific room. Active injectors sharing the same room name are reference-counted automatically—the underlying `Y.Doc` stays alive while any consumer injector is active and is destroyed and evicted from `YjsDocService` when the last injector tears down (pass `{ autoDestroy: false }` to keep a room alive across navigations):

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
    <p>Last edited by: {{ meta().updatedBy }}</p>
    <button (click)="rename('Q1 Architecture Plan')">Rename</button>
  `,
})
export class CollabNoteComponent {
  private readonly doc = inject(YJS_DOC);
  readonly meta = yjsSignal<NoteMeta>(this.doc.getMap('meta'), {
    initialValue: { title: 'Untitled Note', updatedBy: 'anonymous' },
    batching: 'microtask',
  });

  rename(title: string): void {
    this.meta.update((current) => ({ ...current, title }));
  }
}
```

### Architecture Tradeoffs to Know

- **Bidirectional reconciliation**: Calling `meta.set(...)` or `meta.update(...)` reconciles diffs into the underlying `Y.Map` inside a Yjs transaction, preserving nested CRDT types instead of clobbering concurrent edits.
- **Update batching**: Under bursty remote sync, setting `batching: 'microtask'` or `'animationFrame'` consolidates rapid remote CRDT events into a single Angular signal notification.
- **Automatic teardown**: Observers detach automatically via `DestroyRef` when the component is destroyed.

---

## 2. Collaborative Undo/Redo and Text Binding

`@angular-helpers/yjs` also ships:

- `yjsSignal(yArray)` and `yjsSignal(yText)` for lists and rich/plain text.
- `injectYjsUndoManager(scope)` wrapping `Y.UndoManager` with reactive `canUndo()` and `canRedo()` signals plus `undo()` / `redo()` methods.
- `YjsTextDirective` for binding collaborative `Y.Text` directly to `<input>` and `<textarea>` elements while preserving cursor positions.

---

## 3. Modular Sync & Persistence Sub-Entry Points

Sync transports and persistence adapters live in dedicated tree-shakable secondary entry points so you only ship what you use:

- `@angular-helpers/yjs/websocket` — `injectYjsWebsocket` with connection status and sync signals.
- `@angular-helpers/yjs/indexeddb` — `injectYjsIndexeddb` for offline-first local CRDT persistence and hydration signals.
- `@angular-helpers/yjs/awareness` — `injectYjsAwareness` for SSR-safe live user presence and cursor state.

---

## Getting Started

```bash
ng add @angular-helpers/yjs
```

Explore the [Yjs documentation](https://gaspar1992.github.io/angular-helpers/docs/yjs) or try the [interactive Yjs collaborative demo](https://gaspar1992.github.io/angular-helpers/demo/yjs).
