import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  DEFAULT_CONFIG_PATH,
  DEFAULT_REPO,
  MAX_DESCRIPTION_LENGTH,
  MAX_TOPIC_LENGTH,
  MAX_TOPICS,
  MISSING_ADMIN_TOKEN_MESSAGE,
  buildRepoPatchPayload,
  buildTopicsPutPayload,
  diffMetadata,
  formatDiffReport,
  parseCliArgs,
  syncGitHubMetadata,
  validateMetadataConfig,
  validateTopics,
} from './sync-github-metadata.mjs';

const tempDirs = [];

function createTempConfig(content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ah-gh-meta-'));
  tempDirs.push(dir);
  const configPath = path.join(dir, 'repository-metadata.json');
  fs.writeFileSync(
    configPath,
    typeof content === 'string' ? content : JSON.stringify(content, null, 2),
    'utf8',
  );
  return configPath;
}

function createJsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('.github/repository-metadata.json', () => {
  it('exists and passes all repository metadata constraints', () => {
    assert.ok(fs.existsSync(DEFAULT_CONFIG_PATH), 'Expected .github/repository-metadata.json');
    const config = JSON.parse(fs.readFileSync(DEFAULT_CONFIG_PATH, 'utf8'));

    const validation = validateMetadataConfig(config);
    assert.equal(validation.ok, true, validation.errors.join('\n'));
    assert.equal(config.homepage, 'https://gaspar1992.github.io/angular-helpers/');
    assert.equal(config.has_discussions, true);
    assert.ok(config.topics.length <= MAX_TOPICS);
    assert.ok(config.topics.includes('angular'));
    assert.ok(config.topics.includes('angular-20'));
    assert.ok(config.topics.includes('angular-21'));
    assert.ok(config.topics.includes('angular-22'));
    assert.ok(!('has_wiki' in config));
    assert.ok(!('has_projects' in config));
  });
});

