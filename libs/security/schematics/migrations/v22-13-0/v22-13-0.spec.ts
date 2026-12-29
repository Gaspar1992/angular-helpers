// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { SchematicTestRunner } from '@angular-devkit/schematics/testing';
import { Tree } from '@angular-devkit/schematics';
import { execSync } from 'node:child_process';
import * as path from 'node:path';

describe('security 22.13.0 ng-update migration', () => {
  const migrationsPath = path.resolve(process.cwd(), 'dist/security/schematics/migrations.json');

  beforeAll(() => {
    execSync('pnpm --filter @angular-helpers/security run build:schematics', {
      stdio: 'inherit',
    });
  });

  it('rewrites root barrel imports to domain secondary entry points while keeping provideSecurity at root', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/security.config.ts',
      `import {
  provideSecurity,
  WebCryptoService,
  withWebCrypto,
  JwtService,
  InputSanitizerService,
  RegexSecurityService,
  injectSessionIdle,
} from '@angular-helpers/security';

export const config = provideSecurity(withWebCrypto());
export { WebCryptoService, JwtService, InputSanitizerService, RegexSecurityService, injectSessionIdle };
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const updated = resultTree.readContent('src/app/security.config.ts');

    expect(updated).toContain("import { provideSecurity } from '@angular-helpers/security';");
    expect(updated).toContain(
      "import { WebCryptoService, withWebCrypto } from '@angular-helpers/security/crypto';",
    );
    expect(updated).toContain("import { JwtService } from '@angular-helpers/security/auth';");
    expect(updated).toContain(
      "import { InputSanitizerService } from '@angular-helpers/security/sanitization';",
    );
    expect(updated).toContain(
      "import { RegexSecurityService } from '@angular-helpers/security/regex';",
    );
    expect(updated).toContain(
      "import { injectSessionIdle } from '@angular-helpers/security/session';",
    );
  });

  it('is idempotent when run multiple times', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/auth.ts',
      `import { CsrfService, type CsrfConfig } from '@angular-helpers/security';

export type Cfg = CsrfConfig;
export { CsrfService };
`,
    );

    const firstRun = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const firstContent = firstRun.readContent('src/app/auth.ts');
    expect(firstContent).toContain(
      "import { CsrfService, type CsrfConfig } from '@angular-helpers/security/auth';",
    );
    expect(firstContent).not.toContain("from '@angular-helpers/security';");

    const secondRun = await runner.runSchematic('migration-v22-13-0', {}, firstRun);
    expect(secondRun.readContent('src/app/auth.ts')).toBe(firstContent);
  });

  it('preserves declaration-level import type when relocating type-only imports', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/types.ts',
      `import type { SecurityConfig, CsrfConfig, HashAlgorithm } from '@angular-helpers/security';

export type AppSecurity = {
  root: SecurityConfig;
  csrf: CsrfConfig;
  hash: HashAlgorithm;
};
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const updated = resultTree.readContent('src/app/types.ts');

    expect(updated).toContain("import type { SecurityConfig } from '@angular-helpers/security';");
    expect(updated).toContain("import type { CsrfConfig } from '@angular-helpers/security/auth';");
    expect(updated).toContain(
      "import type { HashAlgorithm } from '@angular-helpers/security/crypto';",
    );
  });

  it('downgrades declaration-level import type when merging relocated value imports into an existing target import', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/auth-merge.ts',
      `import type { CsrfConfig, JwtService } from '@angular-helpers/security/auth';
import { CsrfService, JwtService } from '@angular-helpers/security';

export type Cfg = CsrfConfig;
export { CsrfService, JwtService };
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const updated = resultTree.readContent('src/app/auth-merge.ts');

    expect(updated).toContain(
      "import { type CsrfConfig, JwtService, CsrfService } from '@angular-helpers/security/auth';",
    );
    expect(updated).not.toContain("from '@angular-helpers/security';");
  });

  it('preserves declaration-level import type when merging relocated type-only imports into an existing type-only target import', async () => {
    const runner = new SchematicTestRunner('@angular-helpers/security', migrationsPath);
    const tree = Tree.empty();
    tree.create(
      'src/app/auth-type-merge.ts',
      `import type { CsrfConfig } from '@angular-helpers/security/auth';
import type { JwtStandardClaims } from '@angular-helpers/security';

export type AuthTypes = { csrf: CsrfConfig; jwt: JwtStandardClaims };
`,
    );

    const resultTree = await runner.runSchematic('migration-v22-13-0', {}, tree);
    const updated = resultTree.readContent('src/app/auth-type-merge.ts');

    expect(updated).toContain(
      "import type { CsrfConfig, JwtStandardClaims } from '@angular-helpers/security/auth';",
    );
    expect(updated).not.toContain("from '@angular-helpers/security';");
  });
});
