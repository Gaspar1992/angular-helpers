import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const CORE_NAV: LibraryNav = {
  id: 'core',
  label: 'Core',
  overviewRoute: '/docs/core',
  sections: [
    {
      title: 'Platform',
      items: [
        { label: 'injectPlatform', route: '/docs/core/inject-platform', hasFn: true },
        {
          label: 'injectErrorBoundaryReporter',
          route: '/docs/core/inject-error-boundary-reporter',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'assertInjector',
          route: '/docs/core/assert-injector',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'createInjectionToken',
          route: '/docs/core/create-injection-token',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Signals',
      items: [
        {
          label: 'debouncedSignal',
          route: '/docs/core/debounced-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'throttledSignal',
          route: '/docs/core/throttled-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'timerSignal',
          route: '/docs/core/timer-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'previousSignal',
          route: '/docs/core/previous-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'signalMethod',
          route: '/docs/core/signal-method',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'explicitEffect',
          route: '/docs/core/explicit-effect',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'mutationSignal',
          route: '/docs/core/mutation-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'historySignal',
          route: '/docs/core/history-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'selectSignal',
          route: '/docs/core/select-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'Pausable',
          route: '/docs/core/pausable',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'derivedAsync',
          route: '/docs/core/derived-async',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'componentResource',
          route: '/docs/core/component-resource',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'transferStateSignal',
          route: '/docs/core/transfer-state-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'State',
      items: [
        {
          label: 'signalState',
          route: '/docs/core/signal-state',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'patchState',
          route: '/docs/core/patch-state',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'withStorageSync',
          route: '/docs/core/with-storage-sync',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'withAsyncStorageSync',
          route: '/docs/core/with-async-storage-sync',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'withTransferState',
          route: '/docs/core/with-transfer-state',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Forms',
      items: [
        {
          label: 'controlValueSignal',
          route: '/docs/core/control-value-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'linkedControlValue',
          route: '/docs/core/linked-control-value',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'controlStatusSignal',
          route: '/docs/core/control-status-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'controlStateSignal',
          route: '/docs/core/control-state-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'controlEventsSignal',
          route: '/docs/core/control-events-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'formErrorSummarySignal',
          route: '/docs/core/form-error-summary-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'unsavedChangesGuard',
          route: '/docs/core/unsaved-changes-guard',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Router',
      items: [
        {
          label: 'injectParams',
          route: '/docs/core/inject-params',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectQueryParams',
          route: '/docs/core/inject-query-params',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectRouteData',
          route: '/docs/core/inject-route-data',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectFragment',
          route: '/docs/core/inject-fragment',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectNavigationEnd',
          route: '/docs/core/inject-navigation-end',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectNavigationState',
          route: '/docs/core/inject-navigation-state',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectRouteTitle',
          route: '/docs/core/inject-route-title',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'linkedQueryParam',
          route: '/docs/core/linked-query-param',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectIsActiveRoute',
          route: '/docs/core/inject-is-active-route',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectBreadcrumbs',
          route: '/docs/core/inject-breadcrumbs',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'RxJS Interop',
      items: [
        {
          label: 'rxMethod',
          route: '/docs/core/rx-method',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'rxMutationSignal',
          route: '/docs/core/rx-mutation-signal',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'rxDerivedAsync',
          route: '/docs/core/rx-derived-async',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Workers',
      items: [
        { label: 'isTransferable', route: '/docs/core/is-transferable', hasFn: true },
        { label: 'WorkerPool', route: '/docs/core/worker-pool' },
      ],
    },
  ],
};
