#!/usr/bin/env node
/* oxlint-disable no-console */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const pkgName = process.argv[2];
if (!pkgName) {
  console.error('Usage: node scripts/schematics/build-schematics.mjs <package-name>');
  process.exit(1);
}

const cwd = process.cwd();
const tsconfigPath = path.join(cwd, 'tsconfig.schematics.json');
const entryPoint = path.join(cwd, 'schematics/ng-add/index.ts');
const distSchematicsDir = path.resolve(cwd, `../../dist/${pkgName}/schematics`);
const outFile = path.join(distSchematicsDir, 'ng-add/index.cjs');

if (!existsSync(entryPoint)) {
  console.error(`Schematic entry point not found: ${entryPoint}`);
  process.exit(1);
}

// 1. Strict TypeScript type-check
if (existsSync(tsconfigPath)) {
  const tscResult = spawnSync('pnpm', ['exec', 'tsc', '-p', tsconfigPath, '--noEmit'], {
    cwd,
    stdio: 'inherit',
  });
  if (tscResult.status !== 0) {
    process.exit(tscResult.status ?? 1);
  }
}

// 2. Bundle self-contained CommonJS factory (.cjs) with shared utilities inlined
mkdirSync(path.dirname(outFile), { recursive: true });
await build({
  entryPoints: [entryPoint],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2020',
  external: [
    '@angular-devkit/core',
    '@angular-devkit/schematics',
    '@angular-devkit/schematics/tasks',
  ],
  logLevel: 'info',
});

// 3. Copy collection.json, schema.json, and optional template files
cpSync(
  path.join(cwd, 'schematics/collection.json'),
  path.join(distSchematicsDir, 'collection.json'),
);
if (existsSync(path.join(cwd, 'schematics/ng-add/schema.json'))) {
  cpSync(
    path.join(cwd, 'schematics/ng-add/schema.json'),
    path.join(distSchematicsDir, 'ng-add/schema.json'),
  );
}
if (existsSync(path.join(cwd, 'schematics/ng-add/files'))) {
  cpSync(path.join(cwd, 'schematics/ng-add/files'), path.join(distSchematicsDir, 'ng-add/files'), {
    recursive: true,
  });
}

// 4. Normalize factory references to .cjs
const collectionPath = path.join(distSchematicsDir, 'collection.json');
const collectionContent = await readFile(collectionPath, 'utf8');
const updatedCollection = collectionContent.replace(/\.js"/g, '.cjs"');
if (updatedCollection !== collectionContent) {
  await writeFile(collectionPath, updatedCollection, 'utf8');
}

console.log(`Built schematics for @angular-helpers/${pkgName} -> ${distSchematicsDir}`);