describe('validateTopics', () => {
  it('accepts up to 20 unique lowercase hyphenated topics', () => {
    const topics = Array.from({ length: MAX_TOPICS }, (_, index) => `topic-${index + 1}`);
    const result = validateTopics(topics);
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
  });

  it('rejects more than 20 topics', () => {
    const topics = Array.from({ length: MAX_TOPICS + 1 }, (_, index) => `topic-${index + 1}`);
    const result = validateTopics(topics);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /exceeding GitHub's maximum of 20/);
  });

  it('rejects uppercase, spaces, underscores, leading hyphens, duplicates, and overlong topics', () => {
    const overlong = 'a'.repeat(MAX_TOPIC_LENGTH + 1);
    const result = validateTopics([
      'Angular',
      'web apis',
      'web_apis',
      '-leading',
      'angular',
      'angular',
      overlong,
    ]);
    assert.equal(result.ok, false);
    const joined = result.errors.join('\n');
    assert.match(joined, /"Angular"/);
    assert.match(joined, /"web apis"/);
    assert.match(joined, /"web_apis"/);
    assert.match(joined, /"-leading"/);
    assert.match(joined, /Duplicate topic "angular"/);
    assert.match(joined, /exceeding GitHub's maximum of 50/);
  });

  it('rejects non-array or empty topic lists', () => {
    assert.equal(validateTopics('angular').ok, false);
    assert.equal(validateTopics([]).ok, false);
  });
});

describe('validateMetadataConfig', () => {
  const validConfig = {
    description: 'Zoneless Angular utilities',
    homepage: 'https://gaspar1992.github.io/angular-helpers/',
    has_discussions: true,
    topics: ['angular', 'zoneless'],
  };

  it('accepts valid metadata configuration', () => {
    const result = validateMetadataConfig(validConfig);
    assert.equal(result.ok, true);
  });

  it('rejects non-HTTPS homepage URLs, overlong descriptions, non-boolean has_discussions, and unsupported keys', () => {
    const result = validateMetadataConfig({
      description: 'x'.repeat(MAX_DESCRIPTION_LENGTH + 1),
      homepage: 'http://example.com',
      has_discussions: 'yes',
      has_wiki: true,
      has_projects: true,
      topics: ['angular'],
    });
    assert.equal(result.ok, false);
    const joined = result.errors.join('\n');
    assert.match(joined, /Unsupported metadata key "has_wiki"/);
    assert.match(joined, /Unsupported metadata key "has_projects"/);
    assert.match(joined, /exceeding GitHub's maximum of 350/);
    assert.match(joined, /must use the https: protocol/);
    assert.match(joined, /"has_discussions" must be a boolean/);
  });
});

describe('payload builders', () => {
  it('formats PATCH repo payload and PUT topics payload cleanly', () => {
    const config = {
      description: 'Angular helpers suite',
      homepage: 'https://gaspar1992.github.io/angular-helpers/',
      has_discussions: true,
      topics: ['angular', 'angular-signals'],
    };

    assert.deepEqual(buildRepoPatchPayload(config), {
      description: 'Angular helpers suite',
      homepage: 'https://gaspar1992.github.io/angular-helpers/',
      has_discussions: true,
    });
    assert.deepEqual(buildTopicsPutPayload(config), {
      names: ['angular', 'angular-signals'],
    });
  });
});

describe('diffMetadata', () => {
  const desired = {
    description: 'Angular helpers suite',
    homepage: 'https://gaspar1992.github.io/angular-helpers/',
    has_discussions: true,
    topics: ['angular', 'zoneless', 'typescript'],
  };

  it('reports in-sync when all fields match regardless of topic order', () => {
    const diff = diffMetadata(desired, {
      description: 'Angular helpers suite',
      homepage: 'https://gaspar1992.github.io/angular-helpers/',
      has_discussions: true,
      topics: ['typescript', 'angular', 'zoneless'],
    });

    assert.equal(diff.inSync, true);
    assert.equal(diff.topicsChanged, false);
    assert.deepEqual(diff.repoChanges, {});
    assert.match(formatDiffReport(diff, DEFAULT_REPO), /is in sync/);
  });

  it('detects drift across description, homepage, has_discussions, and topics', () => {
    const diff = diffMetadata(desired, {
      description: null,
      homepage: '',
      has_discussions: false,
      topics: ['angular', 'legacy-topic'],
    });

    assert.equal(diff.inSync, false);
    assert.equal(diff.topicsChanged, true);
    assert.deepEqual(diff.addedTopics, ['typescript', 'zoneless']);
    assert.deepEqual(diff.removedTopics, ['legacy-topic']);
    assert.deepEqual(diff.repoChanges, {
      description: desired.description,
      homepage: desired.homepage,
      has_discussions: true,
    });

    const report = formatDiffReport(diff, DEFAULT_REPO);
    assert.match(report, /Metadata drift detected/);
    assert.match(report, /homepage:/);
    assert.match(report, /has_discussions:/);
    assert.match(report, /topics: \+\[typescript, zoneless\] -\[legacy-topic\]/);
  });
});

describe('parseCliArgs', () => {
  it('parses --check, --apply, --repo, and --config flags', () => {
    assert.deepEqual(parseCliArgs(['--check']), {
      ok: true,
      mode: 'check',
      repo: null,
      configPath: null,
    });
    assert.deepEqual(parseCliArgs(['--apply', '--repo', 'octo/repo', '--config', 'meta.json']), {
      ok: true,
      mode: 'apply',
      repo: 'octo/repo',
      configPath: 'meta.json',
    });
  });

  it('rejects missing, conflicting, or unknown arguments', () => {
    assert.equal(parseCliArgs([]).ok, false);
    assert.equal(parseCliArgs(['--check', '--apply']).ok, false);
    assert.equal(parseCliArgs(['--unknown']).ok, false);
  });
});

describe('syncGitHubMetadata', () => {
  const sampleConfig = {
    description: 'Angular helpers suite',
    homepage: 'https://gaspar1992.github.io/angular-helpers/',
    has_discussions: true,
    topics: ['angular', 'zoneless'],
  };

  it('returns exitCode 1 in --check mode when live metadata has drift', async () => {
    const configPath = createTempConfig(sampleConfig);
    const calls = [];
    const fetchMock = async (url, init) => {
      calls.push({ url, init });
      return createJsonResponse(200, {
        description: '',
        homepage: '',
        has_discussions: false,
        topics: [],
      });
    };

    const result = await syncGitHubMetadata({
      mode: 'check',
      repo: DEFAULT_REPO,
      configPath,
      env: {},
      fetchImpl: fetchMock,
    });

    assert.equal(result.ok, false);
    assert.equal(result.exitCode, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.method, 'GET');
    assert.equal(calls[0].url, `https://api.github.com/repos/${DEFAULT_REPO}`);
    assert.match(result.message, /Metadata drift detected/);
  });

  it('fails with a clear setup message when REPO_ADMIN_TOKEN is missing in --apply mode', async () => {
    const configPath = createTempConfig(sampleConfig);
    let fetchCalled = false;

    const result = await syncGitHubMetadata({
      mode: 'apply',
      repo: DEFAULT_REPO,
      configPath,
      env: { GITHUB_TOKEN: 'default-token-should-not-be-used' },
      fetchImpl: async () => {
        fetchCalled = true;
        return createJsonResponse(200, {});
      },
    });

    assert.equal(result.ok, false);
    assert.equal(result.exitCode, 1);
    assert.equal(fetchCalled, false);
    assert.equal(result.message, MISSING_ADMIN_TOKEN_MESSAGE);
    assert.doesNotMatch(result.message, /default-token-should-not-be-used/);
  });

  it('applies PATCH repo settings and PUT topics when drift exists in --apply mode', async () => {
    const configPath = createTempConfig(sampleConfig);
    const calls = [];
    const secretToken = 'ghp_test_admin_secret_12345';

    const fetchMock = async (url, init) => {
      calls.push({ url, method: init.method, headers: init.headers, body: init.body });
      if (init.method === 'GET') {
        return createJsonResponse(200, {
          description: '',
          homepage: '',
          has_discussions: false,
          topics: [],
        });
      }
      return createJsonResponse(200, {});
    };

    const result = await syncGitHubMetadata({
      mode: 'apply',
      repo: DEFAULT_REPO,
      configPath,
      env: { REPO_ADMIN_TOKEN: secretToken },
      fetchImpl: fetchMock,
    });

    assert.equal(result.ok, true);
    assert.equal(result.exitCode, 0);
    assert.equal(result.applied, true);
    assert.equal(calls.length, 3);

    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].url, `https://api.github.com/repos/${DEFAULT_REPO}`);

    assert.equal(calls[1].method, 'PATCH');
    assert.equal(calls[1].url, `https://api.github.com/repos/${DEFAULT_REPO}`);
    assert.equal(calls[1].headers.Authorization, `Bearer ${secretToken}`);
    assert.deepEqual(JSON.parse(calls[1].body), buildRepoPatchPayload(sampleConfig));

    assert.equal(calls[2].method, 'PUT');
    assert.equal(calls[2].url, `https://api.github.com/repos/${DEFAULT_REPO}/topics`);
    assert.equal(calls[2].headers.Authorization, `Bearer ${secretToken}`);
    assert.deepEqual(JSON.parse(calls[2].body), buildTopicsPutPayload(sampleConfig));

    assert.doesNotMatch(result.message, new RegExp(secretToken));
  });

  it('skips PATCH and PUT writes when live metadata is already in sync', async () => {
    const configPath = createTempConfig(sampleConfig);
    const calls = [];

    const fetchMock = async (url, init) => {
      calls.push({ url, method: init.method });
      return createJsonResponse(200, sampleConfig);
    };

    const result = await syncGitHubMetadata({
      mode: 'apply',
      repo: DEFAULT_REPO,
      configPath,
      env: { REPO_ADMIN_TOKEN: 'ghp_test_admin_secret_12345' },
      fetchImpl: fetchMock,
    });

    assert.equal(result.ok, true);
    assert.equal(result.exitCode, 0);
    assert.equal(result.applied, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'GET');
  });

  it('reports 403 API errors clearly without leaking the token', async () => {
    const configPath = createTempConfig(sampleConfig);
    const secretToken = 'ghp_super_secret_token';

    const fetchMock = async (_url, init) => {
      if (init.method === 'GET') {
        return createJsonResponse(200, {
          description: '',
          homepage: '',
          has_discussions: false,
          topics: [],
        });
      }
      return createJsonResponse(403, {
        message: 'Resource not accessible by personal access token',
      });
    };

    const result = await syncGitHubMetadata({
      mode: 'apply',
      repo: DEFAULT_REPO,
      configPath,
      env: { REPO_ADMIN_TOKEN: secretToken },
      fetchImpl: fetchMock,
    });

    assert.equal(result.ok, false);
    assert.equal(result.exitCode, 1);
    assert.match(result.message, /status 403/);
    assert.match(result.message, /REPO_ADMIN_TOKEN/);
    assert.doesNotMatch(result.message, new RegExp(secretToken));
  });
});
