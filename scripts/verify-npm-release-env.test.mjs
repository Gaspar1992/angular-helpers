import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_BRANCH,
  DEFAULT_ENVIRONMENT,
  DEFAULT_REPOSITORY,
  parseArgs,
  runCli,
  validateNpmReleaseEnvironmentPolicy,
  verifyNpmReleaseEnvironment,
} from './verify-npm-release-env.mjs';

function createValidEnvironmentPayload() {
  return {
    id: 31646959836,
    name: 'npm-release',
    protection_rules: [
      {
        id: 1001,
        type: 'branch_policy',
      },
    ],
    deployment_branch_policy: {
      protected_branches: false,
      custom_branch_policies: true,
    },
  };
}

function createValidPoliciesPayload() {
  return {
    total_count: 1,
    branch_policies: [
      {
        id: 2001,
        name: 'main',
        type: 'branch',
      },
    ],
  };
}

function createMockFetch({ environmentResponse, policiesResponse }) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const target = url.endsWith('/deployment-branch-policies')
      ? policiesResponse
      : environmentResponse;

    if (target instanceof Error) {
      throw target;
    }

    const status = target.status ?? 200;
    const statusText = target.statusText ?? (status >= 200 && status < 300 ? 'OK' : 'Error');
    const bodyText =
      typeof target.rawBody === 'string' ? target.rawBody : JSON.stringify(target.body ?? {});

    return {
      ok: status >= 200 && status < 300,
      status,
      statusText,
      text: async () => bodyText,
    };
  };

  return { fetchImpl, calls };
}

