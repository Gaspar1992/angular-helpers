// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('security 22.12.0 ng-update migration', () => {
  const migrationsPath = path.resolve(process.cwd(), 'dist/security/schematics/migrations.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/security run build:schematics', {
      stdio: 'inherit',
    });
  });

  it('rewrites legacy provideSecurity({ ... }) calls and import to provideSecurityConfig()', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/app.config.ts',
      `import { ApplicationConfig } from '@angular/core';
import { provideSecurity } from '@angular-helpers/security';

export const appConfig: ApplicationConfig = {
  providers: [
    provideSecurity({ enableWebCrypto: true, enableRateLimiter: true }),
  ],
};
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const updated = resultTree.readContent('src/app/app.config.ts');

    expect(updated).toContain("import { provideSecurityConfig } from '@angular-helpers/security';");
    expect(updated).toContain(
      'provideSecurityConfig({ enableWebCrypto: true, enableRateLimiter: true })',
    );
    expect(updated).not.toContain('provideSecurity(');
  });

  it('leaves feature-based provideSecurity(...features) calls untouched', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    const original = `import { ApplicationConfig } from '@angular/core';
import { provideSecurity, withWebCrypto, withRateLimiter } from '@angular-helpers/security';

export const appConfig: ApplicationConfig = {
  providers: [
    provideSecurity(withWebCrypto(), withRateLimiter()),
    provideSecurity(),
  ],
};
`;
    tree.create('src/app/app.config.ts', original);

    const resultTree = await runner.runSchematic('migration-v22-12-0', {}, tree);
    expect(resultTree.readContent('src/app/app.config.ts')).toBe(original);
  });

  it('keeps both imports when a file mixes legacy object-literal and feature-based calls', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/mixed.config.ts',
      `import { provideSecurity, withWebCrypto } from '@angular-helpers/security';

export const legacyProviders = provideSecurity({ enableCsrf: true });
export const modernProviders = provideSecurity(withWebCrypto());
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const updated = resultTree.readContent('src/app/mixed.config.ts');

    expect(updated).toContain(
      "import { provideSecurity, provideSecurityConfig, withWebCrypto } from '@angular-helpers/security';",
    );
    expect(updated).toContain(
      'export const legacyProviders = provideSecurityConfig({ enableCsrf: true });',
    );
    expect(updated).toContain('export const modernProviders = provideSecurity(withWebCrypto());');
  });

  it('rewrites calls passing a SecurityConfig-typed variable', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/typed.config.ts',
      `import { provideSecurity, type SecurityConfig } from '@angular-helpers/security';

const cfg: SecurityConfig = { enableJwt: true };
export const providers = provideSecurity(cfg);
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const updated = resultTree.readContent('src/app/typed.config.ts');

    expect(updated).toContain(
      "import { provideSecurityConfig, type SecurityConfig } from '@angular-helpers/security';",
    );
    expect(updated).toContain('export const providers = provideSecurityConfig(cfg);');
  });

  it('is idempotent when run multiple times', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/app.config.ts',
      `import { provideSecurity } from '@angular-helpers/security';

export const providers = provideSecurity({ enableWebCrypto: true });
`,
    );

    const firstRun = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const afterFirst = firstRun.readContent('src/app/app.config.ts');

    const secondRun = await runner.runSchematic('migration-v22-12-0', {}, firstRun);
    expect(secondRun.readContent('src/app/app.config.ts')).toBe(afterFirst);
  });

  it('preserves declaration-level import type prefix when rewriting a type-only import declaration', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/type-only.config.ts',
      `import type { provideSecurity, SecurityConfig } from '@angular-helpers/security';

const cfg: SecurityConfig = { enableJwt: true };
export const providers = provideSecurity(cfg);
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-12-0', {}, tree);
    const updated = resultTree.readContent('src/app/type-only.config.ts');

    expect(updated).toContain(
      "import type { provideSecurityConfig, SecurityConfig } from '@angular-helpers/security';",
    );
    expect(updated).toContain('export const providers = provideSecurityConfig(cfg);');
  });
});
