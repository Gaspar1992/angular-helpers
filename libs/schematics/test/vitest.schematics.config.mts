import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    hookTimeout: 60_000,
    testTimeout: 30_000,
    include: ['libs/schematics/test/**/*.spec.ts', 'libs/*/schematics/**/*.spec.ts'],
    server: {
      deps: {
        inline: ['ora', '@angular-devkit/schematics', '@angular-devkit/core'],
      },
    },
  },
});
