# 🤝 @angular-helpers/yjs

Reactive Angular 20–22 Signals bridge for Yjs CRDTs — bind `Y.Map`, `Y.Array`, and `Y.Text` directly to Angular Signals with multi-document lifecycle management, WebSocket sync, IndexedDB persistence, Awareness, and UndoManager.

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

| Primitive / Entry Point                            | Description                                                                                                                    |
| :------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| `YjsDocService` / `provideYjsDoc(name?, options?)` | Lifecycle-managed default & named `Y.Doc` registry with reference-counted teardown (`getDoc`, `hasDoc`, `destroyDoc`).         |
| `yjsSignal`                                        | Bidirectional Angular `WritableSignal` bound to `Y.Map`, `Y.Array`, or `Y.Text` shared types.                                  |
| `injectYjsUndoManager`                             | Signal wrapper over `Y.UndoManager` (`canUndo`, `canRedo`, `undo()`, `redo()`).                                                |
| `YjsTextDirective`                                 | Two-way binding directive for collaborative `<input>` / `<textarea>` elements.                                                 |
| `@angular-helpers/yjs/websocket`                   | `injectYjsWebsocket` adapter for `y-websocket` with connection status and sync signals.                                        |
| `@angular-helpers/yjs/indexeddb`                   | `injectYjsIndexeddb` adapter for offline-first local CRDT persistence and hydration signals.                                   |
| `@angular-helpers/yjs/broadcast-channel`           | `injectYjsBroadcastChannel` zero-dependency cross-tab `Y.Doc` sync over native `BroadcastChannel` with state-vector handshake. |
| `@angular-helpers/yjs/awareness`                   | SSR-safe presence & cursor state signals via `injectYjsAwareness`.                                                             |

---

## Interactive Documentation & Demo

👉 **[Yjs Docs](https://gaspar1992.github.io/angular-helpers/docs/yjs)**
👉 **[Yjs Collaborative Demo](https://gaspar1992.github.io/angular-helpers/demo/yjs)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
