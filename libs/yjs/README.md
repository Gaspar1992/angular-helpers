# 🤝 @angular-helpers/yjs

Reactive Angular 22+ Signals bridge for Yjs CRDTs — bind `Y.Map`, `Y.Array`, and `Y.Text` directly to Angular Signals with multi-document lifecycle management, WebSocket sync, IndexedDB persistence, Awareness, and UndoManager.

---

## Quick Path

### 1. Installation

```bash
pnpm add @angular-helpers/yjs yjs
ng add @angular-helpers/yjs
```

### 2. Multi-Doc Provider & Signal Usage

```typescript
import { Component, inject } from '@angular/core';
import { YJS_DOC, provideYjsDoc, yjsSignal, injectYjsUndoManager } from '@angular-helpers/yjs';

@Component({
  selector: 'app-collab-note',
  providers: [provideYjsDoc('room-42')],
  template: `
    <p>{{ title() }}</p>
    <button type="button" (click)="undo.undo()" [disabled]="!undo.canUndo()">Undo</button>
  `,
})
export class CollabNoteComponent {
  private readonly doc = inject(YJS_DOC);
  private readonly meta = this.doc.getMap<string>('meta');

  readonly title = yjsSignal<string>(this.meta, { key: 'title', initialValue: 'Untitled' });
  readonly undo = injectYjsUndoManager(this.meta);
}
```

---

## Secondary Entry Points & Primitives

| Primitive / Entry Point                     | Description                                                                                        |
| :------------------------------------------ | :------------------------------------------------------------------------------------------------- |
| `YjsDocService` / `provideYjsDoc(name?)`    | Lifecycle-managed default & named `Y.Doc` registry (`getDoc`, `hasDoc`, `destroyDoc`).             |
| `yjsSignal(yType, options?)`                | Bidirectional Angular `WritableSignal<T>` bound to `Y.Map`, `Y.Array`, `Y.Text`, or a `Y.Map` key. |
| `injectYjsUndoManager(typeScope, options?)` | Signal wrapper over `Y.UndoManager` (`canUndo`, `canRedo`, `undo()`, `redo()`).                    |
| `YjsTextDirective`                          | Two-way binding directive for collaborative `<input>` / `<textarea>` elements.                     |
| `@angular-helpers/yjs/websocket`            | `YjsWebsocketService` with exponential backoff and status signals.                                 |
| `@angular-helpers/yjs/indexeddb`            | `YjsIndexeddbService` for offline-first local CRDT persistence.                                    |
| `@angular-helpers/yjs/awareness`            | Presence & cursor state signals via `YjsAwarenessService`.                                         |

---

## Interactive Documentation & Demo

👉 **[Yjs Docs](https://gaspar1992.github.io/angular-helpers/docs/yjs)**
👉 **[Yjs Collaborative Demo](https://gaspar1992.github.io/angular-helpers/demo/yjs)**

## License

MIT
