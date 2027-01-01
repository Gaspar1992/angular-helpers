import { AI_SERVICES } from '../../apps/web/src/app/docs/data/ai.data';
import { BROWSER_WEB_APIS_SERVICES } from '../../apps/web/src/app/docs/data/browser-web-apis.data';
import { CORE_SERVICES } from '../../apps/web/src/app/docs/data/core.data';
import { OPENLAYERS_SERVICES } from '../../apps/web/src/app/docs/data/openlayers.data';
import { SCHEMATICS_SERVICES } from '../../apps/web/src/app/docs/data/schematics.data';
import { SECURITY_SERVICES } from '../../apps/web/src/app/docs/data/security.data';
import { STORAGE_SERVICES } from '../../apps/web/src/app/docs/data/storage.data';
import { TESTING_SERVICES } from '../../apps/web/src/app/docs/data/testing.data';
import { WORKER_HTTP_ENTRIES } from '../../apps/web/src/app/docs/data/worker-http.data';
import { YJS_SERVICES } from '../../apps/web/src/app/docs/data/yjs.data';
import type { ServiceDoc } from '../../apps/web/src/app/docs/models/doc-meta.model';

export interface PackageDocDataset {
  readonly packageId: string;
  readonly dataFilePath: string;
  readonly docs: readonly ServiceDoc[];
}

/**
 * Canonical ordered registry of all workspace package documentation datasets.
 *
 * Package order is preserved verbatim so generated API Explorer and docs source
 * map shards/barrels remain deterministic and diff-free.
 */
export const PACKAGE_DOC_DATASETS: readonly PackageDocDataset[] = [
  {
    packageId: 'core',
    dataFilePath: 'apps/web/src/app/docs/data/core.data.ts',
    docs: CORE_SERVICES,
  },
  {
    packageId: 'browser-web-apis',
    dataFilePath: 'apps/web/src/app/docs/data/browser-web-apis.data.ts',
    docs: BROWSER_WEB_APIS_SERVICES,
  },
  {
    packageId: 'security',
    dataFilePath: 'apps/web/src/app/docs/data/security.data.ts',
    docs: SECURITY_SERVICES,
  },
  {
    packageId: 'worker-http',
    dataFilePath: 'apps/web/src/app/docs/data/worker-http.data.ts',
    docs: WORKER_HTTP_ENTRIES,
  },
  {
    packageId: 'storage',
    dataFilePath: 'apps/web/src/app/docs/data/storage.data.ts',
    docs: STORAGE_SERVICES,
  },
  {
    packageId: 'openlayers',
    dataFilePath: 'apps/web/src/app/docs/data/openlayers.data.ts',
    docs: OPENLAYERS_SERVICES,
  },
  {
    packageId: 'yjs',
    dataFilePath: 'apps/web/src/app/docs/data/yjs.data.ts',
    docs: YJS_SERVICES,
  },
  {
    packageId: 'ai',
    dataFilePath: 'apps/web/src/app/docs/data/ai.data.ts',
    docs: AI_SERVICES,
  },
  {
    packageId: 'testing',
    dataFilePath: 'apps/web/src/app/docs/data/testing.data.ts',
    docs: TESTING_SERVICES,
  },
  {
    packageId: 'schematics',
    dataFilePath: 'apps/web/src/app/docs/data/schematics.data.ts',
    docs: SCHEMATICS_SERVICES,
  },
];
