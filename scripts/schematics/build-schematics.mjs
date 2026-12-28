#!/usr/bin/env node
/* oxlint-disable no-console */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

async function writeFileAtomic(destPath, content) {
  mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await writeFile(tmpPath, content);
    await rename(tmpPath, destPath);
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

async function copyFileAtomic(srcPath, destPath) {
  const content = await readFile(srcPath);
  await writeFileAtomic(destPath, content);
}

async function copyDirAtomic(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  const entries = await readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcEntry = path.join(srcDir, entry.name);
    const destEntry = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirAtomic(srcEntry, destEntry);
    } else {
      await copyFileAtomic(srcEntry, destEntry);
    }
  }
}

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

const pkgJsonPath = path.join(cwd, 'package.json');
if (!existsSync(pkgJsonPath)) {
  console.error(`Package manifest not found: ${pkgJsonPath}`);
  process.exit(1);
}
const pkgJson = JSON.parse(await readFile(pkgJsonPath, 'utf8'));
if (typeof pkgJson.version !== 'string' || pkgJson.version.trim().length === 0) {
  console.error(`Missing valid "version" in ${pkgJsonPath}`);
  process.exit(1);
}
const packageCaretVersion = `^${pkgJson.version.trim()}`;
const buildDefine = {
  __ANGULAR_HELPERS_PACKAGE_VERSION__: JSON.stringify(packageCaretVersion),
};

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
const ngAddBuild = await build({
  entryPoints: [entryPoint],
  outfile: outFile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2020',
  external: EXTERNAL_DEPS,
  define: buildDefine,
  logLevel: 'info',
  write: false,
});
await writeFileAtomic(outFile, ngAddBuild.outputFiles[0].contents);

// 3. Atomically copy and normalize collection.json, schema.json, and optional template files
const collectionSrc = await readFile(path.join(cwd, 'schematics/collection.json'), 'utf8');
await writeFileAtomic(
  path.join(distSchematicsDir, 'collection.json'),
  normalizeFactoryPaths(collectionSrc),
);
if (existsSync(path.join(cwd, 'schematics/ng-add/schema.json'))) {
  await copyFileAtomic(
    path.join(cwd, 'schematics/ng-add/schema.json'),
    path.join(distSchematicsDir, 'ng-add/schema.json'),
  );
}
if (existsSync(path.join(cwd, 'schematics/ng-add/files'))) {
  await copyDirAtomic(
    path.join(cwd, 'schematics/ng-add/files'),
    path.join(distSchematicsDir, 'ng-add/files'),
  );
}

// 4. Detect schematics/migrations.json, bundle migration factories to .cjs, and copy migrations.json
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

    const migrationBuild = await build({
      entryPoints: [factorySrcPath],
      outfile: migrationOutFile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'es2020',
      external: EXTERNAL_DEPS,
      define: buildDefine,
      logLevel: 'info',
      write: false,
    });
    await writeFileAtomic(migrationOutFile, migrationBuild.outputFiles[0].contents);

    if (typeof migrationDef.schema === 'string') {
      const schemaSrcPath = path.resolve(srcSchematicsDir, migrationDef.schema);
      if (existsSync(schemaSrcPath)) {
        const schemaOutPath = path.join(
          distSchematicsDir,
          path.relative(srcSchematicsDir, schemaSrcPath),
        );
        await copyFileAtomic(schemaSrcPath, schemaOutPath);
      }
    }
  }

  const distMigrationsJsonPath = path.join(distSchematicsDir, 'migrations.json');
  const normalizedMigrations = normalizeFactoryPaths(migrationsRaw);
  await writeFileAtomic(distMigrationsJsonPath, normalizedMigrations);
}

console.log(`Built schematics for @angular-helpers/${pkgName} -> ${distSchematicsDir}`);
