// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('storage 22.8.0 ng-update migration', () => {
  const migrationsPath = path.resolve(process.cwd(), 'dist/storage/schematics/migrations.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/storage run build:schematics', {
      stdio: 'inherit',
    });
  });

  it('relocates all 8 moved exports to their secondary entry points while keeping root exports', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/app.config.ts',
      `import {
  provideStorage,
  EntityStore,
  injectEntityStore,
  OfflineSyncService,
  LocalStorageTransport,
  WebStorageTransport,
  IndexedDBTransport,
  CacheApiTransport,
  WorkerStorageTransport,
} from '@angular-helpers/storage';

export const store = injectEntityStore;
export const classes = [
  provideStorage,
  EntityStore,
  OfflineSyncService,
  LocalStorageTransport,
  WebStorageTransport,
  IndexedDBTransport,
  CacheApiTransport,
  WorkerStorageTransport,
];
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-8-0', {}, tree);
    const updated = resultTree.readContent('src/app/app.config.ts');

    expect(updated).toContain("import { provideStorage } from '@angular-helpers/storage';");
    expect(updated).toContain(
      "import { EntityStore, injectEntityStore } from '@angular-helpers/storage/entity-store';",
    );
    expect(updated).toContain(
      "import { OfflineSyncService } from '@angular-helpers/storage/offline-sync';",
    );
    expect(updated).toContain(
      "import { LocalStorageTransport, WebStorageTransport, IndexedDBTransport, CacheApiTransport, WorkerStorageTransport } from '@angular-helpers/storage/transports';",
    );
  });

  it('removes root import completely when all symbols are relocated', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/sync.service.ts',
      `import { OfflineSyncService } from '@angular-helpers/storage';\n\nexport class SyncWrapper {\n  readonly sync = OfflineSyncService;\n}\n`,
    );

    const resultTree = await runner.runSchematic('migration-v22-8-0', {}, tree);
    const updated = resultTree.readContent('src/app/sync.service.ts');

    expect(updated).not.toContain("from '@angular-helpers/storage'");
    expect(updated).toContain(
      "import { OfflineSyncService } from '@angular-helpers/storage/offline-sync';",
    );
  });

  it('merges relocated symbols into existing secondary entry-point imports and preserves aliases/types', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/store.ts',
      `import { type EntityStore as MyStore, injectEntityStore } from '@angular-helpers/storage';\nimport { EntityStore } from '@angular-helpers/storage/entity-store';\n\nexport type S = MyStore<unknown>;\nexport const fn = [EntityStore, injectEntityStore];\n`,
    );

    const resultTree = await runner.runSchematic('migration-v22-8-0', {}, tree);
    const updated = resultTree.readContent('src/app/store.ts');

    expect(updated).not.toContain("from '@angular-helpers/storage';");
    expect(updated).toContain(
      "import { EntityStore, type EntityStore as MyStore, injectEntityStore } from '@angular-helpers/storage/entity-store';",
    );
  });

  it('skips node_modules, dist, and declaration files', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', migrationsPath);
    const tree = Tree.empty();
    const original = `import { EntityStore } from '@angular-helpers/storage';\n`;
    tree.create('node_modules/some-pkg/index.ts', original);
    tree.create('dist/app/index.ts', original);
    tree.create('src/types.d.ts', original);

    const resultTree = await runner.runSchematic('migration-v22-8-0', {}, tree);

    expect(resultTree.readContent('node_modules/some-pkg/index.ts')).toBe(original);
    expect(resultTree.readContent('dist/app/index.ts')).toBe(original);
    expect(resultTree.readContent('src/types.d.ts')).toBe(original);
  });

  it('is idempotent when run multiple times', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/storage', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/feature.ts',
      `import { provideStorage, EntityStore, LocalStorageTransport } from '@angular-helpers/storage';\n\nexport const x = [provideStorage, EntityStore, LocalStorageTransport];\n`,
    );

    const firstRun = await runner.runSchematic('migration-v22-8-0', {}, tree);
    const afterFirst = firstRun.readContent('src/app/feature.ts');

    const secondRun = await runner.runSchematic('migration-v22-8-0', {}, firstRun);
    expect(secondRun.readContent('src/app/feature.ts')).toBe(afterFirst);
  });
});
