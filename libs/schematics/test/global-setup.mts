import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

function getExpectedSchematicOutputs(workspaceRoot: string): string[] {
  const libsDir = path.join(workspaceRoot, 'libs');
  const expectedOutputs: string[] = [];

  for (const entry of readdirSync(libsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }

    const pkgDir = path.join(libsDir, entry.name);
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    if (!existsSync(pkgJsonPath)) {
      continue;
    }

    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
      scripts?: Record<string, string>;
    };
    if (!pkgJson.scripts?.['build:schematics']) {
      continue;
    }

    const distSchematicsDir = path.join(workspaceRoot, 'dist', entry.name, 'schematics');
    expectedOutputs.push(path.join(distSchematicsDir, 'collection.json'));

    if (existsSync(path.join(pkgDir, 'schematics', 'migrations.json'))) {
      expectedOutputs.push(path.join(distSchematicsDir, 'migrations.json'));
    }
  }

  return expectedOutputs;
}

export function setup(): void {
  const workspaceRoot = process.cwd();
  const skipBuild = process.env['SKIP_SCHEMATICS_BUILD'] === '1';

  if (skipBuild) {
    const expectedOutputs = getExpectedSchematicOutputs(workspaceRoot);
    if (expectedOutputs.length > 0 && expectedOutputs.every((filePath) => existsSync(filePath))) {
      return;
    }
  }

  execSync('pnpm -r --filter "./libs/*" --if-present run build:schematics', {
    cwd: workspaceRoot,
    stdio: 'inherit',
  });
}
