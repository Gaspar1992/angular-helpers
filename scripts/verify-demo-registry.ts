#!/usr/bin/env node
/**
 * Demo Registry Validation Script
 *
 * Run with: pnpm exec tsx scripts/verify-demo-registry.ts
 *
 * Validates all registered interactive demos in DEMO_REGISTRY against five invariants:
 * 1. sourcePath resolves to an existing repository file
 * 2. Every @angular-helpers/* import exists in the target entry point under libs/
 * 3. tsCode exports a @Component class and declares template pipes (e.g. JsonPipe)
 * 4. Non-root DI services, peer dependencies, and local worker files are configured
 * 5. BASE_ANGULAR_DEPENDENCIES matches pnpm-workspace.yaml @angular/core major.minor
 */

/* oxlint-disable no-console */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO_REGISTRY } from '../apps/web/src/app/demo/shared/demo-registry';
import {
  BASE_ANGULAR_DEPENDENCIES,
  buildStackBlitzPayload,
} from '../apps/web/src/app/demo/shared/stackblitz-payload';
import { validateDemoRegistry } from './demo-validator';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

console.log(`🔍 Validating ${DEMO_REGISTRY.length} registered showcase demos...\n`);

const issues = validateDemoRegistry(DEMO_REGISTRY, {
  repoRoot,
  baseAngularDependencies: BASE_ANGULAR_DEPENDENCIES,
  buildPayload: buildStackBlitzPayload,
});

if (issues.length === 0) {
  console.log(`✅ All ${DEMO_REGISTRY.length} demos passed every validation invariant!`);
  process.exit(0);
}

console.error(`❌ Found ${issues.length} demo validation issue(s):\n`);
for (const issue of issues) {
  console.error(`  [${issue.demoId}] (${issue.rule}) ${issue.message}`);
}
process.exit(1);
