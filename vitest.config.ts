import { configDefaults, coverageConfigDefaults, defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import angular from '@analogjs/vite-plugin-angular';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const isSharded = process.argv.some((arg) => arg === '--shard' || arg.startsWith('--shard='));
const isMergeReports = process.argv.some(
  (arg) => arg === '--merge-reports' || arg.startsWith('--merge-reports='),
);

const coverageThresholds = {
  lines: 90,
  functions: 90,
  branches: 75,
  statements: 90,
  'libs/core/**/*.ts': {
    lines: 95,
    functions: 95,
    branches: 90,
    statements: 95,
  },
  'libs/testing/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 85,
    statements: 90,
  },
  'libs/yjs/**/*.ts': {
    lines: 95,
    functions: 95,
    branches: 85,
    statements: 95,
  },
  'libs/ai/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/providers/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/tasks/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/testing/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/webmcp/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/mcp/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/adk/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/forms/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/rag/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/webgpu/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/ai/utils/src/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/storage/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 80,
    statements: 90,
  },
  'libs/security/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 85,
    statements: 90,
  },
  'libs/worker-http/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 75,
    statements: 90,
  },
  'libs/openlayers/**/*.ts': {
    lines: 90,
    functions: 90,
    branches: 70,
    statements: 90,
  },
  'libs/browser-web-apis/**/*.ts': {
    lines: 85,
    functions: 85,
    branches: 75,
    statements: 85,
  },
  'apps/web/src/**/*.ts': {
    lines: 85,
    functions: 85,
    branches: 80,
    statements: 85,
  },
};

