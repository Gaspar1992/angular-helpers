/* oxlint-disable no-console */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import ts from 'typescript';

const PACKAGES = [
  'core',
  'browser-web-apis',
  'storage',
  'security',
  'worker-http',
  'openlayers',
  'testing',
  'yjs',
];

function getPackageName(specifier) {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.slice(0, 2).join('/');
  }
  return specifier.split('/')[0];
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

function validatePackageDependencies(pkg, distDir) {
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

  return ok;
}

console.log('🔎 Starting package exports, types, and peer dependency validation...');

const results = [];
let hasError = false;

for (const pkg of PACKAGES) {
  const distDir = path.resolve(`dist/${pkg}`);
  if (!fs.existsSync(distDir)) {
    console.error(
      `❌ Dist folder missing for @angular-helpers/${pkg} at ${distDir}. Run build first.`,
    );
    results.push({ pkg, publint: 'MISSING', attw: 'MISSING', peers: 'MISSING' });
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

  if (!publintOk || !attwOk || !peersOk) {
    hasError = true;
  }

  results.push({
    pkg,
    publint: publintOk ? 'PASS' : 'FAIL',
    attw: attwOk ? 'PASS' : 'FAIL',
    peers: peersOk ? 'PASS' : 'FAIL',
  });
}

console.log('\n========================================');
console.log('📋 Summary of Package Verification:');
console.log('========================================');
for (const r of results) {
  const status = r.publint === 'PASS' && r.attw === 'PASS' && r.peers === 'PASS' ? '✅' : '❌';
  console.log(
    `${status} @angular-helpers/${r.pkg.padEnd(18)} | publint: ${r.publint} | attw: ${r.attw} | peers: ${r.peers}`,
  );
}
console.log('========================================');

if (hasError) {
  console.error('\n❌ Package validation failed.');
  process.exit(1);
} else {
  console.log('\n✅ All packages passed publint, attw, and peer dependency checks successfully.');
}
