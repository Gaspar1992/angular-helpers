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

const EXTERNAL_DEPS = [
  '@angular-devkit/core',
  '@angular-devkit/schematics',
  '@angular-devkit/schematics/tasks',
  '@schematics/angular',
  '@schematics/angular/utility',
  'typescript',
];

function normalizeFactoryPaths(jsonContent) {
  return jsonContent.replace(/\.js(?=["#])/g, '.cjs');
}

function resolveFactorySourcePath(baseDir, factorySpec) {
  const [rawPath] = factorySpec.split('#');
  const stripped = rawPath.replace(/\.(?:c?js|ts)$/, '');
  const candidates = [
    path.resolve(baseDir, `${stripped}.ts`),
    path.resolve(baseDir, stripped, 'index.ts'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

// 1. Strict TypeScript type-check (covers both ng-add and migrations via tsconfig.schematics.json)
if (existsSync(tsconfigPath)) {
  const tscResult = spawnSync('pnpm', ['exec', 'tsc', '-p', tsconfigPath, '--noEmit'], {
    cwd,
    stdio: 'inherit',
  });
  if (tscResult.status !== 0) {
    process.exit(tscResult.status ?? 1);
  }
}

// 2. Bundle self-contained CommonJS factory (.cjs) for ng-add with shared utilities inlined
mkdirSync(path.dirname(outFile), { recursive: true });
await build({
  entryPoints: [entryPoint],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2020',
  external: EXTERNAL_DEPS,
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

// 4. Normalize factory references to .cjs in collection.json
const collectionPath = path.join(distSchematicsDir, 'collection.json');
const collectionContent = await readFile(collectionPath, 'utf8');
const updatedCollection = normalizeFactoryPaths(collectionContent);
if (updatedCollection !== collectionContent) {
  await writeFile(collectionPath, updatedCollection, 'utf8');
}

// 5. Detect schematics/migrations.json, bundle migration factories to .cjs, and copy migrations.json
const srcSchematicsDir = path.join(cwd, 'schematics');
const srcMigrationsJsonPath = path.join(srcSchematicsDir, 'migrations.json');
if (existsSync(srcMigrationsJsonPath)) {
  const migrationsRaw = await readFile(srcMigrationsJsonPath, 'utf8');
  const migrationsJson = JSON.parse(migrationsRaw);
  const schematicsMap = migrationsJson.schematics ?? {};

  for (const [migrationName, migrationDef] of Object.entries(schematicsMap)) {
    if (!migrationDef || typeof migrationDef.factory !== 'string') {
      continue;
    }

    const factorySrcPath = resolveFactorySourcePath(srcSchematicsDir, migrationDef.factory);
    if (!factorySrcPath) {
      console.error(
        `Migration "${migrationName}" factory source not found for "${migrationDef.factory}" in ${srcSchematicsDir}`,
      );
      process.exit(1);
    }

    const relFromSchematics = path.relative(srcSchematicsDir, factorySrcPath);
    const migrationOutFile = path.join(
      distSchematicsDir,
      relFromSchematics.replace(/\.ts$/, '.cjs'),
    );
    mkdirSync(path.dirname(migrationOutFile), { recursive: true });

    await build({
      entryPoints: [factorySrcPath],
      outfile: migrationOutFile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'es2020',
      external: EXTERNAL_DEPS,
      logLevel: 'info',
    });

    if (typeof migrationDef.schema === 'string') {
      const schemaSrcPath = path.resolve(srcSchematicsDir, migrationDef.schema);
      if (existsSync(schemaSrcPath)) {
        const schemaOutPath = path.join(
          distSchematicsDir,
          path.relative(srcSchematicsDir, schemaSrcPath),
        );
        mkdirSync(path.dirname(schemaOutPath), { recursive: true });
        cpSync(schemaSrcPath, schemaOutPath);
      }
    }
  }

  const distMigrationsJsonPath = path.join(distSchematicsDir, 'migrations.json');
  const normalizedMigrations = normalizeFactoryPaths(migrationsRaw);
  await writeFile(distMigrationsJsonPath, normalizedMigrations, 'utf8');
}

console.log(`Built schematics for @angular-helpers/${pkgName} -> ${distSchematicsDir}`);
