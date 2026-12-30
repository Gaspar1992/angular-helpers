#!/usr/bin/env node
/* oxlint-disable no-console */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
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
const srcSchematicsDir = path.join(cwd, 'schematics');
const collectionJsonPath = path.join(srcSchematicsDir, 'collection.json');
const distSchematicsDir = path.resolve(cwd, `../../dist/${pkgName}/schematics`);

if (!existsSync(collectionJsonPath)) {
  console.error(`Schematic collection not found: ${collectionJsonPath}`);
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

async function copyValidatedSchema(kind, entryName, schemaSpec, srcDir, distDir) {
  if (schemaSpec === undefined) {
    return;
  }
  if (typeof schemaSpec !== 'string' || schemaSpec.trim().length === 0) {
    console.error(`${kind} "${entryName}" declares an invalid "schema" path.`);
    process.exit(1);
  }

  const resolvedSrcDir = path.resolve(srcDir);
  const schemaSrcPath = path.resolve(resolvedSrcDir, schemaSpec);
  if (!schemaSrcPath.startsWith(`${resolvedSrcDir}${path.sep}`)) {
    console.error(`${kind} "${entryName}" schema path "${schemaSpec}" escapes ${resolvedSrcDir}.`);
    process.exit(1);
  }

  if (!existsSync(schemaSrcPath) || !statSync(schemaSrcPath).isFile()) {
    console.error(
      `${kind} "${entryName}" schema file not found for "${schemaSpec}" at ${schemaSrcPath}.`,
    );
    process.exit(1);
  }

  let schemaRaw;
  try {
    schemaRaw = await readFile(schemaSrcPath, 'utf8');
    JSON.parse(schemaRaw);
  } catch (err) {
    console.error(
      `${kind} "${entryName}" schema "${schemaSpec}" is not valid JSON (${schemaSrcPath}): ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  }

  const schemaOutPath = path.join(distDir, path.relative(resolvedSrcDir, schemaSrcPath));
  await writeFileAtomic(schemaOutPath, schemaRaw);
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

// 2. Bundle self-contained CommonJS factories (.cjs) for all schematics in collection.json
const collectionSrc = await readFile(collectionJsonPath, 'utf8');
const collectionJson = JSON.parse(collectionSrc);
const collectionSchematics = collectionJson.schematics ?? {};

for (const [schematicName, schematicDef] of Object.entries(collectionSchematics)) {
  if (!schematicDef || typeof schematicDef.factory !== 'string') {
    continue;
  }

  const factorySrcPath = resolveFactorySourcePath(srcSchematicsDir, schematicDef.factory);
  if (!factorySrcPath) {
    console.error(
      `Schematic "${schematicName}" factory source not found for "${schematicDef.factory}" in ${srcSchematicsDir}`,
    );
    process.exit(1);
  }

  const relFromSchematics = path.relative(srcSchematicsDir, factorySrcPath);
  const schematicOutFile = path.join(distSchematicsDir, relFromSchematics.replace(/\.ts$/, '.cjs'));

  const schematicBuild = await build({
    entryPoints: [factorySrcPath],
    outfile: schematicOutFile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2020',
    external: EXTERNAL_DEPS,
    define: buildDefine,
    logLevel: 'info',
    write: false,
  });
  await writeFileAtomic(schematicOutFile, schematicBuild.outputFiles[0].contents);

  await copyValidatedSchema(
    'Schematic',
    schematicName,
    schematicDef.schema,
    srcSchematicsDir,
    distSchematicsDir,
  );

  const filesSrcDir = path.join(path.dirname(factorySrcPath), 'files');
  if (existsSync(filesSrcDir)) {
    const filesOutDir = path.join(distSchematicsDir, path.relative(srcSchematicsDir, filesSrcDir));
    await copyDirAtomic(filesSrcDir, filesOutDir);
  }
}

// 3. Atomically copy and normalize collection.json
await writeFileAtomic(
  path.join(distSchematicsDir, 'collection.json'),
  normalizeFactoryPaths(collectionSrc),
);

// 4. Detect schematics/migrations.json, bundle migration factories to .cjs, and copy migrations.json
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

    await copyValidatedSchema(
      'Migration',
      migrationName,
      migrationDef.schema,
      srcSchematicsDir,
      distSchematicsDir,
    );
  }

  const distMigrationsJsonPath = path.join(distSchematicsDir, 'migrations.json');
  const normalizedMigrations = normalizeFactoryPaths(migrationsRaw);
  await writeFileAtomic(distMigrationsJsonPath, normalizedMigrations);
}

console.log(`Built schematics for @angular-helpers/${pkgName} -> ${distSchematicsDir}`);
