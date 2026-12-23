#!/usr/bin/env node
/**
 * Package Metadata Generator
 *
 * This script generates metadata from actual source code exports, ensuring
 * documentation stays in sync with the library implementation.
 *
 * Run: npx tsx scripts/generate-package-metadata.ts
 *
 * Generates: apps/web/src/app/core/config/packages.generated.ts
 */

/* oxlint-disable no-console */

import * as fs from 'node:fs';

interface PackageMetadata {
  serviceCount: number;
  injectFnCount: number;
  experimentalServiceCount: number;
  services: string[];
  injectFunctions: string[];
  experimentalServices: string[];
  version: string;
}

function countServicesInDirectory(dirPath: string): { services: string[]; count: number } {
  const services: string[] = [];

  if (!fs.existsSync(dirPath)) {
    return { services: [], count: 0 };
  }

  const files = fs.readdirSync(dirPath);

  for (const file of files) {
    if (file.endsWith('.service.ts')) {
      const serviceName = file.replace('.service.ts', '');
      // Convert kebab-case to PascalCase for service name
      const pascalName = serviceName
        .split('-')
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join('');
      services.push(`${pascalName}Service`);
    }
  }

  return { services, count: services.length };
}

function countInjectFunctionsInDirectory(dirPath: string): { functions: string[]; count: number } {
  const functions: string[] = [];

  if (!fs.existsSync(dirPath)) {
    return { functions: [], count: 0 };
  }

  const files = fs.readdirSync(dirPath);

  for (const file of files) {
    if (file.startsWith('inject-') && file.endsWith('.ts') && !file.endsWith('.spec.ts')) {
      const fnName = file.replace('.ts', '');
      functions.push(fnName);
    }
  }

  return { functions, count: functions.length };
}

function getExperimentalServices(): string[] {
  const experimentalDir = 'libs/browser-web-apis/experimental/src';
  const { services } = countServicesInDirectory(experimentalDir);
  return services;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  isPrerelease: boolean;
  raw: string;
}

function parseSemver(version: string): ParsedSemver | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(version.trim());
  if (!match) {
    return null;
  }

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    isPrerelease: Boolean(match[4]),
    raw: version.trim(),
  };
}

function compareSemverDesc(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return b.major - a.major;
  if (a.minor !== b.minor) return b.minor - a.minor;
  if (a.patch !== b.patch) return b.patch - a.patch;
  if (a.isPrerelease !== b.isPrerelease) return a.isPrerelease ? 1 : -1;
  return 0;
}

function getWorkspaceReleaseVersion(libsDir = 'libs'): string {
  if (!fs.existsSync(libsDir)) {
    return 'unknown';
  }

  const versions: ParsedSemver[] = [];
  for (const entry of fs.readdirSync(libsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }

    const pkgPath = `${libsDir}/${entry.name}/package.json`;
    if (!fs.existsSync(pkgPath)) {
      continue;
    }

    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { version?: unknown };
    if (typeof pkg.version !== 'string') {
      continue;
    }

    const parsed = parseSemver(pkg.version);
    if (parsed) {
      versions.push(parsed);
    }
  }

  versions.sort(compareSemverDesc);
  return versions[0]?.raw ?? 'unknown';
}

function generateMetadata(): PackageMetadata {
  const browserWebApisDir = 'libs/browser-web-apis/src';
  const a11yDir = 'libs/browser-web-apis/a11y/src';
  const experimentalDir = 'libs/browser-web-apis/experimental/src';

  // Count services (main + a11y + experimental)
  const mainServices = countServicesInDirectory(`${browserWebApisDir}/services`);
  const a11yServices = countServicesInDirectory(a11yDir);
  const primaryServices = [...new Set([...mainServices.services, ...a11yServices.services])].sort();
  const experimentalServices = getExperimentalServices();
  const allServices = [...new Set([...primaryServices, ...experimentalServices])];

  // Count inject functions (main + experimental)
  const mainInjectFns = countInjectFunctionsInDirectory(`${browserWebApisDir}/fns`);
  const experimentalInjectFns = countInjectFunctionsInDirectory(experimentalDir);
  const allInjectFns = [
    ...new Set([...mainInjectFns.functions, ...experimentalInjectFns.functions]),
  ];

  // Derive current workspace release version across all libs/*/package.json
  const version = getWorkspaceReleaseVersion();

  return {
    serviceCount: allServices.length,
    injectFnCount: allInjectFns.length,
    experimentalServiceCount: experimentalServices.length,
    services: primaryServices,
    injectFunctions: allInjectFns,
    experimentalServices,
    version,
  };
}

function generateTypeScriptFile(metadata: PackageMetadata): string {
  return `// Auto-generated by scripts/generate-package-metadata.ts
// Do not edit manually - run: npx tsx scripts/generate-package-metadata.ts

export const GENERATED_METADATA = {
  version: '${metadata.version}',
  browserWebApis: {
    serviceCount: ${metadata.serviceCount},
    injectFnCount: ${metadata.injectFnCount},
    experimentalServiceCount: ${metadata.experimentalServiceCount},
    services: ${JSON.stringify(metadata.services, null, 2)},
    injectFunctions: ${JSON.stringify(metadata.injectFunctions, null, 2)},
    experimentalServices: ${JSON.stringify(metadata.experimentalServices, null, 2)},
  },
} as const;

// Convenience exports
export const SERVICE_COUNT = GENERATED_METADATA.browserWebApis.serviceCount;
export const INJECT_FN_COUNT = GENERATED_METADATA.browserWebApis.injectFnCount;
`;
}

function main(): void {
  console.log('🔍 Generating package metadata from source code...\n');

  const metadata = generateMetadata();

  const mainInjectCount = metadata.injectFunctions.filter((f) => !f.includes('idle')).length;
  const experimentalInjectCount = metadata.injectFunctions.filter((f) => f.includes('idle')).length;

  console.log(`📦 browser-web-apis v${metadata.version}`);
  console.log(`   Services: ${metadata.serviceCount}`);
  console.log(`   - Main: ${metadata.services.length}`);
  console.log(`   - Experimental: ${metadata.experimentalServiceCount}`);
  console.log(`   Inject Functions: ${metadata.injectFnCount}`);
  console.log(`   - Main: ${mainInjectCount}`);
  console.log(`   - Experimental: ${experimentalInjectCount}\n`);

  const outputPath = 'apps/web/src/app/core/config/packages.generated.ts';
  const content = generateTypeScriptFile(metadata);

  fs.writeFileSync(outputPath, content, 'utf-8');

  console.log(`✅ Generated: ${outputPath}`);
  console.log('\nNext steps:');
  console.log('  1. Import from packages.generated.ts in packages.data.ts');
  console.log('  2. Update HOME_STATS to use INJECT_FN_COUNT');
  console.log('  3. Run: npm run test:docs-consistency');
}

main();
