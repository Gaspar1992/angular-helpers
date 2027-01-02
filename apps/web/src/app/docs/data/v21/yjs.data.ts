import type { ServiceDoc } from '../../models/doc-meta.model';
import { YJS_SERVICES as V22_YJS_SERVICES } from '../yjs.data';

/**
 * Angular v21 documentation dataset for `@angular-helpers/yjs`.
 *
 * Excludes `injectYjsBroadcastChannel` (`id === 'inject-yjs-broadcast-channel'`), which was
 * introduced in Angular v22, so viewing that route under `?v=21` renders the version-unavailable panel.
 */
export const YJS_SERVICES: ServiceDoc[] = V22_YJS_SERVICES.filter(
  (entry) => entry.id !== 'inject-yjs-broadcast-channel',
);
