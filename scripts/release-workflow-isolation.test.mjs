import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'release.yml');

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
});
