/**
 * esbuild plugin for @angular-helpers/worker-http
 *
 * Automatically bundles worker interceptors and injects them into the worker bootstrap.
 *
 * @example
 * ```typescript
 * // esbuild.config.mjs (or custom esbuild builder plugin entry)
 * import { workerHttpPlugin } from '@angular-helpers/worker-http/esbuild-plugin';
 *
 * export default {
 *   plugins: [
 *     workerHttpPlugin({
 *       interceptors: ['./src/interceptors/auth.ts'],
 *       autoDiscover: true,
 *     }),
 *   ],
 * };
 * ```
 */

import { workerHttpPlugin } from './plugin';

export { workerHttpPlugin };
export type { WorkerHttpPluginOptions } from './plugin';
export default workerHttpPlugin;
