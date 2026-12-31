import type { ServiceDoc } from '../models/doc-meta.model';
import { CORE_FORMS_SERVICES } from './core/forms.data';
import { CORE_ROOT_SERVICES } from './core/root.data';
import { CORE_ROUTER_SERVICES } from './core/router.data';
import { CORE_RXJS_INTEROP_SERVICES } from './core/rxjs-interop.data';
import { CORE_STATE_SERVICES } from './core/state.data';

export const CORE_SERVICES: ServiceDoc[] = [
  ...CORE_ROOT_SERVICES,
  ...CORE_STATE_SERVICES,
  ...CORE_FORMS_SERVICES,
  ...CORE_ROUTER_SERVICES,
  ...CORE_RXJS_INTEROP_SERVICES,
];
