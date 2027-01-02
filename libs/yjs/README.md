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

| Primitive / Entry Point                            | Description                                                                                                                                                                         |
| :------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `YjsDocService` / `provideYjsDoc(name?, options?)` | Lifecycle-managed default & named `Y.Doc` registry with reference-counted teardown (`getDoc`, `hasDoc`, `destroyDoc`).                                                              |
| `yjsSignal`                                        | Bidirectional Angular `WritableSignal` bound to `Y.Map`, `Y.Array`, or `Y.Text` shared types.                                                                                       |
| `injectYjsUndoManager`                             | Signal wrapper over `Y.UndoManager` (`canUndo`, `canRedo`, `undo()`, `redo()`).                                                                                                     |
| `YjsTextDirective`                                 | Two-way binding directive for collaborative `<input>` / `<textarea>` elements.                                                                                                      |
| `@angular-helpers/yjs/websocket`                   | `injectYjsWebsocket` adapter for `y-websocket` with connection status and sync signals.                                                                                             |
| `@angular-helpers/yjs/indexeddb`                   | `injectYjsIndexeddb` adapter for offline-first local CRDT persistence and hydration signals.                                                                                        |
| `@angular-helpers/yjs/broadcast-channel`           | `injectYjsBroadcastChannel` zero-dependency cross-tab `Y.Doc` sync over native `BroadcastChannel` with state-vector handshake.                                                      |
| `@angular-helpers/yjs/awareness`                   | SSR-safe presence & cursor state signals via `injectYjsAwareness`.                                                                                                                  |
| `@angular-helpers/yjs/transfer-state`              | Opt-in SSR-to-browser `Y.Doc` snapshot hydration via Angular `TransferState` (`injectYjsTransferState`, `provideYjsTransferState`, `encodeYjsDocSnapshot`, `decodeYjsDocSnapshot`). |

### 3. SSR Hydration with `@angular-helpers/yjs/transfer-state`

Transfer a server-populated `Y.Doc` snapshot to the browser synchronously via Angular `TransferState` before `yjsSignal` reads initial values or client transports (`injectYjsWebsocket`, `injectYjsIndexeddb`, `injectYjsBroadcastChannel`) connect:

```typescript
import { Component, inject } from '@angular/core';
import { YJS_DOC, provideYjsDoc, yjsSignal } from '@angular-helpers/yjs';
import { injectYjsTransferState } from '@angular-helpers/yjs/transfer-state';
import { injectYjsWebsocket } from '@angular-helpers/yjs/websocket';

@Component({
  selector: 'app-ssr-doc',
  providers: [provideYjsDoc('room-42')],
  template: `<p>{{ title() }}</p>`,
})
export class SsrDocComponent {
  private readonly doc = inject(YJS_DOC);

  // On SSR: serializes Y.Doc via TransferState.onSerialize right before HTML emission.
  // In browser: hydrates synchronously using YJS_TRANSFER_STATE_ORIGIN before yjsSignal reads.
  readonly transfer = injectYjsTransferState({ key: 'yjs:room-42', maxBytes: 256 * 1024 });

  readonly title = yjsSignal<string>(this.doc.getMap<string>('meta'), {
    key: 'title',
    initialValue: 'Untitled',
  });

  // Subsequent live sync updates merge cleanly with the hydrated CRDT state.
  readonly ws = injectYjsWebsocket('wss://collab.example.com', 'room-42');
}
```

You can also wire hydration via DI alongside `provideYjsDoc` in `ApplicationConfig` or route `providers`:

```typescript
import { provideYjsDoc } from '@angular-helpers/yjs';
import { provideYjsTransferState } from '@angular-helpers/yjs/transfer-state';

export const routeProviders = [
  provideYjsDoc('room-42'),
  provideYjsTransferState({ key: 'yjs:room-42', maxBytes: 256 * 1024 }, 'room-42'),
];
```

---

## Interactive Documentation & Demo

👉 **[Yjs Docs](https://gaspar1992.github.io/angular-helpers/docs/yjs)**
👉 **[Yjs Collaborative Demo](https://gaspar1992.github.io/angular-helpers/demo/yjs)**

- **[Blog & Guides (EN)](https://gaspar1992.github.io/angular-helpers/blog)** · **[Documentación y guías en español (ES)](https://gaspar1992.github.io/angular-helpers/es)**
- **Feeds**: [RSS (EN)](https://gaspar1992.github.io/angular-helpers/rss.xml) · [RSS (ES)](https://gaspar1992.github.io/angular-helpers/rss-es.xml) · [JSON Feed](https://gaspar1992.github.io/angular-helpers/feed.json)

## License

MIT