describe('verify-npm-release-env', () => {
  describe('parseArgs', () => {
    it('uses defaults and reads GITHUB_TOKEN and GITHUB_REPOSITORY from env', () => {
      const parsed = parseArgs({
        argv: [],
        env: {
          GITHUB_TOKEN: 'ghs_test_token',
          GITHUB_REPOSITORY: 'Gaspar1992/angular-helpers',
          GITHUB_API_URL: 'https://api.github.com/',
        },
      });

      assert.equal(parsed.repository, DEFAULT_REPOSITORY);
      assert.equal(parsed.environment, DEFAULT_ENVIRONMENT);
      assert.equal(parsed.expectedBranch, DEFAULT_BRANCH);
      assert.equal(parsed.apiBaseUrl, DEFAULT_API_BASE_URL);
      assert.equal(parsed.token, 'ghs_test_token');
    });

    it('supports CLI overrides and falls back to GH_TOKEN', () => {
      const parsed = parseArgs({
        argv: [
          '--repo',
          'acme/widgets',
          '--environment=prod-npm',
          '--branch=release',
          '--api-url=https://github.example.com/api/v3/',
          '--timeout-ms=5000',
        ],
        env: {
          GH_TOKEN: 'ghp_local_token',
        },
      });

      assert.equal(parsed.repository, 'acme/widgets');
      assert.equal(parsed.environment, 'prod-npm');
      assert.equal(parsed.expectedBranch, 'release');
      assert.equal(parsed.apiBaseUrl, 'https://github.example.com/api/v3');
      assert.equal(parsed.token, 'ghp_local_token');
      assert.equal(parsed.timeoutMs, 5000);
    });
  });

  describe('validateNpmReleaseEnvironmentPolicy', () => {
    it('accepts a valid main-only custom branch policy', () => {
      const result = validateNpmReleaseEnvironmentPolicy({
        environmentData: createValidEnvironmentPayload(),
        policiesData: createValidPoliciesPayload(),
      });

      assert.equal(result.ok, true);
      assert.deepEqual(result.errors, []);
    });

    it('fails closed when deployment_branch_policy is null and protection_rules is empty', () => {
      const result = validateNpmReleaseEnvironmentPolicy({
        environmentData: {
          name: 'npm-release',
          protection_rules: [],
          deployment_branch_policy: null,
        },
        policiesData: {
          total_count: 0,
          branch_policies: [],
        },
      });

      assert.equal(result.ok, false);
      assert.ok(result.errors.some((e) => e.includes('missing or null deployment_branch_policy')));
      assert.ok(result.errors.some((e) => e.includes('protection_rules must include')));
      assert.ok(result.errors.some((e) => e.includes('total_count must be 1')));
      assert.ok(result.errors.some((e) => e.includes('must contain exactly 1 rule')));
    });

    it('fails closed when custom_branch_policies is false or protected_branches is true', () => {
      const result = validateNpmReleaseEnvironmentPolicy({
        environmentData: {
          name: 'npm-release',
          protection_rules: [{ type: 'branch_policy' }],
          deployment_branch_policy: {
            protected_branches: true,
            custom_branch_policies: false,
          },
        },
        policiesData: createValidPoliciesPayload(),
      });

      assert.equal(result.ok, false);
      assert.ok(result.errors.some((e) => e.includes('custom_branch_policies must be true')));
      assert.ok(result.errors.some((e) => e.includes('protected_branches must be false')));
    });

    it('fails closed when protection_rules lacks branch_policy', () => {
      const result = validateNpmReleaseEnvironmentPolicy({
        environmentData: {
          name: 'npm-release',
          protection_rules: [{ type: 'wait_timer' }],
          deployment_branch_policy: {
            protected_branches: false,
            custom_branch_policies: true,
          },
        },
        policiesData: createValidPoliciesPayload(),
      });

      assert.equal(result.ok, false);
      assert.ok(result.errors.some((e) => e.includes('protection_rules must include')));
    });

    it('fails closed when extra branch policies exist', () => {
      const result = validateNpmReleaseEnvironmentPolicy({
        environmentData: createValidEnvironmentPayload(),
        policiesData: {
          total_count: 2,
          branch_policies: [
            { id: 1, name: 'main', type: 'branch' },
            { id: 2, name: 'release/*', type: 'branch' },
          ],
        },
      });

      assert.equal(result.ok, false);
      assert.ok(result.errors.some((e) => e.includes('total_count must be 1')));
      assert.ok(result.errors.some((e) => e.includes('must contain exactly 1 rule')));
    });

    it('fails closed when the single rule targets a non-main branch or a tag', () => {
      const nonMainResult = validateNpmReleaseEnvironmentPolicy({
        environmentData: createValidEnvironmentPayload(),
        policiesData: {
          total_count: 1,
          branch_policies: [{ id: 1, name: 'develop', type: 'branch' }],
        },
      });

      assert.equal(nonMainResult.ok, false);
      assert.ok(
        nonMainResult.errors.some((e) =>
          e.includes('rule must be { name: "main", type: "branch" }'),
        ),
      );

      const tagResult = validateNpmReleaseEnvironmentPolicy({
        environmentData: createValidEnvironmentPayload(),
        policiesData: {
          total_count: 1,
          branch_policies: [{ id: 1, name: 'main', type: 'tag' }],
        },
      });

      assert.equal(tagResult.ok, false);
      assert.ok(
        tagResult.errors.some((e) => e.includes('rule must be { name: "main", type: "branch" }')),
      );
    });
  });

  describe('verifyNpmReleaseEnvironment', () => {
    it('queries both GitHub REST endpoints with auth headers and succeeds on valid policy', async () => {
      const { fetchImpl, calls } = createMockFetch({
        environmentResponse: { status: 200, body: createValidEnvironmentPayload() },
        policiesResponse: { status: 200, body: createValidPoliciesPayload() },
      });

      const result = await verifyNpmReleaseEnvironment({
        repository: 'Gaspar1992/angular-helpers',
        token: 'ghs_valid_token',
        fetchImpl,
      });

      assert.equal(result.ok, true);
      assert.deepEqual(result.errors, []);
      assert.match(result.message, /Verified GitHub Environment "npm-release"/);
      assert.equal(calls.length, 2);
      assert.equal(
        calls[0].url,
        'https://api.github.com/repos/Gaspar1992/angular-helpers/environments/npm-release',
      );
      assert.equal(
        calls[1].url,
        'https://api.github.com/repos/Gaspar1992/angular-helpers/environments/npm-release/deployment-branch-policies',
      );
      assert.equal(calls[0].options.headers.Authorization, 'Bearer ghs_valid_token');
      assert.equal(calls[0].options.headers.Accept, 'application/vnd.github+json');
    });

    it('fails closed when GITHUB_TOKEN is missing without making network requests', async () => {
      let called = false;
      const result = await verifyNpmReleaseEnvironment({
        repository: 'Gaspar1992/angular-helpers',
        token: '',
        fetchImpl: async () => {
          called = true;
          throw new Error('should not fetch');
        },
      });

      assert.equal(called, false);
      assert.equal(result.ok, false);
      assert.match(result.message, /Missing GITHUB_TOKEN/);
      assert.match(result.message, /AGENTS\.md/);
    });

    it('fails closed on HTTP error responses with API message and AGENTS.md remediation', async () => {
      const { fetchImpl } = createMockFetch({
        environmentResponse: {
          status: 403,
          statusText: 'Forbidden',
          body: { message: 'Resource not accessible by integration' },
        },
        policiesResponse: { status: 200, body: createValidPoliciesPayload() },
      });

      const result = await verifyNpmReleaseEnvironment({
        token: 'ghs_valid_token',
        fetchImpl,
      });

      assert.equal(result.ok, false);
      assert.match(result.message, /HTTP 403 Forbidden/);
      assert.match(result.message, /Resource not accessible by integration/);
      assert.match(result.message, /AGENTS\.md/);
    });

    it('fails closed on network errors and invalid JSON payloads', async () => {
      const networkMock = createMockFetch({
        environmentResponse: new Error('ECONNRESET'),
        policiesResponse: { status: 200, body: createValidPoliciesPayload() },
      });
      const networkResult = await verifyNpmReleaseEnvironment({
        token: 'ghs_valid_token',
        fetchImpl: networkMock.fetchImpl,
      });
      assert.equal(networkResult.ok, false);
      assert.match(networkResult.message, /ECONNRESET/);

      const invalidJsonMock = createMockFetch({
        environmentResponse: { status: 200, body: createValidEnvironmentPayload() },
        policiesResponse: { status: 200, rawBody: 'not-json' },
      });
      const invalidJsonResult = await verifyNpmReleaseEnvironment({
        token: 'ghs_valid_token',
        fetchImpl: invalidJsonMock.fetchImpl,
      });
      assert.equal(invalidJsonResult.ok, false);
      assert.match(invalidJsonResult.message, /invalid JSON/i);
    });
  });

  describe('runCli', () => {
    it('exits 0 and writes summary to stdout when policy is valid', async () => {
      const { fetchImpl } = createMockFetch({
        environmentResponse: { status: 200, body: createValidEnvironmentPayload() },
        policiesResponse: { status: 200, body: createValidPoliciesPayload() },
      });

      let out = '';
      let err = '';
      const code = await runCli({
        argv: [],
        env: { GITHUB_TOKEN: 'ghs_valid_token', GITHUB_REPOSITORY: 'Gaspar1992/angular-helpers' },
        fetchImpl,
        stdout: { write: (chunk) => (out += chunk) },
        stderr: { write: (chunk) => (err += chunk) },
      });

      assert.equal(code, 0);
      assert.match(out, /Verified GitHub Environment "npm-release"/);
      assert.equal(err, '');
    });

    it('exits 1 and writes drift details + AGENTS.md remediation to stderr on drift', async () => {
      const { fetchImpl } = createMockFetch({
        environmentResponse: {
          status: 200,
          body: {
            name: 'npm-release',
            protection_rules: [],
            deployment_branch_policy: null,
          },
        },
        policiesResponse: {
          status: 200,
          body: { total_count: 0, branch_policies: [] },
        },
      });

      let out = '';
      let err = '';
      const code = await runCli({
        argv: [],
        env: { GITHUB_TOKEN: 'ghs_valid_token', GITHUB_REPOSITORY: 'Gaspar1992/angular-helpers' },
        fetchImpl,
        stdout: { write: (chunk) => (out += chunk) },
        stderr: { write: (chunk) => (err += chunk) },
      });

      assert.equal(code, 1);
      assert.equal(out, '');
      assert.match(err, /deployment_branch_policy/);
      assert.match(err, /AGENTS\.md/);
    });
  });
});
