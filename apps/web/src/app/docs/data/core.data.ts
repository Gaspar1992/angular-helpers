import type { ServiceDoc } from '../models/doc-meta.model';
import { orderServiceDocs } from './shard-order';
import { CORE_FORMS_SERVICES } from './core/forms.data';
import { CORE_ROOT_SERVICES } from './core/root.data';
import { CORE_ROUTER_SERVICES } from './core/router.data';
import { CORE_RXJS_INTEROP_SERVICES } from './core/rxjs-interop.data';
import { CORE_STATE_SERVICES } from './core/state.data';

const CORE_SERVICE_ORDER: readonly string[] = [
  'inject-platform',
  'is-transferable',
  'worker-pool',
  'inject-error-boundary-reporter',
  'assert-injector',
  'create-injection-token',
  'debounced-signal',
  'throttled-signal',
  'timer-signal',
  'previous-signal',
  'signal-method',
  'mutation-signal',
  'history-signal',
  'select-signal',
  'signal-state',
  'patch-state',
  'with-storage-sync',
  'with-async-storage-sync',
  'control-value-signal',
  'linked-control-value',
  'control-status-signal',
  'control-state-signal',
  'control-events-signal',
  'inject-params',
  'inject-query-params',
  'inject-route-data',
  'inject-fragment',
  'inject-navigation-end',
  'linked-query-param',
  'rx-method',
  'rx-mutation-signal',
  'pausable',
  'derived-async',
  'component-resource',
  'rx-derived-async',
];

export const CORE_SERVICES: ServiceDoc[] = orderServiceDocs(
  [
    ...CORE_ROOT_SERVICES,
    ...CORE_STATE_SERVICES,
    ...CORE_FORMS_SERVICES,
    ...CORE_ROUTER_SERVICES,
    ...CORE_RXJS_INTEROP_SERVICES,
  ],
  CORE_SERVICE_ORDER,
);
