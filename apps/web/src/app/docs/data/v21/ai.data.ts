import type { ServiceDoc } from '../../models/doc-meta.model';
import { AI_SERVICES as V22_AI_SERVICES } from '../ai.data';

/**
 * Angular v21 documentation dataset for `@angular-helpers/ai`.
 *
 * Excludes `@angular-helpers/ai/webmcp` APIs (`category === 'webmcp'`), which require
 * Angular v22's experimental WebMCP runtime, so viewing those routes under `?v=21`
 * renders the version-unavailable panel.
 */
export const AI_SERVICES: ServiceDoc[] = V22_AI_SERVICES.filter(
  (entry) => entry.importPath !== '@angular-helpers/ai/webmcp',
);
