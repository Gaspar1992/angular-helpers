import type { LibraryNav } from '../docs-nav.data';

export const SCHEMATICS_NAV: LibraryNav = {
  id: 'schematics',
  label: 'Schematics',
  overviewRoute: '/docs/schematics',
  sections: [
    {
      title: 'Generators',
      items: [
        { label: 'ng-add', route: '/docs/schematics/ng-add' },
        { label: 'api-service', route: '/docs/schematics/api-service' },
        { label: 'signal-store', route: '/docs/schematics/signal-store' },
      ],
    },
  ],
};
