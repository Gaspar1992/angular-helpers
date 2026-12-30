import * as path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    globalSetup: [path.resolve(import.meta.dirname, 'global-setup.mts')],
    include: [
      'libs/schematics/test/**/*.spec.ts',
      'libs/*/schematics/ng-add/ng-add.spec.ts',
      'libs/*/schematics/migrations/**/*.spec.ts',
      'libs/ai/schematics/**/*.spec.ts',
    ],
    server: {
      deps: {
        inline: ['ora', '@angular-devkit/schematics', '@angular-devkit/core'],
      },
    },
  },
});
