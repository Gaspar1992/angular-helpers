import { BROWSER_API_SNIPPETS } from '../browser-apis/browser-apis.snippets';
import { OPENLAYERS_SNIPPETS } from '../openlayers/openlayers.snippets';
import { SECURITY_SNIPPETS } from '../security/security.snippets';
import { STORAGE_SNIPPETS } from '../storage/storage.snippets';
import { WORKER_HTTP_SNIPPETS } from '../worker-http/worker-http.snippets';
import { YJS_SNIPPETS } from '../yjs/yjs.snippets';
import type { DemoCardConfig } from './demo-card.component';

/**
 * Complete registry of all interactive showcase demos across all six demo suites.
 * Browser-safe: contains only static metadata and snippet strings (no Node APIs).
 */
export const DEMO_REGISTRY: readonly DemoCardConfig[] = [
  ...Object.values(BROWSER_API_SNIPPETS),
  ...Object.values(OPENLAYERS_SNIPPETS),
  ...Object.values(SECURITY_SNIPPETS),
  ...Object.values(STORAGE_SNIPPETS),
  ...Object.values(WORKER_HTTP_SNIPPETS),
  ...Object.values(YJS_SNIPPETS),
];
