/* oxlint-disable no-console */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import {
  findUndeclaredRequires,
  getPackageName,
  getSchematicsVersionManifestSources,
} from './lib/schematics-require-validator.mjs';
import { discoverWorkspacePackages } from './lib/workspace-packages.mjs';
import {
  validatePackageManifestMetadata,
  validatePackageReadmeExports,
  validatePackageReadmeLinks,
  validatePackageReadmeVersion,
  validatePublishableLibraryDocsParity,
  validateReadmeLocaleParity,
} from './package-metadata-checks.mjs';

export function getLintPackages(rootDir) {
  const discovered = discoverWorkspacePackages(rootDir);
  return {
    apfPackages: discovered.apfSlugs,
    hasSchematics: discovered.schematicsPackage !== null,
  };
}

function collectFiles(dir, extension, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, extension, results);
    } else if (entry.name.endsWith(extension)) {
      results.push(fullPath);
    }
  }
  return results;
}

function collectStaticImportSpecifiers(filePath, scriptKind) {
  const code = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, false, scriptKind);
  const specifiers = new Set();

  for (const stmt of sourceFile.statements) {
    if (
      (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      specifiers.add(stmt.moduleSpecifier.text);
    }
  }

  return specifiers;
}

function resolveRootFesm2022Path(distDir, pkgJson) {
  const rootExport = pkgJson.exports?.['.'];
  let candidate = null;

  if (typeof rootExport === 'string') {
    candidate = rootExport;
  } else if (rootExport && typeof rootExport === 'object') {
    candidate =
      rootExport.default ?? rootExport.esm2022 ?? rootExport.import ?? rootExport.module ?? null;
  }

  if (typeof candidate !== 'string' || candidate.trim().length === 0) {
    return null;
  }

  const resolvedDistDir = path.resolve(distDir);
  const resolvedBundle = path.resolve(resolvedDistDir, candidate);
  if (
    !resolvedBundle.startsWith(`${resolvedDistDir}${path.sep}`) ||
    !fs.existsSync(resolvedBundle) ||
    !fs.statSync(resolvedBundle).isFile()
  ) {
    return null;
  }

  return resolvedBundle;
}

