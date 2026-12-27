---
package: yjs
release: 22.4.0
lang: en
title: 'Multi-document collaborative state in Angular 22 with YjsDocService and Signals'
status: ready
target_url: 'https://gaspar1992.github.io/angular-helpers/blog/yjs-collaborative-signals-and-multi-doc-di?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.4.0&utm_content=en'
image: 'apps/web/public/assets/social/spotlights/yjs.png'
tags: ['Angular', 'Yjs', 'CRDT', 'Signals', 'LocalFirst']
---

Real-time collaboration with Yjs CRDTs is powerful, but wiring `Y.Map` observers, multi-room `Y.Doc` lifecycles, and Angular change detection by hand gets messy fast.

`@angular-helpers/yjs@22.4.0` connects Yjs shared types directly to Angular Signals and scopes multi-document rooms cleanly with `YjsDocService`, `provideYjsDoc()`, and aligned Angular 20–22 DI support:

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
    <button (click)="rename('Q1 Architecture Plan')">Rename</button>
  `,
})
export class CollabNoteComponent {
  private readonly doc = inject(YJS_DOC);
  readonly meta = yjsSignal<NoteMeta>(this.doc.getMap('meta'), {
    initialValue: { title: 'Untitled', updatedBy: 'anonymous' },
    batching: 'microtask',
  });

  rename(title: string): void {
    this.meta.update((curr) => ({ ...curr, title }));
  }
}
```

Key architecture details:

- `YjsDocService` manages named rooms (`getDoc`, `hasDoc`, `destroyDoc`) and destroys all docs cleanly in `ngOnDestroy()`.
- `batching: 'microtask'` consolidates rapid remote CRDT bursts into a single signal update.
- Dedicated sub-entries (`@angular-helpers/yjs/websocket`, `/indexeddb`, `/awareness`) keep bundles lean.

Deep dive & collaborative demo:
https://gaspar1992.github.io/angular-helpers/blog/yjs-collaborative-signals-and-multi-doc-di?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.4.0&utm_content=en

Try the live interactive demo:
https://gaspar1992.github.io/angular-helpers/demo/yjs?utm_source=linkedin&utm_medium=social&utm_campaign=yjs-v22.4.0&utm_content=en

#Angular #Yjs #CRDT #Signals #LocalFirst