export default defineConfig({
  root: here('.'),
  plugins: isMergeReports
    ? []
    : [
        angular({
          tsconfig: here('./apps/web/tsconfig.spec.json'),
          workspaceRoot: here('.'),
        }),
      ],
  optimizeDeps: {
    noDiscovery: true,
    include: [],
  },
  server: {
    watch: {
      ignored: ['**/dist/**'],
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    server: {
      deps: {
        inline: ['magic-string', '@angular-devkit/schematics', '@angular-devkit/core', 'ora'],
      },
    },
    reporters: process.env.CI ? ['default', 'github-actions', 'junit'] : ['default'],
    outputFile: {
      junit: './coverage/junit.xml',
    },
    setupFiles: [here('./apps/web/src/test-setup.ts')],
    include: ['libs/**/*.spec.ts', 'apps/web/src/**/*.spec.ts'],
    exclude: [...configDefaults.exclude, 'dist/**', 'libs/**/schematics/**/*.spec.ts'],
    benchmark: {
      include: ['libs/**/*.bench.ts'],
    },
    coverage: {
      provider: 'v8',
      clean: !isMergeReports,
      exclude: [...coverageConfigDefaults.exclude, '**/*.test-utils.ts'],
      reporter: isSharded ? [] : ['text', 'json', 'html', 'json-summary', 'lcov'],
      thresholds: isSharded ? undefined : coverageThresholds,
    },
    onConsoleLog(log: string) {
      if (log.includes('Could not parse CSS stylesheet')) {
        return false;
      }
    },
  },
  resolve: {
    alias: {
      '@angular-helpers/core/forms': here('./libs/core/forms/src/index.ts'),
      '@angular-helpers/core/router': here('./libs/core/router/src/index.ts'),
      '@angular-helpers/core/rxjs-interop': here('./libs/core/rxjs-interop/src/index.ts'),
      '@angular-helpers/core/state': here('./libs/core/state/src/index.ts'),
      '@angular-helpers/core/utils': here('./libs/core/utils/src/index.ts'),
      '@angular-helpers/core': here('./libs/core/src/index.ts'),
      '@angular-helpers/testing/forms': here('./libs/testing/forms/src/index.ts'),
      '@angular-helpers/testing/matchers': here('./libs/testing/matchers/src/index.ts'),
      '@angular-helpers/testing/router': here('./libs/testing/router/src/index.ts'),
      '@angular-helpers/testing': here('./libs/testing/src/public-api.ts'),
      '@angular-helpers/storage/entity-store': here('./libs/storage/entity-store/src/index.ts'),
      '@angular-helpers/storage/offline-sync': here('./libs/storage/offline-sync/src/index.ts'),
      '@angular-helpers/storage/transports': here('./libs/storage/transports/src/index.ts'),
      '@angular-helpers/storage/worker': here('./libs/storage/worker/src/index.ts'),
      '@angular-helpers/storage': here('./libs/storage/src/index.ts'),
      '@angular-helpers/browser-web-apis/common': here(
        './libs/browser-web-apis/common/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/router': here(
        './libs/browser-web-apis/router/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/observers': here(
        './libs/browser-web-apis/observers/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/sensors': here(
        './libs/browser-web-apis/sensors/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/media': here('./libs/browser-web-apis/media/src/index.ts'),
      '@angular-helpers/browser-web-apis/clipboard': here(
        './libs/browser-web-apis/clipboard/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/storage': here(
        './libs/browser-web-apis/storage/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/system': here(
        './libs/browser-web-apis/system/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/realtime': here(
        './libs/browser-web-apis/realtime/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/hardware': here(
        './libs/browser-web-apis/hardware/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis/dom': here('./libs/browser-web-apis/dom/src/index.ts'),
      '@angular-helpers/browser-web-apis/a11y': here('./libs/browser-web-apis/a11y/src/index.ts'),
      '@angular-helpers/browser-web-apis/experimental': here(
        './libs/browser-web-apis/experimental/src/index.ts',
      ),
      '@angular-helpers/browser-web-apis': here('./libs/browser-web-apis/src/index.ts'),
      '@analogjs/vitest-angular/setup-vitest': here(
        './node_modules/@analogjs/vitest-angular/setup-vitest.js',
      ),
      '@angular-helpers/worker-http/transport': here('./libs/worker-http/transport/src/index.ts'),
      '@angular-helpers/worker-http/serializer': here('./libs/worker-http/serializer/src/index.ts'),
      '@angular-helpers/worker-http/backend': here('./libs/worker-http/backend/src/index.ts'),
      '@angular-helpers/worker-http/interceptors': here(
        './libs/worker-http/interceptors/src/index.ts',
      ),
      '@angular-helpers/worker-http/crypto': here('./libs/worker-http/crypto/src/index.ts'),
      '@angular-helpers/worker-http/realtime': here('./libs/worker-http/realtime/src/index.ts'),
      '@angular-helpers/worker-http/streams-polyfill': here(
        './libs/worker-http/streams-polyfill/src/index.ts',
      ),
      '@angular-helpers/worker-http/esbuild-plugin': here(
        './libs/worker-http/esbuild-plugin/src/index.ts',
      ),
      '@angular-helpers/worker-http/testing': here('./libs/worker-http/testing/src/index.ts'),
      '@angular-helpers/worker-http': here('./libs/worker-http/src/index.ts'),
      '@angular-helpers/security/crypto': here('./libs/security/crypto/src/index.ts'),
      '@angular-helpers/security/auth': here('./libs/security/auth/src/index.ts'),
      '@angular-helpers/security/sanitization': here('./libs/security/sanitization/src/index.ts'),
      '@angular-helpers/security/regex': here('./libs/security/regex/src/index.ts'),
      '@angular-helpers/security/session': here('./libs/security/session/src/index.ts'),
      '@angular-helpers/security/forms': here('./libs/security/forms/src/index.ts'),
      '@angular-helpers/security/signal-forms': here('./libs/security/signal-forms/src/index.ts'),
      '@angular-helpers/security/router': here('./libs/security/router/src/index.ts'),
      '@angular-helpers/security': here('./libs/security/src/index.ts'),
      '@angular-helpers/openlayers/core': here('./libs/openlayers/core/src/index.ts'),
      '@angular-helpers/openlayers/layers': here('./libs/openlayers/layers/src/index.ts'),
      '@angular-helpers/openlayers/webgl': here('./libs/openlayers/webgl/src/index.ts'),
      '@angular-helpers/openlayers/controls': here('./libs/openlayers/controls/src/index.ts'),
      '@angular-helpers/openlayers/interactions': here(
        './libs/openlayers/interactions/src/index.ts',
      ),
      '@angular-helpers/openlayers/overlays': here('./libs/openlayers/overlays/src/index.ts'),
      '@angular-helpers/openlayers/testing': here('./libs/openlayers/testing/src/index.ts'),
      '@angular-helpers/openlayers': here('./libs/openlayers/src/public-api.ts'),
      '@angular-helpers/yjs/broadcast-channel': here('./libs/yjs/broadcast-channel/src/index.ts'),
      '@angular-helpers/yjs/websocket': here('./libs/yjs/websocket/src/index.ts'),
      '@angular-helpers/yjs/indexeddb': here('./libs/yjs/indexeddb/src/index.ts'),
      '@angular-helpers/yjs/awareness': here('./libs/yjs/awareness/src/index.ts'),
      '@angular-helpers/yjs/transfer-state': here('./libs/yjs/transfer-state/src/index.ts'),
      '@angular-helpers/yjs': here('./libs/yjs/src/index.ts'),
      '@angular-helpers/ai/providers': here('./libs/ai/providers/src/index.ts'),
      '@angular-helpers/ai/tasks': here('./libs/ai/tasks/src/index.ts'),
      '@angular-helpers/ai/testing': here('./libs/ai/testing/src/index.ts'),
      '@angular-helpers/ai/webmcp': here('./libs/ai/webmcp/src/index.ts'),
      '@angular-helpers/ai/mcp': here('./libs/ai/mcp/src/index.ts'),
      '@angular-helpers/ai/adk': here('./libs/ai/adk/src/index.ts'),
      '@angular-helpers/ai/forms': here('./libs/ai/forms/src/index.ts'),
      '@angular-helpers/ai/rag': here('./libs/ai/rag/src/index.ts'),
      '@angular-helpers/ai/utils': here('./libs/ai/utils/src/index.ts'),
      '@angular-helpers/ai': here('./libs/ai/src/index.ts'),
    },
  },
});