export function validatePackageDependencies(pkg, distDir) {
  const pkgJsonPath = path.join(distDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    console.error(`❌ Missing package.json for @angular-helpers/${pkg} at ${pkgJsonPath}.`);
    return false;
  }

  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const fesmFiles = collectFiles(path.join(distDir, 'fesm2022'), '.mjs');
  const typeFiles = collectFiles(path.join(distDir, 'types'), '.d.ts');

  if (fesmFiles.length === 0) {
    console.error(`❌ No FESM2022 bundles found for @angular-helpers/${pkg} in ${distDir}.`);
    return false;
  }

  const importedFromFiles = new Map();

  const recordImports = (files, scriptKind) => {
    for (const filePath of files) {
      const relPath = path.relative(distDir, filePath);
      for (const specifier of collectStaticImportSpecifiers(filePath, scriptKind)) {
        if (
          specifier.startsWith('.') ||
          specifier.startsWith('/') ||
          specifier.startsWith('node:') ||
          isBuiltin(specifier)
        ) {
          continue;
        }
        const depName = getPackageName(specifier);
        if (depName === pkgJson.name) continue;

        if (!importedFromFiles.has(depName)) {
          importedFromFiles.set(depName, new Set());
        }
        importedFromFiles.get(depName).add(relPath);
      }
    }
  };

  recordImports(fesmFiles, ts.ScriptKind.JS);
  recordImports(typeFiles, ts.ScriptKind.TS);

  const declaredDeps = new Set([
    ...Object.keys(pkgJson.dependencies ?? {}),
    ...Object.keys(pkgJson.peerDependencies ?? {}),
  ]);

  const optionalPeers = new Set(
    Object.entries(pkgJson.peerDependenciesMeta ?? {})
      .filter(([, meta]) => meta?.optional === true)
      .map(([name]) => name),
  );

  let ok = true;

  for (const [depName, files] of [...importedFromFiles.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (!declaredDeps.has(depName)) {
      console.error(
        `❌ Undeclared external import "${depName}" in ${pkgJson.name} (imported by ${[...files].join(', ')}) — add it to dependencies or peerDependencies.`,
      );
      ok = false;
    }
  }

  for (const peerName of Object.keys(pkgJson.peerDependencies ?? {}).sort()) {
    if (!optionalPeers.has(peerName) && !importedFromFiles.has(peerName)) {
      console.error(
        `❌ Unused required peerDependency "${peerName}" in ${pkgJson.name} — remove it or mark it optional in peerDependenciesMeta.`,
      );
      ok = false;
    }
  }

  const rootFesmPath = resolveRootFesm2022Path(distDir, pkgJson);
  if (!rootFesmPath) {
    console.error(
      `❌ Could not resolve root FESM2022 bundle from exports["."] for ${pkgJson.name} in ${distDir}.`,
    );
    ok = false;
  } else if (optionalPeers.size > 0) {
    const rootRelPath = path.relative(distDir, rootFesmPath);
    const rootOptionalImports = new Set();

    for (const specifier of collectStaticImportSpecifiers(rootFesmPath, ts.ScriptKind.JS)) {
      if (
        specifier.startsWith('.') ||
        specifier.startsWith('/') ||
        specifier.startsWith('node:') ||
        isBuiltin(specifier)
      ) {
        continue;
      }
      const depName = getPackageName(specifier);
      if (depName === pkgJson.name) continue;
      if (optionalPeers.has(depName)) {
        rootOptionalImports.add(depName);
      }
    }

    for (const depName of [...rootOptionalImports].sort()) {
      console.error(
        `❌ Root FESM2022 bundle "${rootRelPath}" in ${pkgJson.name} statically imports optional peer "${depName}" — move helpers depending on "${depName}" to a secondary entry point.`,
      );
      ok = false;
    }
  }

  return ok;
}

function resolveBuiltFactoryPath(migrationsDir, factorySpec) {
  const [rawPath] = factorySpec.split('#');
  if (!rawPath || rawPath.trim().length === 0) {
    return null;
  }
  const basePath = path.resolve(migrationsDir, rawPath);
  const candidates = [
    basePath,
    `${basePath}.cjs`,
    `${basePath}.js`,
    path.join(basePath, 'index.cjs'),
    path.join(basePath, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function validateOptionalSchemaFile(kind, name, schemaSpec, baseDir, resolvedDistDir, pkgName) {
  if (schemaSpec === undefined) {
    return true;
  }
  if (typeof schemaSpec !== 'string' || schemaSpec.trim().length === 0) {
    console.error(
      `❌ ${kind} "${name}" in ${pkgName} has an invalid "schema" path (expected non-empty string).`,
    );
    return false;
  }
  const schemaPath = path.resolve(baseDir, schemaSpec);
  if (!schemaPath.startsWith(`${resolvedDistDir}${path.sep}`)) {
    console.error(
      `❌ ${kind} "${name}" schema path "${schemaSpec}" escapes dist directory in ${pkgName}.`,
    );
    return false;
  }
  if (!fs.existsSync(schemaPath) || !fs.statSync(schemaPath).isFile()) {
    console.error(
      `❌ ${kind} "${name}" schema "${schemaSpec}" does not exist in ${resolvedDistDir} for ${pkgName}.`,
    );
    return false;
  }
  try {
    JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  } catch (err) {
    console.error(
      `❌ Failed to parse ${kind.toLowerCase()} "${name}" schema ${schemaPath} for ${pkgName}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
  return true;
}

export function validateNgUpdate(pkg, distDir) {
  const pkgJsonPath = path.join(distDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    console.error(`❌ Missing package.json for @angular-helpers/${pkg} at ${pkgJsonPath}.`);
    return false;
  }

  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  const migrationsRelPath = pkgJson['ng-update']?.migrations;
  if (typeof migrationsRelPath !== 'string' || migrationsRelPath.trim().length === 0) {
    console.error(
      `❌ Missing "ng-update.migrations" declaration in ${pkgJson.name} (${pkgJsonPath}).`,
    );
    return false;
  }

  const resolvedDistDir = path.resolve(distDir);
  const migrationsJsonPath = path.resolve(resolvedDistDir, migrationsRelPath);
  if (!migrationsJsonPath.startsWith(`${resolvedDistDir}${path.sep}`)) {
    console.error(
      `❌ "ng-update.migrations" path "${migrationsRelPath}" escapes dist directory in ${pkgJson.name}.`,
    );
    return false;
  }

  if (!fs.existsSync(migrationsJsonPath)) {
    console.error(
      `❌ Referenced ng-update migrations file not found for ${pkgJson.name}: ${migrationsJsonPath}.`,
    );
    return false;
  }

  let migrationsJson;
  try {
    migrationsJson = JSON.parse(fs.readFileSync(migrationsJsonPath, 'utf8'));
  } catch (err) {
    console.error(
      `❌ Failed to parse ${migrationsJsonPath} for ${pkgJson.name}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }

  if (!migrationsJson.schematics || typeof migrationsJson.schematics !== 'object') {
    console.error(`❌ Invalid migrations.json (missing "schematics" object) in ${pkgJson.name}.`);
    return false;
  }

  let ok = true;
  const migrationsDir = path.dirname(migrationsJsonPath);
  for (const [name, def] of Object.entries(migrationsJson.schematics)) {
    if (!def || typeof def !== 'object') {
      console.error(`❌ Invalid migration entry "${name}" in ${pkgJson.name}.`);
      ok = false;
      continue;
    }
    if (typeof def.version !== 'string' || def.version.trim().length === 0) {
      console.error(`❌ Migration "${name}" in ${pkgJson.name} is missing a valid "version".`);
      ok = false;
    }
    if (typeof def.factory !== 'string' || def.factory.trim().length === 0) {
      console.error(`❌ Migration "${name}" in ${pkgJson.name} is missing a valid "factory".`);
      ok = false;
    } else {
      const factoryFile = resolveBuiltFactoryPath(migrationsDir, def.factory);
      if (!factoryFile || !factoryFile.startsWith(`${resolvedDistDir}${path.sep}`)) {
        console.error(
          `❌ Migration "${name}" factory "${def.factory}" does not exist in ${distDir} for ${pkgJson.name}.`,
        );
        ok = false;
      }
    }
    if (
      !validateOptionalSchemaFile(
        'Migration',
        name,
        def.schema,
        migrationsDir,
        resolvedDistDir,
        pkgJson.name,
      )
    ) {
      ok = false;
    }
  }

  return ok;
}

export function validatePackageSchematics(pkg, distDir) {
  const pkgJsonPath = path.join(distDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    console.error(`❌ Missing package.json for @angular-helpers/${pkg} at ${pkgJsonPath}.`);
    return false;
  }

  let pkgJson;
  try {
    pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch (err) {
    console.error(
      `❌ Failed to parse ${pkgJsonPath}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }

  const pkgName = pkgJson.name ?? `@angular-helpers/${pkg}`;
  const schematicsRelPath = pkgJson.schematics;
  if (typeof schematicsRelPath !== 'string' || schematicsRelPath.trim().length === 0) {
    console.error(`❌ Missing "schematics" declaration in ${pkgName} (${pkgJsonPath}).`);
    return false;
  }

  const resolvedDistDir = path.resolve(distDir);
  const collectionJsonPath = path.resolve(resolvedDistDir, schematicsRelPath);
  if (!collectionJsonPath.startsWith(`${resolvedDistDir}${path.sep}`)) {
    console.error(
      `❌ "schematics" path "${schematicsRelPath}" escapes dist directory in ${pkgName}.`,
    );
    return false;
  }

  if (!fs.existsSync(collectionJsonPath) || !fs.statSync(collectionJsonPath).isFile()) {
    console.error(
      `❌ Referenced schematics collection file not found for ${pkgName}: ${collectionJsonPath}.`,
    );
    return false;
  }

  let collectionJson;
  try {
    collectionJson = JSON.parse(fs.readFileSync(collectionJsonPath, 'utf8'));
  } catch (err) {
    console.error(
      `❌ Failed to parse ${collectionJsonPath} for ${pkgName}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }

  if (
    !collectionJson ||
    typeof collectionJson !== 'object' ||
    !collectionJson.schematics ||
    typeof collectionJson.schematics !== 'object' ||
    Array.isArray(collectionJson.schematics)
  ) {
    console.error(`❌ Invalid collection.json (missing "schematics" object) in ${pkgName}.`);
    return false;
  }

  let ok = true;
  const collectionDir = path.dirname(collectionJsonPath);
  for (const [name, def] of Object.entries(collectionJson.schematics)) {
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
      console.error(`❌ Invalid schematic entry "${name}" in ${pkgName}.`);
      ok = false;
      continue;
    }

    if (typeof def.factory !== 'string' || def.factory.trim().length === 0) {
      console.error(`❌ Schematic "${name}" in ${pkgName} is missing a valid "factory".`);
      ok = false;
    } else {
      const factoryFile = resolveBuiltFactoryPath(collectionDir, def.factory);
      if (!factoryFile || !factoryFile.startsWith(`${resolvedDistDir}${path.sep}`)) {
        console.error(
          `❌ Schematic "${name}" factory "${def.factory}" does not exist in ${distDir} for ${pkgName}.`,
        );
        ok = false;
      }
    }

    if (
      !validateOptionalSchemaFile(
        'Schematic',
        name,
        def.schema,
        collectionDir,
        resolvedDistDir,
        pkgName,
      )
    ) {
      ok = false;
    }
  }

  return ok;
}

export function validateSchematicsDependencies(distDir) {
  const pkgJsonPath = path.join(distDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    console.error(`❌ Missing package.json for @angular-helpers/schematics at ${pkgJsonPath}.`);
    return false;
  }

  let pkgJson;
  try {
    pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch (err) {
    console.error(
      `❌ Failed to parse ${pkgJsonPath}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }

  const { compiledFiles, undeclared } = findUndeclaredRequires(distDir, pkgJson);
  if (compiledFiles.length === 0) {
    console.error(
      `❌ No compiled .cjs/.js files found for @angular-helpers/schematics in ${distDir}.`,
    );
    return false;
  }

  let ok = true;
  for (const { dependency, files } of undeclared) {
    console.error(
      `❌ Undeclared external require("${dependency}") in ${pkgJson.name} (required by ${files.join(', ')}) — add it to dependencies or peerDependencies.`,
    );
    ok = false;
  }

  return ok;
}

function validateSchematicsPackage(distDir) {
  let ok = true;

  // 1. Validate dist/schematics/package.json has "ng-add": { "save": "devDependencies" }
  const pkgJsonPath = path.join(distDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    console.error(`❌ Missing package.json for @angular-helpers/schematics at ${pkgJsonPath}.`);
    return false;
  }

  let pkgJson;
  try {
    pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  } catch (err) {
    console.error(
      `❌ Failed to parse ${pkgJsonPath}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }

  if (pkgJson['ng-add']?.save !== 'devDependencies') {
    console.error(
      `❌ @angular-helpers/schematics package.json must declare "ng-add": { "save": "devDependencies" } (found ${JSON.stringify(pkgJson['ng-add'])}).`,
    );
    ok = false;
  }

  if (pkgJson.devDependencies !== undefined) {
    console.error(
      `❌ @angular-helpers/schematics dist package.json must not include devDependencies.`,
    );
    ok = false;
  }

  if (JSON.stringify(pkgJson).includes('catalog:')) {
    console.error(
      `❌ @angular-helpers/schematics dist package.json must not contain catalog: protocol strings.`,
    );
    ok = false;
  }

  // 2. Validate dist/schematics/collection.json has no single-version Angular 22 text
  const collectionJsonPath = path.join(distDir, 'collection.json');
  if (!fs.existsSync(collectionJsonPath)) {
    console.error(
      `❌ Missing collection.json for @angular-helpers/schematics at ${collectionJsonPath}.`,
    );
    ok = false;
  } else {
    try {
      const collectionJson = JSON.parse(fs.readFileSync(collectionJsonPath, 'utf8'));
      const schematics = collectionJson?.schematics;
      if (!schematics || typeof schematics !== 'object') {
        console.error(
          `❌ Invalid collection.json (missing "schematics" object) in ${collectionJsonPath}.`,
        );
        ok = false;
      } else {
        for (const [name, def] of Object.entries(schematics)) {
          const description = typeof def?.description === 'string' ? def.description : '';
          if (/\bAngular\s+22\b/i.test(description)) {
            console.error(
              `❌ Schematic "${name}" description in ${collectionJsonPath} references single-version "Angular 22" instead of Angular 20-22: "${description}".`,
            );
            ok = false;
          }
        }
        for (const generatorName of ['api-service', 'signal-store']) {
          const description =
            typeof schematics[generatorName]?.description === 'string'
              ? schematics[generatorName].description
              : '';
          if (!/Angular\s+20[-–]22/i.test(description)) {
            console.error(
              `❌ Schematic "${generatorName}" description in ${collectionJsonPath} must state Angular 20-22 support (found "${description}").`,
            );
            ok = false;
          }
        }
      }
    } catch (err) {
      console.error(
        `❌ Failed to parse ${collectionJsonPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
      ok = false;
    }
  }

  // 3. Validate generated dist/schematics/utils/versions.json matches workspace library versions
  const versionsJsonPath = path.join(distDir, 'utils', 'versions.json');
  if (!fs.existsSync(versionsJsonPath)) {
    console.error(
      `❌ Missing generated version manifest for @angular-helpers/schematics at ${versionsJsonPath}.`,
    );
    ok = false;
  } else {
    try {
      const versionsJson = JSON.parse(fs.readFileSync(versionsJsonPath, 'utf8'));
      for (const [pkgName, workspacePkgPath] of getSchematicsVersionManifestSources()) {
        if (!fs.existsSync(workspacePkgPath)) {
          console.error(`❌ Workspace package.json not found at ${workspacePkgPath}.`);
          ok = false;
          continue;
        }
        const workspacePkg = JSON.parse(fs.readFileSync(workspacePkgPath, 'utf8'));
        const expectedRange = `^${workspacePkg.version}`;
        const actualRange = versionsJson[pkgName];
        if (actualRange !== expectedRange) {
          console.error(
            `❌ Schematics version manifest drift for "${pkgName}": expected "${expectedRange}" (from ${workspacePkgPath}), found "${actualRange ?? 'undefined'}".`,
          );
          ok = false;
        }
      }
    } catch (err) {
      console.error(
        `❌ Failed to parse ${versionsJsonPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
      ok = false;
    }
  }

  // 4. Validate compiled .cjs/.js files only require declared dependencies or peerDependencies
  if (!validateSchematicsDependencies(distDir)) {
    ok = false;
  }

  return ok;
}

function validateMetadataAndReadme(pkg) {
  const manifestRes = validatePackageManifestMetadata(pkg);
  const readmeRes = validatePackageReadmeVersion(pkg);
  const exportsRes = validatePackageReadmeExports(pkg);
  const linksRes = validatePackageReadmeLinks(pkg);
  for (const err of [
    ...manifestRes.errors,
    ...readmeRes.errors,
    ...exportsRes.errors,
    ...linksRes.errors,
  ]) {
    console.error(`❌ ${err}`);
  }
  return manifestRes.ok && readmeRes.ok && exportsRes.ok && linksRes.ok;
}

function main() {
  console.log(
    '🔎 Starting package exports, types, peer dependency, ng-update, and discovery metadata validation...',
  );

  const { apfPackages, hasSchematics } = getLintPackages();
  const results = [];
  let hasError = false;

  for (const pkg of apfPackages) {
    const distDir = path.resolve(`dist/${pkg}`);
    const metadataOk = validateMetadataAndReadme(pkg);
    if (!metadataOk) {
      hasError = true;
    }

    if (!fs.existsSync(distDir)) {
      console.error(
        `❌ Dist folder missing for @angular-helpers/${pkg} at ${distDir}. Run build first.`,
      );
      results.push({
        pkg,
        publint: 'MISSING',
        attw: 'MISSING',
        peers: 'MISSING',
        ngUpdate: 'MISSING',
        metadata: metadataOk ? 'PASS' : 'FAIL',
        schematics: 'MISSING',
      });
      hasError = true;
      continue;
    }

    console.log(`\n📦 Validating @angular-helpers/${pkg}...`);

    // 1. Run publint
    const publintRes = spawnSync('pnpm', ['publint', `dist/${pkg}`], {
      stdio: 'inherit',
      encoding: 'utf8',
    });
    const publintOk = publintRes.status === 0;

    // 2. Run attw (--profile esm-only, ignoring internal-resolution-error for Node10 intra-package imports)
    const attwRes = spawnSync(
      'pnpm',
      [
        'attw',
        '--pack',
        `dist/${pkg}`,
        '--profile',
        'esm-only',
        '--ignore-rules',
        'internal-resolution-error',
      ],
      {
        stdio: 'inherit',
        encoding: 'utf8',
      },
    );
    const attwOk = attwRes.status === 0;

    // 3. Validate declared dependencies and peerDependencies against compiled imports
    const peersOk = validatePackageDependencies(pkg, distDir);

    // 4. Validate ng-update migrations manifest and referenced factory files
    const ngUpdateOk = validateNgUpdate(pkg, distDir);

    // 5. Validate APF schematics collection manifest, factories, and schemas
    const schematicsOk = validatePackageSchematics(pkg, distDir);

    if (!publintOk || !attwOk || !peersOk || !ngUpdateOk || !metadataOk || !schematicsOk) {
      hasError = true;
    }

    results.push({
      pkg,
      publint: publintOk ? 'PASS' : 'FAIL',
      attw: attwOk ? 'PASS' : 'FAIL',
      peers: peersOk ? 'PASS' : 'FAIL',
      ngUpdate: ngUpdateOk ? 'PASS' : 'FAIL',
      metadata: metadataOk ? 'PASS' : 'FAIL',
      schematics: schematicsOk ? 'PASS' : 'FAIL',
    });
  }

  // Also validate @angular-helpers/schematics ng-update manifest, metadata, README, and generated version manifest
  if (hasSchematics) {
    const schematicsDistDir = path.resolve('dist/schematics');
    const schematicsMetadataOk = validateMetadataAndReadme('schematics');
    if (!schematicsMetadataOk) {
      hasError = true;
    }

    if (!fs.existsSync(schematicsDistDir)) {
      console.error(
        `❌ Dist folder missing for @angular-helpers/schematics at ${schematicsDistDir}. Run build first.`,
      );
      results.push({
        pkg: 'schematics',
        publint: 'N/A',
        attw: 'N/A',
        peers: 'N/A',
        ngUpdate: 'MISSING',
        metadata: schematicsMetadataOk ? 'PASS' : 'FAIL',
        schematics: 'MISSING',
      });
      hasError = true;
    } else {
      console.log(
        '\n📦 Validating @angular-helpers/schematics manifest, metadata, and versions...',
      );
      const schematicsNgUpdateOk = validateNgUpdate('schematics', schematicsDistDir);
      const schematicsMetaOk = validateSchematicsPackage(schematicsDistDir);
      if (!schematicsNgUpdateOk || !schematicsMetaOk) {
        hasError = true;
      }
      results.push({
        pkg: 'schematics',
        publint: 'N/A',
        attw: 'N/A',
        peers: 'N/A',
        ngUpdate: schematicsNgUpdateOk ? 'PASS' : 'FAIL',
        metadata: schematicsMetadataOk ? 'PASS' : 'FAIL',
        schematics: schematicsMetaOk ? 'PASS' : 'FAIL',
      });
    }
  }

  // Validate root README.md <-> README.es.md parity
  console.log('\n🌐 Validating README.md / README.es.md parity...');
  const readmeParityRes = validateReadmeLocaleParity();
  if (!readmeParityRes.ok) {
    for (const err of readmeParityRes.errors) {
      console.error(`❌ ${err}`);
    }
    hasError = true;
  } else {
    console.log('✅ README.md and README.es.md are in sync.');
  }

  // Validate every publishable library under libs/ has a docs route, nav entry, and README row
  console.log('\n🧭 Validating publishable library docs/nav/README parity...');
  const docsParityRes = validatePublishableLibraryDocsParity();
  if (!docsParityRes.ok) {
    for (const err of docsParityRes.errors) {
      console.error(`❌ ${err}`);
    }
    hasError = true;
  } else {
    console.log(
      `✅ All ${docsParityRes.discoveredCount} publishable libraries have docs routes, navigation entries, and README rows.`,
    );
  }

  console.log('\n========================================');
  console.log('📋 Summary of Package Verification:');
  console.log('========================================');
  for (const r of results) {
    const isOk =
      (r.publint === 'PASS' || r.publint === 'N/A') &&
      (r.attw === 'PASS' || r.attw === 'N/A') &&
      (r.peers === 'PASS' || r.peers === 'N/A') &&
      r.ngUpdate === 'PASS' &&
      r.metadata === 'PASS' &&
      (r.schematics === undefined || r.schematics === 'PASS');
    const status = isOk ? '✅' : '❌';
    const extra = r.schematics ? ` | schematics: ${r.schematics}` : '';
    console.log(
      `${status} @angular-helpers/${r.pkg.padEnd(18)} | publint: ${r.publint.padEnd(4)} | attw: ${r.attw.padEnd(4)} | peers: ${r.peers.padEnd(4)} | ng-update: ${r.ngUpdate.padEnd(4)} | metadata: ${r.metadata}${extra}`,
    );
  }
  console.log('========================================');

  if (hasError) {
    console.error('\n❌ Package validation failed.');
    process.exit(1);
  } else {
    console.log(
      '\n✅ All packages passed publint, attw, peer dependency, ng-update, and metadata checks successfully.',
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main();
}
