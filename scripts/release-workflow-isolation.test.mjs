import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'release.yml');
const EXHAUSTIVE_CHECKS_WORKFLOW_PATH = path.join(
  REPO_ROOT,
  '.github',
  'workflows',
  'exhaustive-checks.yml',
);
const CI_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml');

const SETUP_NODE_SHA_PATTERN = /^actions\/setup-node@[0-9a-f]{40}$/;

function stripInlineComment(value) {
  let quote = null;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(value[i - 1]))) {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

function unquoteYamlScalar(value) {
  const cleaned = stripInlineComment(value);
  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith("'") && cleaned.endsWith("'")) ||
      (cleaned.startsWith('"') && cleaned.endsWith('"')))
  ) {
    return cleaned.slice(1, -1);
  }
  return cleaned;
}

function getIndent(line) {
  let indent = 0;
  while (indent < line.length && line[indent] === ' ') {
    indent += 1;
  }
  return indent;
}

function extractJobSection(workflowYaml, jobName) {
  const lines = workflowYaml.replaceAll('\r\n', '\n').split('\n');
  const jobsHeaderIndex = lines.findIndex((line) => /^jobs:\s*(?:#.*)?$/.test(line));
  assert.notEqual(jobsHeaderIndex, -1, 'Expected workflow to define a top-level "jobs:" section.');

  let jobStartIndex = -1;
  let jobIndent = -1;
  for (let i = jobsHeaderIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (indent === 0) {
      break;
    }
    const keyMatch = /^([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(trimmed);
    if (keyMatch && keyMatch[1] === jobName) {
      jobStartIndex = i;
      jobIndent = indent;
      break;
    }
  }

  assert.notEqual(
    jobStartIndex,
    -1,
    `Expected workflow to define a "${jobName}" job under "jobs:".`,
  );

  const sectionLines = [lines[jobStartIndex]];
  for (let i = jobStartIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed !== '' && !trimmed.startsWith('#') && getIndent(line) <= jobIndent) {
      break;
    }
    sectionLines.push(line);
  }

  return sectionLines.join('\n');
}

function extractJobSteps(jobYaml, jobName) {
  const lines = jobYaml.split('\n');
  const stepsHeaderIndex = lines.findIndex((line) => /^\s+steps:\s*(?:#.*)?$/.test(line));
  assert.notEqual(stepsHeaderIndex, -1, `Expected "${jobName}" job to define a "steps:" section.`);

  const stepsIndent = getIndent(lines[stepsHeaderIndex]);
  const stepBlocks = [];
  let currentStep = null;
  let itemIndent = -1;

  for (let i = stepsHeaderIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      if (currentStep) {
        currentStep.push(line);
      }
      continue;
    }
    const indent = getIndent(line);
    if (indent <= stepsIndent) {
      break;
    }
    if (trimmed.startsWith('- ') && (itemIndent === -1 || indent === itemIndent)) {
      itemIndent = indent;
      currentStep = [line];
      stepBlocks.push(currentStep);
    } else if (currentStep) {
      currentStep.push(line);
    }
  }

  return stepBlocks.map((stepLines) => parseStep(stepLines));
}

function extractPublishSteps(publishJobYaml) {
  return extractJobSteps(publishJobYaml, 'publish');
}

function parseStep(stepLines) {
  const normalizedLines = stepLines.map((line, index) => {
    if (index === 0) {
      return line.replace(/^(\s*)-\s+/, '$1  ');
    }
    return line;
  });

  const nonCommentLines = normalizedLines.filter((line) => !line.trim().startsWith('#'));
  let uses = null;
  let ifCondition = null;
  const withInputs = {};
  const runLines = [];

  for (let i = 0; i < nonCommentLines.length; i += 1) {
    const line = nonCommentLines[i];
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }

    const usesMatch = /^uses:\s*(.+)$/.exec(trimmed);
    if (usesMatch) {
      uses = unquoteYamlScalar(usesMatch[1]);
      continue;
    }

    const ifMatch = /^if:\s*(.+)$/.exec(trimmed);
    if (ifMatch) {
      ifCondition = unquoteYamlScalar(ifMatch[1]);
      continue;
    }

    if (/^with:\s*(?:#.*)?$/.test(trimmed)) {
      const withIndent = getIndent(line);
      for (let j = i + 1; j < nonCommentLines.length; j += 1) {
        const subLine = nonCommentLines[j];
        const subTrimmed = subLine.trim();
        if (subTrimmed === '') {
          continue;
        }
        if (getIndent(subLine) <= withIndent) {
          break;
        }
        const kvMatch = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(subTrimmed);
        if (kvMatch) {
          withInputs[kvMatch[1]] = unquoteYamlScalar(kvMatch[2]);
        }
        i = j;
      }
      continue;
    }

    const runMatch = /^run:\s*(.*)$/.exec(trimmed);
    if (runMatch) {
      const runIndent = getIndent(line);
      const inlineValue = stripInlineComment(runMatch[1]);
      if (/^[|>][-+]?$/.test(inlineValue)) {
        for (let j = i + 1; j < nonCommentLines.length; j += 1) {
          const subLine = nonCommentLines[j];
          const subTrimmed = subLine.trim();
          if (subTrimmed === '') {
            continue;
          }
          if (getIndent(subLine) <= runIndent) {
            break;
          }
          runLines.push(subTrimmed);
          i = j;
        }
      } else if (inlineValue !== '') {
        runLines.push(inlineValue);
      }
    }
  }

  return {
    uses,
    if: ifCondition,
    withInputs,
    run: runLines.join('\n'),
  };
}

function extractYamlChildBlock(yamlText, key) {
  const lines = yamlText.replaceAll('\r\n', '\n').split('\n');
  let parentIndent = -1;
  let startIndex = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (parentIndent === -1) {
      parentIndent = indent;
    }
    if (indent !== parentIndent) {
      continue;
    }
    const keyMatch = /^([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(trimmed);
    if (keyMatch && keyMatch[1] === key) {
      startIndex = i;
      break;
    }
  }

  if (startIndex === -1) {
    return null;
  }

  const blockLines = [];
  for (let i = startIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed !== '' && !trimmed.startsWith('#') && getIndent(line) <= parentIndent) {
      break;
    }
    blockLines.push(line);
  }

  return blockLines.join('\n');
}

function extractDirectScalarProperty(blockYaml, propertyName) {
  const lines = blockYaml.replaceAll('\r\n', '\n').split('\n');
  let propertyIndent = -1;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (propertyIndent === -1) {
      propertyIndent = indent;
    }
    if (indent !== propertyIndent) {
      continue;
    }
    const match = /^([A-Za-z0-9_-]+):\s*(.+)$/.exec(trimmed);
    if (match && match[1] === propertyName) {
      return unquoteYamlScalar(match[2]);
    }
  }

  return null;
}

function extractJobProperty(jobYaml, propertyName) {
  const lines = jobYaml.replaceAll('\r\n', '\n').split('\n');
  return extractDirectScalarProperty(lines.slice(1).join('\n'), propertyName);
}

function extractJobEnvironmentName(jobYaml) {
  const jobBody = jobYaml.replaceAll('\r\n', '\n').split('\n').slice(1).join('\n');
  const environmentBlock = extractYamlChildBlock(jobBody, 'environment');
  if (environmentBlock !== null) {
    return extractDirectScalarProperty(environmentBlock, 'name');
  }
  return extractDirectScalarProperty(jobBody, 'environment');
}

function extractJobPermissions(jobYaml) {
  const jobBody = jobYaml.replaceAll('\r\n', '\n').split('\n').slice(1).join('\n');
  const permissionsBlock = extractYamlChildBlock(jobBody, 'permissions');
  if (permissionsBlock === null) {
    return null;
  }

  const permissions = {};
  for (const line of permissionsBlock.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const match = /^([A-Za-z0-9_-]+):\s*(.+)$/.exec(trimmed);
    if (match) {
      permissions[match[1]] = unquoteYamlScalar(match[2]);
    }
  }
  return permissions;
}

function extractJobNeedsList(jobYaml) {
  const rawNeeds = extractJobProperty(jobYaml, 'needs');
  if (!rawNeeds) {
    return [];
  }
  const arrayMatch = /^\[(.+)\]$/.exec(rawNeeds.trim());
  if (arrayMatch) {
    return arrayMatch[1]
      .split(',')
      .map((item) => unquoteYamlScalar(item))
      .filter(Boolean);
  }
  return [rawNeeds.trim()];
}

function extractWorkflowDispatchInputDefault(workflowYaml, inputName) {
  const onBlock = extractYamlChildBlock(workflowYaml, 'on');
  if (!onBlock) {
    return null;
  }
  const dispatchBlock = extractYamlChildBlock(onBlock, 'workflow_dispatch');
  if (!dispatchBlock) {
    return null;
  }
  const inputsBlock = extractYamlChildBlock(dispatchBlock, 'inputs');
  if (!inputsBlock) {
    return null;
  }
  const inputBlock = extractYamlChildBlock(inputsBlock, inputName);
  if (!inputBlock) {
    return null;
  }
  return extractDirectScalarProperty(inputBlock, 'default');
}

function normalizeGithubExpression(expr) {
  if (!expr) {
    return '';
  }
  const trimmed = expr.trim();
  const wrapped = /^\$\{\{\s*(.+?)\s*\}\}$/.exec(trimmed);
  return (wrapped ? wrapped[1] : trimmed).trim();
}

function extractAllJobNames(workflowYaml) {
  const lines = workflowYaml.replaceAll('\r\n', '\n').split('\n');
  const jobsHeaderIndex = lines.findIndex((line) => /^jobs:\s*(?:#.*)?$/.test(line));
  assert.notEqual(jobsHeaderIndex, -1, 'Expected workflow to define a top-level "jobs:" section.');

  const jobNames = [];
  let jobIndent = -1;
  for (let i = jobsHeaderIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const indent = getIndent(line);
    if (indent === 0) {
      break;
    }
    if (jobIndent === -1) {
      jobIndent = indent;
    }
    if (indent !== jobIndent) {
      continue;
    }
    const keyMatch = /^([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(trimmed);
    if (keyMatch) {
      jobNames.push(keyMatch[1]);
    }
  }

  return jobNames;
}

function assertReleaseWorkflowHardening(workflowYaml) {
  const dryRunDefault = extractWorkflowDispatchInputDefault(workflowYaml, 'dry_run');
  assert.equal(
    dryRunDefault,
    'true',
    `Release workflow hardening violation: on.workflow_dispatch.inputs.dry_run.default must be "true" (found "${dryRunDefault ?? 'missing'}").`,
  );

  const publishJobYaml = extractJobSection(workflowYaml, 'publish');
  const publishIf = normalizeGithubExpression(extractJobProperty(publishJobYaml, 'if'));
  assert.ok(
    publishIf === "github.ref == 'refs/heads/main'" ||
      publishIf === 'github.ref == "refs/heads/main"',
    `Release workflow hardening violation: jobs.publish must define job-level "if: github.ref == 'refs/heads/main'" (found "${publishIf || 'missing'}").`,
  );

  const allJobs = new Set([...extractAllJobNames(workflowYaml), 'build', 'publish']);
  for (const jobName of allJobs) {
    const jobYaml = extractJobSection(workflowYaml, jobName);
    const steps = extractJobSteps(jobYaml, jobName);
    const checkoutSteps = steps.filter((step) => step.uses?.startsWith('actions/checkout'));
    if (jobName === 'build' || jobName === 'publish') {
      assert.ok(
        checkoutSteps.length > 0,
        `Release workflow hardening violation: jobs.${jobName} must include an actions/checkout step.`,
      );
    }
    for (const checkoutStep of checkoutSteps) {
      assert.equal(
        checkoutStep.withInputs['persist-credentials'],
        'false',
        `Release workflow hardening violation: actions/checkout in jobs.${jobName} must set "persist-credentials: false" (found "${checkoutStep.withInputs['persist-credentials'] ?? 'missing'}").`,
      );
    }
  }

  const publishEnvironmentName = extractJobEnvironmentName(publishJobYaml);
  assert.equal(
    publishEnvironmentName,
    'npm-release',
    `Release workflow hardening violation: jobs.publish must declare "environment.name: npm-release" (found "${publishEnvironmentName ?? 'missing'}").`,
  );
}

function assertPublishJobIsolation(workflowYaml) {
  const publishJobYaml = extractJobSection(workflowYaml, 'publish');
  const steps = extractPublishSteps(publishJobYaml);

  for (const step of steps) {
    if (step.uses) {
      assert.notEqual(
        step.uses,
        './.github/actions/setup',
        'Publish job isolation violation: .github/workflows/release.yml "publish" job must not call ./.github/actions/setup.',
      );
      assert.equal(
        step.uses.startsWith('pnpm/action-setup'),
        false,
        `Publish job isolation violation: .github/workflows/release.yml "publish" job must not invoke pnpm/action-setup (found "${step.uses}").`,
      );
    }

    if (step.withInputs.cache) {
      assert.notEqual(
        step.withInputs.cache,
        'pnpm',
        'Publish job isolation violation: .github/workflows/release.yml "publish" job must not enable "cache: pnpm".',
      );
    }

    if (step.run) {
      assert.doesNotMatch(
        step.run,
        /\bpnpm\s+(?:install|i)\b/,
        `Publish job isolation violation: .github/workflows/release.yml "publish" job must not run "pnpm install" (found "${step.run}").`,
      );
    }
  }

  const setupNodeSteps = steps.filter((step) => step.uses?.startsWith('actions/setup-node'));
  assert.ok(
    setupNodeSteps.length > 0,
    'Publish job isolation violation: .github/workflows/release.yml "publish" job must configure actions/setup-node directly.',
  );

  for (const setupNodeStep of setupNodeSteps) {
    assert.match(
      setupNodeStep.uses,
      SETUP_NODE_SHA_PATTERN,
      `Publish job isolation violation: actions/setup-node in "publish" must be pinned to a full 40-character commit SHA (found "${setupNodeStep.uses}").`,
    );
    assert.equal(
      setupNodeStep.withInputs['node-version-file'],
      '.nvmrc',
      'Publish job isolation violation: actions/setup-node in "publish" must set "node-version-file: .nvmrc".',
    );
    assert.equal(
      setupNodeStep.withInputs['registry-url'],
      'https://registry.npmjs.org',
      'Publish job isolation violation: actions/setup-node in "publish" must set "registry-url: https://registry.npmjs.org".',
    );
  }
}

function assertVerifyReleaseEnvJob(
  workflowYaml,
  { workflowLabel, requirePublishGate = false, requireDetectGate = false } = {},
) {
  const label = workflowLabel ?? 'workflow';
  const verifyJobYaml = extractJobSection(workflowYaml, 'verify-release-env');
  const permissions = extractJobPermissions(verifyJobYaml);

  assert.deepEqual(
    permissions,
    { contents: 'read' },
    `Release environment verification violation: ${label} jobs.verify-release-env must declare read-only permissions { contents: read } (found ${JSON.stringify(permissions)}).`,
  );

  const steps = extractJobSteps(verifyJobYaml, 'verify-release-env');
  const checkoutSteps = steps.filter((step) => step.uses?.startsWith('actions/checkout'));
  assert.ok(
    checkoutSteps.length > 0,
    `Release environment verification violation: ${label} jobs.verify-release-env must include an actions/checkout step.`,
  );
  for (const checkoutStep of checkoutSteps) {
    assert.equal(
      checkoutStep.withInputs['persist-credentials'],
      'false',
      `Release environment verification violation: actions/checkout in ${label} jobs.verify-release-env must set "persist-credentials: false" (found "${checkoutStep.withInputs['persist-credentials'] ?? 'missing'}").`,
    );
  }

  for (const step of steps) {
    if (step.uses) {
      assert.notEqual(
        step.uses,
        './.github/actions/setup',
        `Release environment verification violation: ${label} jobs.verify-release-env must not call ./.github/actions/setup.`,
      );
      assert.equal(
        step.uses.startsWith('pnpm/action-setup'),
        false,
        `Release environment verification violation: ${label} jobs.verify-release-env must not invoke pnpm/action-setup.`,
      );
    }
    if (step.run) {
      assert.doesNotMatch(
        step.run,
        /\bpnpm\s+(?:install|i)\b/,
        `Release environment verification violation: ${label} jobs.verify-release-env must not run "pnpm install".`,
      );
    }
  }

  const setupNodeStep = steps.find((step) => step.uses?.startsWith('actions/setup-node'));
  assert.ok(
    setupNodeStep,
    `Release environment verification violation: ${label} jobs.verify-release-env must configure actions/setup-node directly.`,
  );
  assert.match(
    setupNodeStep.uses,
    SETUP_NODE_SHA_PATTERN,
    `Release environment verification violation: actions/setup-node in ${label} jobs.verify-release-env must be pinned to a full 40-character commit SHA.`,
  );
  assert.equal(
    setupNodeStep.withInputs['node-version-file'],
    '.nvmrc',
    `Release environment verification violation: actions/setup-node in ${label} jobs.verify-release-env must set "node-version-file: .nvmrc".`,
  );

  const verifyStep = steps.find((step) =>
    step.run.includes('node scripts/verify-npm-release-env.mjs'),
  );
  assert.ok(
    verifyStep,
    `Release environment verification violation: ${label} jobs.verify-release-env must execute "node scripts/verify-npm-release-env.mjs".`,
  );
  assert.match(
    verifyJobYaml,
    /GITHUB_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/,
    `Release environment verification violation: ${label} jobs.verify-release-env must pass GITHUB_TOKEN: \${{ github.token }}.`,
  );

  if (requireDetectGate) {
    assert.deepEqual(
      extractJobNeedsList(verifyJobYaml),
      ['detect-version-changes'],
      `Release environment verification violation: ${label} jobs.verify-release-env must depend on detect-version-changes.`,
    );
    assert.equal(
      normalizeGithubExpression(extractJobProperty(verifyJobYaml, 'if')),
      "needs.detect-version-changes.outputs.should_release == 'true'",
      `Release environment verification violation: ${label} jobs.verify-release-env must run when needs.detect-version-changes.outputs.should_release == 'true'.`,
    );
  }

  if (requirePublishGate) {
    const publishJobYaml = extractJobSection(workflowYaml, 'publish');
    const publishNeeds = extractJobNeedsList(publishJobYaml);
    assert.ok(
      publishNeeds.includes('verify-release-env'),
      `Release environment verification violation: ${label} jobs.publish.needs must include "verify-release-env" (found ${JSON.stringify(publishNeeds)}).`,
    );
  }
}

function assertDistPackagesUploadIncludesHiddenFiles(workflowYaml) {
  const buildJobYaml = extractJobSection(workflowYaml, 'build');
  const buildSteps = extractJobSteps(buildJobYaml, 'build');

  const uploadStep = buildSteps.find(
    (step) =>
      step.uses?.startsWith('actions/upload-artifact@') && step.withInputs.name === 'dist-packages',
  );

  assert.ok(
    uploadStep,
    'Expected "build" job in .github/workflows/release.yml to upload the "dist-packages" artifact.',
  );
  assert.equal(
    uploadStep.withInputs['include-hidden-files'],
    'true',
    'Expected "Upload built packages" step in .github/workflows/release.yml to set "include-hidden-files: true" so hidden files (e.g. .npmignore) are preserved for dist-packages.sha256 verification.',
  );
}

describe('release workflow publish job isolation', () => {
  it('isolates the real .github/workflows/release.yml publish job with direct SHA-pinned setup-node', () => {
    const workflowYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    assert.doesNotThrow(() => assertPublishJobIsolation(workflowYaml));
  });

  it('allows ./.github/actions/setup and pnpm in build while enforcing isolation in publish', () => {
    const syntheticWorkflow = `
name: Release
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: ./.github/actions/setup
      - run: pnpm install --frozen-lockfile
  publish:
    needs: build
    runs-on: ubuntu-latest
    steps:
      - name: Set up Node.js
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
          registry-url: 'https://registry.npmjs.org'
      - name: Publish
        run: node scripts/publish-packages.mjs
`;
    assert.doesNotThrow(() => assertPublishJobIsolation(syntheticWorkflow));
  });

  it('fails when publish calls ./.github/actions/setup', () => {
    const syntheticWorkflow = `
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - name: Setup workspace
        uses: ./.github/actions/setup
        with:
          registry-url: 'https://registry.npmjs.org'
      - name: Publish
        run: node scripts/publish-packages.mjs
`;
    assert.throws(
      () => assertPublishJobIsolation(syntheticWorkflow),
      /Publish job isolation violation.*must not call \.\/\.github\/actions\/setup/,
    );
  });

  it('fails when publish invokes pnpm/action-setup', () => {
    const syntheticWorkflow = `
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - name: Setup pnpm
        uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
      - name: Set up Node.js
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
          registry-url: 'https://registry.npmjs.org'
`;
    assert.throws(
      () => assertPublishJobIsolation(syntheticWorkflow),
      /Publish job isolation violation.*must not invoke pnpm\/action-setup/,
    );
  });

  it('fails when publish runs pnpm install in single-line or multiline run steps', () => {
    const singleLineWorkflow = `
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
          registry-url: 'https://registry.npmjs.org'
      - run: pnpm install --frozen-lockfile
`;
    assert.throws(
      () => assertPublishJobIsolation(singleLineWorkflow),
      /Publish job isolation violation.*must not run "pnpm install"/,
    );

    const multiLineWorkflow = `
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
          registry-url: 'https://registry.npmjs.org'
      - name: Install and publish
        run: |
          pnpm install --frozen-lockfile
          node scripts/publish-packages.mjs
`;
    assert.throws(
      () => assertPublishJobIsolation(multiLineWorkflow),
      /Publish job isolation violation.*must not run "pnpm install"/,
    );
  });

  it('fails when publish enables cache: pnpm on actions/setup-node', () => {
    const syntheticWorkflow = `
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - name: Set up Node.js
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
          cache: pnpm
          registry-url: 'https://registry.npmjs.org'
`;
    assert.throws(
      () => assertPublishJobIsolation(syntheticWorkflow),
      /Publish job isolation violation.*must not enable "cache: pnpm"/,
    );
  });

  it('fails when publish uses a non-SHA-pinned actions/setup-node or omits .nvmrc', () => {
    const tagPinnedWorkflow = `
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - name: Set up Node.js
        uses: actions/setup-node@v7.2.0
        with:
          node-version-file: .nvmrc
          registry-url: 'https://registry.npmjs.org'
`;
    assert.throws(
      () => assertPublishJobIsolation(tagPinnedWorkflow),
      /Publish job isolation violation.*40-character commit SHA/,
    );

    const missingNvmrcWorkflow = `
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - name: Set up Node.js
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          registry-url: 'https://registry.npmjs.org'
`;
    assert.throws(
      () => assertPublishJobIsolation(missingNvmrcWorkflow),
      /Publish job isolation violation.*node-version-file: \.nvmrc/,
    );
  });

  it('enforces artifact digest verification and SHA-pinned SLSA attestations in .github/workflows/release.yml', () => {
    const workflowYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    const buildJobYaml = extractJobSection(workflowYaml, 'build');
    const publishJobYaml = extractJobSection(workflowYaml, 'publish');
    const publishSteps = extractPublishSteps(publishJobYaml);

    assert.match(workflowYaml, /^permissions:\s*\{\}\s*$/m);
    assert.match(buildJobYaml, /dist_manifest_sha256:/);
    assert.match(buildJobYaml, /dist-packages\.sha256/);
    assert.match(buildJobYaml, /SHA256SUMS/);

    assert.match(publishJobYaml, /contents:\s*write/);
    assert.match(publishJobYaml, /id-token:\s*write/);
    assert.match(publishJobYaml, /attestations:\s*write/);

    const downloadIdx = publishSteps.findIndex((s) =>
      s.uses?.startsWith('actions/download-artifact@'),
    );
    const verifyIdx = publishSteps.findIndex((s) =>
      s.run.includes('sha256sum -c dist-packages.sha256'),
    );
    const publishIdx = publishSteps.findIndex((s) =>
      s.run.includes('node scripts/publish-packages.mjs'),
    );
    const attestIdx = publishSteps.findIndex((s) =>
      s.uses?.startsWith('actions/attest-build-provenance@'),
    );

    assert.ok(downloadIdx !== -1, 'Expected publish job to download dist-packages artifact.');
    assert.ok(
      verifyIdx > downloadIdx,
      'Expected digest verification step after download-artifact.',
    );
    assert.ok(publishIdx > verifyIdx, 'Expected publish script step after digest verification.');
    assert.ok(attestIdx > publishIdx, 'Expected SLSA attestation step after publish script.');
    assert.match(
      publishSteps[attestIdx].uses,
      /^actions\/attest-build-provenance@[0-9a-f]{40}$/,
      'Expected actions/attest-build-provenance to be pinned to a 40-character commit SHA.',
    );
  });

  it('includes hidden files when uploading dist-packages artifact so dotfiles (.npmignore) pass SHA-256 verification', () => {
    const workflowYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    assert.doesNotThrow(() => assertDistPackagesUploadIncludesHiddenFiles(workflowYaml));
  });

  it('fails when dist-packages upload omits include-hidden-files or sets it to false', () => {
    const omittedHiddenFilesWorkflow = `
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Upload built packages
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: dist-packages
          path: dist/
          retention-days: 1
          if-no-files-found: error
`;
    assert.throws(
      () => assertDistPackagesUploadIncludesHiddenFiles(omittedHiddenFilesWorkflow),
      /include-hidden-files: true/,
    );

    const falseHiddenFilesWorkflow = `
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Upload built packages
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: dist-packages
          path: dist/
          include-hidden-files: false
          retention-days: 1
          if-no-files-found: error
`;
    assert.throws(
      () => assertDistPackagesUploadIncludesHiddenFiles(falseHiddenFilesWorkflow),
      /include-hidden-files: true/,
    );

    const quotedFalseHiddenFilesWorkflow = `
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Upload built packages
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: dist-packages
          path: dist/
          include-hidden-files: 'false'
          retention-days: 1
          if-no-files-found: error
`;
    assert.throws(
      () => assertDistPackagesUploadIncludesHiddenFiles(quotedFalseHiddenFilesWorkflow),
      /include-hidden-files: true/,
    );
  });

  it('runs SLSA attestation when steps.publish fails with published tarballs and skips when cancelled or dry-run', () => {
    const workflowYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    const publishJobYaml = extractJobSection(workflowYaml, 'publish');
    const publishSteps = extractPublishSteps(publishJobYaml);

    const attestStep = publishSteps.find((step) =>
      step.uses?.startsWith('actions/attest-build-provenance@'),
    );

    assert.ok(
      attestStep,
      'Expected "publish" job in .github/workflows/release.yml to invoke actions/attest-build-provenance.',
    );
    assert.ok(
      typeof attestStep.if === 'string' && attestStep.if.length > 0,
      'Expected SLSA attestation step to define an explicit "if" condition.',
    );
    assert.match(
      attestStep.if,
      /!cancelled\(\)/,
      'Expected SLSA attestation step to require !cancelled() so cancelled runs skip attestation while failed publish runs can still attest.',
    );
    assert.doesNotMatch(
      attestStep.if,
      /\balways\(\)/,
      'Expected SLSA attestation step not to use always(), which would run even on cancelled workflows.',
    );
    assert.match(
      attestStep.if,
      /steps\.publish\.outcome\s*==\s*'success'/,
      'Expected SLSA attestation step to run when steps.publish.outcome is success.',
    );
    assert.match(
      attestStep.if,
      /steps\.publish\.outcome\s*==\s*'failure'/,
      'Expected SLSA attestation step to run when steps.publish.outcome is failure so partial batches are attested.',
    );
    assert.match(
      attestStep.if,
      /inputs\.dry_run\s*!=\s*true/,
      'Expected SLSA attestation step to skip when inputs.dry_run is true.',
    );
    assert.match(
      attestStep.if,
      /github\.event\.inputs\.dry_run\s*!=\s*'true'/,
      'Expected SLSA attestation step to skip when github.event.inputs.dry_run is "true".',
    );
    assert.match(
      attestStep.if,
      /steps\.publish\.outputs\.published_tarballs\s*!=\s*''/,
      'Expected SLSA attestation step to skip when published_tarballs output is empty.',
    );
  });

  it('enforces main branch guard on publish, dry_run default true, and persist-credentials: false in .github/workflows/release.yml', () => {
    const workflowYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    assert.doesNotThrow(() => assertReleaseWorkflowHardening(workflowYaml));
  });

  it('fails when jobs.publish removes or weakens the github.ref == main branch guard', () => {
    const missingGuardWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(missingGuardWorkflow),
      /Release workflow hardening violation.*jobs\.publish must define job-level "if: github\.ref == 'refs\/heads\/main'"/,
    );

    const stepOnlyGuardWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    runs-on: ubuntu-latest
    steps:
      - if: github.ref == 'refs/heads/main'
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(stepOnlyGuardWorkflow),
      /Release workflow hardening violation.*jobs\.publish must define job-level "if: github\.ref == 'refs\/heads\/main'"/,
    );
  });

  it('fails when workflow_dispatch dry_run default is reverted to false or omitted', () => {
    const falseDefaultWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: false
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(falseDefaultWorkflow),
      /Release workflow hardening violation.*dry_run\.default must be "true"/,
    );

    const omittedDefaultWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(omittedDefaultWorkflow),
      /Release workflow hardening violation.*dry_run\.default must be "true"/,
    );
  });

  it('fails when actions/checkout in build or publish omits persist-credentials: false', () => {
    const publishMissingPersistCredentials = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(publishMissingPersistCredentials),
      /Release workflow hardening violation.*actions\/checkout in jobs\.publish must set "persist-credentials: false"/,
    );

    const buildMissingPersistCredentials = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(buildMissingPersistCredentials),
      /Release workflow hardening violation.*actions\/checkout in jobs\.build must set "persist-credentials: false"/,
    );
  });

  it('fails when jobs.publish omits environment or targets a different environment name', () => {
    const missingEnvironmentWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(missingEnvironmentWorkflow),
      /Release workflow hardening violation.*jobs\.publish must declare "environment\.name: npm-release" \(found "missing"\)/,
    );

    const missingEnvironmentNameWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment:
      url: https://www.npmjs.com
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(missingEnvironmentNameWorkflow),
      /Release workflow hardening violation.*jobs\.publish must declare "environment\.name: npm-release" \(found "missing"\)/,
    );

    const wrongMappingEnvironmentWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment:
      name: npm-staging
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(wrongMappingEnvironmentWorkflow),
      /Release workflow hardening violation.*jobs\.publish must declare "environment\.name: npm-release" \(found "npm-staging"\)/,
    );

    const wrongScalarEnvironmentWorkflow = `
name: Release
on:
  workflow_dispatch:
    inputs:
      dry_run:
        default: true
        type: boolean
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
  publish:
    needs: build
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    environment: npm-staging
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
`;
    assert.throws(
      () => assertReleaseWorkflowHardening(wrongScalarEnvironmentWorkflow),
      /Release workflow hardening violation.*jobs\.publish must declare "environment\.name: npm-release" \(found "npm-staging"\)/,
    );
  });

  it('shards Vitest unit tests with merge-reports coverage enforcement and gates publish on all validation jobs', () => {
    const workflowYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    const buildJobYaml = extractJobSection(workflowYaml, 'build');
    const unitTestsJobYaml = extractJobSection(workflowYaml, 'unit-tests');
    const unitTestsMergeJobYaml = extractJobSection(workflowYaml, 'unit-tests-merge');
    const publishJobYaml = extractJobSection(workflowYaml, 'publish');

    const buildSteps = extractJobSteps(buildJobYaml, 'build');
    const unitTestsSteps = extractJobSteps(unitTestsJobYaml, 'unit-tests');
    const unitTestsMergeSteps = extractJobSteps(unitTestsMergeJobYaml, 'unit-tests-merge');

    assert.ok(
      !buildSteps.some((step) => step.run.includes('test:ci')),
      'Expected build job not to run unsharded pnpm run test:ci.',
    );
    assert.ok(
      buildSteps.some((step) => step.run.includes('nx test @angular-helpers/schematics')),
      'Expected build job to run @angular-helpers/schematics unit tests.',
    );

    assert.match(
      unitTestsJobYaml,
      /shard:\s*\[1,\s*2,\s*3,\s*4\]/,
      'Expected unit-tests job to shard Vitest across 4 matrix shards.',
    );
    assert.ok(
      unitTestsSteps.some(
        (step) =>
          step.run.includes('vitest run') &&
          step.run.includes('--shard=') &&
          step.run.includes('--reporter=dot') &&
          step.run.includes('--reporter=github-actions') &&
          step.run.includes('--reporter=blob') &&
          step.run.includes('--coverage'),
      ),
      'Expected unit-tests job to run sharded Vitest with dot, github-actions, and blob reporters and V8 coverage.',
    );
    const shardUploadStep = unitTestsSteps.find((step) =>
      step.uses?.startsWith('actions/upload-artifact@'),
    );
    assert.ok(shardUploadStep, 'Expected unit-tests job to upload Vitest shard blob reports.');
    assert.equal(
      shardUploadStep.if,
      'always()',
      'Expected unit-tests artifact upload to run with if: always() so failed shards still upload reports.',
    );
    assert.equal(
      shardUploadStep.withInputs['include-hidden-files'],
      'true',
      'Expected unit-tests artifact upload to set include-hidden-files: true for .vitest-reports/.',
    );

    assert.equal(
      extractJobProperty(unitTestsMergeJobYaml, 'needs'),
      'unit-tests',
      'Expected unit-tests-merge job to depend on unit-tests.',
    );
    assert.equal(
      extractJobProperty(unitTestsMergeJobYaml, 'if'),
      "${{ !cancelled() && (needs.unit-tests.result == 'success' || needs.unit-tests.result == 'failure') }}",
      'Expected unit-tests-merge job to run on unit-tests success or failure (and skip when unit-tests is skipped) so shard failure reports are still merged without failing skipped releases.',
    );
    assert.ok(
      unitTestsMergeSteps.some(
        (step) =>
          step.run.includes('vitest run') &&
          step.run.includes('--merge-reports=.vitest-reports') &&
          step.run.includes('--reporter=dot') &&
          step.run.includes('--reporter=github-actions') &&
          step.run.includes('--reporter=junit') &&
          step.run.includes('--coverage'),
      ),
      'Expected unit-tests-merge job to merge shard reports with dot, github-actions, and junit reporters and enforce coverage thresholds.',
    );
    const coverageSummaryStep = unitTestsMergeSteps.find((step) =>
      step.run.includes('scripts/generate-coverage-summary.js'),
    );
    assert.ok(
      coverageSummaryStep,
      'Expected unit-tests-merge job to run scripts/generate-coverage-summary.js.',
    );
    assert.equal(
      coverageSummaryStep.if,
      'always()',
      'Expected coverage summary step in unit-tests-merge to run with if: always().',
    );
    const verifyUpstreamStep = unitTestsMergeSteps.find((step) => step.run.includes('UNIT_RESULT'));
    assert.ok(
      verifyUpstreamStep,
      'Expected unit-tests-merge job to verify upstream unit-tests shard result.',
    );
    assert.equal(
      verifyUpstreamStep.if,
      'always()',
      'Expected upstream shard verification step in unit-tests-merge to run with if: always().',
    );

    const publishNeeds = extractJobProperty(publishJobYaml, 'needs') ?? '';
    for (const requiredJob of [
      'detect-version-changes',
      'build',
      'unit-tests',
      'unit-tests-merge',
      'verify-release-env',
    ]) {
      assert.ok(
        publishNeeds.includes(requiredJob),
        `Expected jobs.publish needs to include "${requiredJob}" (found "${publishNeeds}").`,
      );
    }
  });

  it('gates push releases on detect-version-changes and preserves workflow_dispatch targeting in .github/workflows/release.yml', () => {
    const workflowYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    const detectJobYaml = extractJobSection(workflowYaml, 'detect-version-changes');
    const buildJobYaml = extractJobSection(workflowYaml, 'build');
    const unitTestsJobYaml = extractJobSection(workflowYaml, 'unit-tests');
    const publishJobYaml = extractJobSection(workflowYaml, 'publish');

    const detectSteps = extractJobSteps(detectJobYaml, 'detect-version-changes');
    const checkoutStep = detectSteps.find((step) => step.uses?.startsWith('actions/checkout@'));
    const setupNodeStep = detectSteps.find((step) => step.uses?.startsWith('actions/setup-node@'));
    const detectScriptStep = detectSteps.find((step) =>
      step.run.includes('node scripts/detect-version-changes.mjs'),
    );

    assert.ok(checkoutStep, 'Expected detect-version-changes job to include actions/checkout.');
    assert.equal(
      checkoutStep.withInputs['fetch-depth'],
      '0',
      'Expected detect-version-changes checkout to set fetch-depth: 0.',
    );
    assert.equal(
      checkoutStep.withInputs['persist-credentials'],
      'false',
      'Expected detect-version-changes checkout to set persist-credentials: false.',
    );
    assert.ok(setupNodeStep, 'Expected detect-version-changes job to include actions/setup-node.');
    assert.match(setupNodeStep.uses, SETUP_NODE_SHA_PATTERN);
    assert.equal(setupNodeStep.withInputs['node-version-file'], '.nvmrc');

    assert.ok(
      detectScriptStep,
      'Expected detect-version-changes job to run node scripts/detect-version-changes.mjs on push.',
    );
    assert.match(
      detectScriptStep.run,
      /workflow_dispatch/,
      'Expected detect-version-changes job to preserve manual workflow_dispatch execution.',
    );
    assert.match(
      detectJobYaml,
      /DISPATCH_PACKAGE:\s*\$\{\{\s*github\.event\.inputs\.package\s*\|\|\s*'all'\s*\}\}/,
      'Expected detect-version-changes job to pass workflow_dispatch package input through.',
    );
    assert.match(
      detectJobYaml,
      /BEFORE_SHA:\s*\$\{\{\s*github\.event\.before\s*\}\}/,
      'Expected detect-version-changes job to pass github.event.before.',
    );
    assert.match(
      detectJobYaml,
      /AFTER_SHA:\s*\$\{\{\s*github\.sha\s*\}\}/,
      'Expected detect-version-changes job to pass github.sha.',
    );

    assert.equal(
      extractJobProperty(buildJobYaml, 'needs'),
      'detect-version-changes',
      'Expected build job to depend on detect-version-changes.',
    );
    assert.equal(
      normalizeGithubExpression(extractJobProperty(buildJobYaml, 'if')),
      "needs.detect-version-changes.outputs.should_release == 'true'",
      'Expected build job to skip when detect-version-changes.outputs.should_release is not true.',
    );

    assert.equal(
      extractJobProperty(unitTestsJobYaml, 'needs'),
      'detect-version-changes',
      'Expected unit-tests job to depend on detect-version-changes.',
    );
    assert.equal(
      normalizeGithubExpression(extractJobProperty(unitTestsJobYaml, 'if')),
      "needs.detect-version-changes.outputs.should_release == 'true'",
      'Expected unit-tests job to skip when detect-version-changes.outputs.should_release is not true.',
    );

    assert.match(
      publishJobYaml,
      /TARGET_PACKAGE:\s*\$\{\{\s*needs\.detect-version-changes\.outputs\.target_packages\s*\}\}/,
      'Expected publish job to pass needs.detect-version-changes.outputs.target_packages as TARGET_PACKAGE.',
    );
  });

  it('wires read-only verify-release-env into jobs.publish.needs in release.yml and into exhaustive-checks.yml without touching PR CI', () => {
    const releaseYaml = fs.readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
    assert.doesNotThrow(() =>
      assertVerifyReleaseEnvJob(releaseYaml, {
        workflowLabel: '.github/workflows/release.yml',
        requirePublishGate: true,
        requireDetectGate: true,
      }),
    );

    const exhaustiveChecksYaml = fs.readFileSync(EXHAUSTIVE_CHECKS_WORKFLOW_PATH, 'utf8');
    assert.doesNotThrow(() =>
      assertVerifyReleaseEnvJob(exhaustiveChecksYaml, {
        workflowLabel: '.github/workflows/exhaustive-checks.yml',
        requirePublishGate: false,
        requireDetectGate: false,
      }),
    );

    const ciYaml = fs.readFileSync(CI_WORKFLOW_PATH, 'utf8');
    assert.equal(
      ciYaml.includes('verify-npm-release-env.mjs'),
      false,
      'Expected pull request CI (.github/workflows/ci.yml) not to call live GitHub API verification scripts.',
    );
  });

  it('fails when verify-release-env is removed from jobs.publish.needs, grants write permissions, or omits persist-credentials: false', () => {
    const missingPublishGateWorkflow = `
jobs:
  verify-release-env:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
      - env:
          GITHUB_TOKEN: \${{ github.token }}
        run: node scripts/verify-npm-release-env.mjs
  publish:
    needs: [detect-version-changes, build, unit-tests, unit-tests-merge]
    runs-on: ubuntu-latest
    steps:
      - run: echo publish
`;
    assert.throws(
      () =>
        assertVerifyReleaseEnvJob(missingPublishGateWorkflow, {
          workflowLabel: 'synthetic release.yml',
          requirePublishGate: true,
        }),
      /jobs\.publish\.needs must include "verify-release-env"/,
    );

    const writePermissionsWorkflow = `
jobs:
  verify-release-env:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
      - env:
          GITHUB_TOKEN: \${{ github.token }}
        run: node scripts/verify-npm-release-env.mjs
`;
    assert.throws(
      () =>
        assertVerifyReleaseEnvJob(writePermissionsWorkflow, {
          workflowLabel: 'synthetic release.yml',
        }),
      /must declare read-only permissions \{ contents: read \}/,
    );

    const missingPersistCredentialsWorkflow = `
jobs:
  verify-release-env:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version-file: .nvmrc
      - env:
          GITHUB_TOKEN: \${{ github.token }}
        run: node scripts/verify-npm-release-env.mjs
`;
    assert.throws(
      () =>
        assertVerifyReleaseEnvJob(missingPersistCredentialsWorkflow, {
          workflowLabel: 'synthetic release.yml',
        }),
      /must set "persist-credentials: false"/,
    );
  });
});
