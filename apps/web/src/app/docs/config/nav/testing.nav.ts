import type { LibraryNav } from '../docs-nav.data';

export const TESTING_NAV: LibraryNav = {
  id: 'testing',
  label: 'Testing',
  overviewRoute: '/docs/testing',
  sections: [
    {
      title: 'Mocking & Rendering',
      items: [
        {
          label: 'render',
          route: '/docs/testing/render',
          hasFn: true,
        },
        {
          label: 'provideMockService',
          route: '/docs/testing/mock-service',
          hasFn: true,
        },
        {
          label: 'MockComponent',
          route: '/docs/testing/mock-component',
        },
        {
          label: 'MockPipe',
          route: '/docs/testing/mock-pipe',
        },
      ],
    },
    {
      title: 'Harnesses & Signals',
      items: [
        {
          label: 'renderWithRouter',
          route: '/docs/testing/render-with-router',
          hasFn: true,
        },
        {
          label: 'provideMockRouter',
          route: '/docs/testing/mock-router',
          hasFn: true,
        },
        {
          label: 'provideMockActivatedRoute',
          route: '/docs/testing/mock-activated-route',
          hasFn: true,
        },
        {
          label: 'provideMockHttp',
          route: '/docs/testing/mock-http',
          hasFn: true,
        },
        {
          label: 'flushEffects',
          route: '/docs/testing/signal-testing',
          hasFn: true,
        },
        {
          label: 'setupHeadlessBrowserMocks',
          route: '/docs/testing/environment-mocks',
          hasFn: true,
        },
      ],
    },
  ],
};
