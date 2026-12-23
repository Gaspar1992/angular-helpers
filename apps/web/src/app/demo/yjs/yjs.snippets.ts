import type { DemoCardConfig } from '../shared/demo-card.component';

const PKG = '@angular-helpers/yjs';
const YJS_PEER_DEPENDENCIES: Readonly<Record<string, string>> = {
  yjs: '^13.6.31',
  'y-indexeddb': '^9.0.12',
  'y-protocols': '^1.0.7',
};

export const YJS_SNIPPETS = {
  collaborativeDocument: {
    id: 'yjs-collaborative-doc',
    title: 'Collaborative Document',
    icon: '📝',
    description:
      'Y.Map & Y.Text bound to Angular WritableSignal, [yjsText] directive with cursor preservation, and UndoManager.',
    packageName: PKG,
    docsRoute: '/docs/yjs',
    sourcePath: 'libs/yjs/src/index.ts',
    extraDependencies: YJS_PEER_DEPENDENCIES,
    tsCode: `import { Component, inject } from '@angular/core';
import {
  YjsDocService,
  yjsSignal,
  injectYjsUndoManager,
  YjsTextDirective,
} from '@angular-helpers/yjs';

@Component({
  selector: 'app-demo',
  imports: [YjsTextDirective],
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly yjs = inject(YjsDocService);
  private readonly yMap = this.yjs.doc.getMap<string>('doc_properties');
  readonly yText = this.yjs.doc.getText('doc_content');

  readonly title = yjsSignal<string>(this.yMap, {
    key: 'title',
    initialValue: 'Collaborative Strategy Roadmap',
  });
  readonly undoRef = injectYjsUndoManager([this.yMap, this.yText]);
}`,
    htmlCode: `<input [value]="title()" (input)="title.set($any($event.target).value)" />
<textarea [yjsText]="yText" rows="5"></textarea>
<button (click)="undoRef.undo()" [disabled]="!undoRef.canUndo()">Undo</button>
<button (click)="undoRef.redo()" [disabled]="!undoRef.canRedo()">Redo</button>`,
  },
  indexeddbPersistence: {
    id: 'yjs-indexeddb',
    title: 'IndexedDB Persistence',
    icon: '💾',
    description:
      'Automatic offline hydration and persistence of Yjs CRDT documents in IndexedDB via injectYjsIndexeddb.',
    packageName: PKG,
    docsRoute: '/docs/yjs',
    sourcePath: 'libs/yjs/indexeddb/src/index.ts',
    extraDependencies: YJS_PEER_DEPENDENCIES,
    tsCode: `import { Component, inject } from '@angular/core';
import { YjsDocService } from '@angular-helpers/yjs';
import { injectYjsIndexeddb } from '@angular-helpers/yjs/indexeddb';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly yjs = inject(YjsDocService);
  readonly dbRef = injectYjsIndexeddb('angular_helpers_yjs_demo', this.yjs.doc);
}`,
    htmlCode: `<p>Hydration: {{ dbRef.synced() ? 'Hydrated from IDB' : 'Hydrating...' }}</p>
<button (click)="dbRef.clearData()">Clear IndexedDB Cache</button>`,
  },
  awarenessPresence: {
    id: 'yjs-awareness',
    title: 'Awareness & Presence',
    icon: '👥',
    description: 'Track local and remote peer presence state reactively with injectYjsAwareness.',
    packageName: PKG,
    docsRoute: '/docs/yjs',
    sourcePath: 'libs/yjs/awareness/src/index.ts',
    extraDependencies: YJS_PEER_DEPENDENCIES,
    tsCode: `import { Component, inject } from '@angular/core';
import { Awareness } from 'y-protocols/awareness';
import { YjsDocService } from '@angular-helpers/yjs';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';

@Component({
  selector: 'app-demo',
  templateUrl: './app.component.html',
})
export class AppComponent {
  private readonly yjs = inject(YjsDocService);
  private readonly awareness = new Awareness(this.yjs.doc);
  readonly presence = injectYjsAwareness(this.awareness, {
    name: 'Architect',
    color: '#3b82f6',
  });
}`,
    htmlCode: `<p>Online peers: {{ presence.users().length }}</p>
<ul>
  @for (user of presence.remoteUsers(); track user.clientID) {
    <li>{{ user.state.name }}</li>
  }
</ul>`,
  },
} satisfies Record<string, DemoCardConfig>;
