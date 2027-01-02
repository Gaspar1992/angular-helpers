import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const WORKER_HTTP_NAV: LibraryNav = {
  id: 'worker-http',
  label: 'Worker HTTP',
  overviewRoute: '/docs/worker-http',
  sections: [
    {
      title: 'Core',
      items: [
        { label: 'createWorkerTransport', route: '/docs/worker-http/transport' },
        { label: 'provideWorkerHttpClient', route: '/docs/worker-http/backend' },
        {
          label: 'workerHttpResource',
          route: '/docs/worker-http/worker-http-resource',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'workerHttpInfiniteResource',
          route: '/docs/worker-http/worker-http-infinite-resource',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'workerHttpMutation',
          route: '/docs/worker-http/worker-http-mutation',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Interceptors & Pipeline',
      items: [{ label: 'createWorkerPipeline', route: '/docs/worker-http/interceptors' }],
    },
    {
      title: 'Serialization & Tooling',
      items: [
        { label: 'Serializers', route: '/docs/worker-http/serializer' },
        { label: 'Streams Polyfill', route: '/docs/worker-http/streams-polyfill' },
        { label: 'esbuild Plugin', route: '/docs/worker-http/esbuild-plugin' },
      ],
    },
    {
      title: 'Cryptography',
      items: [{ label: 'WebCrypto Utilities', route: '/docs/worker-http/crypto' }],
    },
    {
      title: 'Realtime',
      items: [
        {
          label: 'Realtime Clients',
          route: '/docs/worker-http/realtime',
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Testing',
      items: [
        {
          label: 'provideWorkerHttpTesting',
          route: '/docs/worker-http/provide-worker-http-testing',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'WorkerHttpTestingController',
          route: '/docs/worker-http/worker-http-testing-controller',
          since: AngularVersion.v22,
        },
        {
          label: 'TestWorkerRequest',
          route: '/docs/worker-http/test-worker-request',
          since: AngularVersion.v22,
        },
      ],
    },
  ],
};
