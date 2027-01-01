import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const YJS_NAV: LibraryNav = {
  id: 'yjs',
  label: 'Yjs CRDT',
  overviewRoute: '/docs/yjs',
  sections: [
    {
      title: 'Signals & State',
      items: [
        {
          label: 'yjsSignal',
          route: '/docs/yjs/yjs-signal',
          hasFn: true,
        },
        {
          label: 'YjsTextDirective',
          route: '/docs/yjs/yjs-text-directive',
        },
        {
          label: 'injectYjsUndoManager',
          route: '/docs/yjs/inject-yjs-undo-manager',
          hasFn: true,
        },
        {
          label: 'injectYjsAwareness',
          route: '/docs/yjs/inject-yjs-awareness',
          hasFn: true,
        },
        {
          label: 'injectYjsWebsocket',
          route: '/docs/yjs/inject-yjs-websocket',
          hasFn: true,
        },
        {
          label: 'injectYjsIndexeddb',
          route: '/docs/yjs/inject-yjs-indexeddb',
          hasFn: true,
        },
        {
          label: 'injectYjsBroadcastChannel',
          route: '/docs/yjs/inject-yjs-broadcast-channel',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'YjsDocService',
          route: '/docs/yjs/yjs-provider',
        },
      ],
    },
  ],
};
