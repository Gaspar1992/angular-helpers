import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const STORAGE_NAV: LibraryNav = {
  id: 'storage',
  label: 'Storage',
  overviewRoute: '/docs/storage',
  sections: [
    {
      title: 'Core primitives',
      items: [
        {
          label: 'injectStorageSignal',
          route: '/docs/storage/inject-storage-signal',
          hasFn: true,
        },
        { label: 'injectEntityStore', route: '/docs/storage/inject-entity-store', hasFn: true },
        { label: 'OfflineSyncService', route: '/docs/storage/offline-sync' },
        {
          label: 'storageResource',
          route: '/docs/storage/storage-resource',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectStorageResource',
          route: '/docs/storage/inject-storage-resource',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Transports & Tokens',
      items: [
        { label: 'LocalStorageTransport', route: '/docs/storage/local-transport' },
        { label: 'WorkerStorageTransport', route: '/docs/storage/worker-transport' },
        { label: 'StorageTransport', route: '/docs/storage/storage-transport' },
      ],
    },
  ],
};
