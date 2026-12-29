import { dirname, join, extname } from 'node:path';
import fs from 'node:fs';
import {
  findUndeclaredRequires,
  getSchematicsVersionManifestSources,
} from '../../../scripts/lib/schematics-require-validator.mjs';

const packageDir = join(import.meta.dirname, '..');
const repoRoot = join(packageDir, '../..');
const srcDir = join(packageDir, 'src');
const distDir = join(repoRoot, 'dist/schematics');

function copyRecursiveSync(src, dest) {
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats.isDirectory();
  if (isDirectory) {
    fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach((childItemName) => {
      copyRecursiveSync(join(src, childItemName), join(dest, childItemName));
    });
  } else {
    fs.mkdirSync(dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function processDirectory(dir) {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      processDirectory(fullPath);
    } else if (extname(file) === '.js') {
      const cjsPath = fullPath.slice(0, -3) + '.cjs';
      let content = fs.readFileSync(fullPath, 'utf8');

      // Update any relative require paths from .js to .cjs
      content = content.replace(/require\("(\.\.?\/[^"]+)\.js"\)/g, 'require("$1.cjs")');
      content = content.replace(/require\('(\.\.?\/[^']+)\.js'\)/g, "require('$1.cjs')");

      fs.writeFileSync(cjsPath, content, 'utf8');
      fs.unlinkSync(fullPath);
    }
  }
}

// 1. Copy collection.json, migrations.json, README.md, LICENSE, and sanitized package.json
fs.mkdirSync(distDir, { recursive: true });
fs.copyFileSync(join(packageDir, 'collection.json'), join(distDir, 'collection.json'));
const migrationsJsonPath = join(packageDir, 'migrations.json');
if (fs.existsSync(migrationsJsonPath)) {
  fs.copyFileSync(migrationsJsonPath, join(distDir, 'migrations.json'));
}
fs.copyFileSync(join(packageDir, 'README.md'), join(distDir, 'README.md'));

const rootLicensePath = join(repoRoot, 'LICENSE');
if (fs.existsSync(rootLicensePath)) {
  fs.copyFileSync(rootLicensePath, join(distDir, 'LICENSE'));
}

const rawPkg = JSON.parse(fs.readFileSync(join(packageDir, 'package.json'), 'utf8'));
const { devDependencies: _devDeps, scripts: _scripts, ...publishablePkg } = rawPkg;
fs.writeFileSync(
  join(distDir, 'package.json'),
  JSON.stringify(publishablePkg, null, 2) + '\n',
  'utf8',
);

// 2. Process compiled JS files in dist
processDirectory(distDir);

// 3. Generate version manifest from workspace package.json files
const versionManifest = {};
for (const [pkgName, pkgJsonPath] of getSchematicsVersionManifestSources(repoRoot)) {
  const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  if (typeof pkgJson.version !== 'string' || pkgJson.version.trim().length === 0) {
    throw new Error(`Missing valid "version" in ${pkgJsonPath} for ${pkgName}`);
  }
  versionManifest[pkgName] = `^${pkgJson.version.trim()}`;
}

const utilsDistDir = join(distDir, 'utils');
fs.mkdirSync(utilsDistDir, { recursive: true });
fs.writeFileSync(
  join(utilsDistDir, 'versions.json'),
  JSON.stringify(versionManifest, null, 2) + '\n',
  'utf8',
);

function validateCompiledRequires(dir, pkgJson) {
  const { undeclared } = findUndeclaredRequires(dir, pkgJson);
  if (undeclared.length > 0) {
    const details = undeclared
      .map(({ dependency, files }) => `  - "${dependency}" (required by ${files.join(', ')})`)
      .join('\n');
    throw new Error(
      `Undeclared external require() dependency in ${pkgJson.name}:\n${details}\nAdd it to dependencies or peerDependencies in libs/schematics/package.json.`,
    );
  }
}

// 4. Copy templates and JSON schemas from src to dist
if (fs.existsSync(srcDir)) {
  const items = fs.readdirSync(srcDir);
  for (const item of items) {
    const srcPath = join(srcDir, item);
    const destPath = join(distDir, item);

    if (fs.statSync(srcPath).isDirectory()) {
      const subItems = fs.readdirSync(srcPath);
      for (const subItem of subItems) {
        const subSrcPath = join(srcPath, subItem);
        const subDestPath = join(destPath, subItem);
        if (subItem === 'files' || subItem === 'schema.json') {
          copyRecursiveSync(subSrcPath, subDestPath);
        }
      }
    }
  }
}

// 5. Verify all compiled .cjs files only require declared dependencies or peerDependencies
validateCompiledRequires(distDir, publishablePkg);

console.log('Schematics build post-processing complete.');
