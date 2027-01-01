/* oxlint-disable no-console */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { argv, env, exit } from 'node:process';

const task = argv[2];

function runCommand(commandLine, envVars = {}) {
  return new Promise((resolve, reject) => {
    const isWindows = process.platform === 'win32';
    const proc = spawn(commandLine, {
      stdio: 'inherit',
      shell: true,
      detached: !isWindows,
      env: { ...env, ...envVars },
    });

    const terminateTree = (signal) => {
      if (!proc.pid) return;
      try {
        if (isWindows) {
          proc.kill(signal);
        } else {
          process.kill(-proc.pid, signal);
        }
      } catch (err) {
        if (err?.code !== 'ESRCH') {
          console.error(err);
        }
      }
    };

    const onSigint = () => terminateTree('SIGINT');
    const onSigterm = () => terminateTree('SIGTERM');
    process.on('SIGINT', onSigint);
    process.on('SIGTERM', onSigterm);

    const cleanup = () => {
      process.off('SIGINT', onSigint);
      process.off('SIGTERM', onSigterm);
    };

    proc.on('error', (err) => {
      cleanup();
      reject(err);
    });

    proc.on('close', (code) => {
      cleanup();
      if (code === 0) resolve();
      else reject(new Error(`Command failed: "${commandLine}" (code ${code})`));
    });
  });
}

const tasks = {
  // SSL certificates generation for local HTTPS serving
  async 'ssl:generate'() {
    if (!existsSync('apps/web/ssl')) {
      mkdirSync('apps/web/ssl', { recursive: true });
    }
    const opensslCmd =
      'openssl req -x509 -newkey rsa:2048 -sha256 -nodes -keyout apps/web/ssl/localhost.key -out apps/web/ssl/localhost.crt -days 365 -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"';
    await runCommand(opensslCmd);
  },

  // Playwright Browser E2E Tests runner
  async 'test:browser'() {
    const mode = argv[3];
    const extraArgs = argv.slice(4);
    if (extraArgs[0] === '--') {
      extraArgs.shift();
    }
    const quoteArg = (arg) =>
      /^[A-Za-z0-9_./:=+-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`;
    const forwardedArgs = extraArgs.length > 0 ? ` ${extraArgs.map(quoteArg).join(' ')}` : '';
    let cmd = 'pnpm exec playwright test --config=apps/web-e2e/playwright.config.ts';
    const envVars = {};
    const ssrServerPath = resolve(process.cwd(), 'dist/angular-helpers/server/server.mjs');
    const assertSsrBundleExists = () => {
      if (!existsSync(ssrServerPath)) {
        throw new Error(
          `Missing SSR server bundle at "${ssrServerPath}". Run "pnpm nx build web" first.`,
        );
      }
    };

    if (mode === 'headed') {
      cmd += ` --headed${forwardedArgs}`;
    } else if (mode === 'debug') {
      cmd += ` --debug${forwardedArgs}`;
    } else if (mode === 'smoke') {
      // Serve the pre-built SSR bundle for fast smoke checks (no Angular dev-server compile).
      assertSsrBundleExists();
      envVars.BROWSER_TEST_USE_HTTPS = 'false';
      if (!env.BROWSER_TEST_PORT) {
        envVars.BROWSER_TEST_PORT = '4300';
      }
      envVars.BROWSER_TEST_SERVER_CMD = `node ${ssrServerPath}`;
      cmd += ` --project=chromium-smoke${forwardedArgs}`;
    } else if (mode === 'ci') {
      assertSsrBundleExists();
      envVars.CI = '1';
      // In CI we always serve the pre-built SSR bundle over plain HTTP.
      // This avoids starting the Angular dev-server (which needs to compile
      // the whole app on the fly and can time out inside the 180 s window).
      // Use absolute path so Playwright resolves it correctly regardless of
      // where playwright.config.ts lives (apps/web-e2e/).
      envVars.BROWSER_TEST_USE_HTTPS = 'false';
      envVars.BROWSER_TEST_SERVER_CMD = `node ${ssrServerPath}`;
      cmd += ` --project=chromium${forwardedArgs}`;
    } else if (mode === 'cross') {
      assertSsrBundleExists();
      envVars.CI = '1';
      envVars.BROWSER_TEST_USE_HTTPS = 'false';
      envVars.BROWSER_TEST_SERVER_CMD = `node ${ssrServerPath}`;
      // WebKitGTK 27.2 on Ubuntu 24.04 headless runners repeatedly crashes/hangs;
      // keep webkit-smoke available for local runs via --project=webkit-smoke.
      cmd += ` --project=firefox-smoke --workers=1${forwardedArgs}`;
    } else if (mode === 'install') {
      cmd = 'playwright install chromium';
    } else if (mode === 'install:all') {
      cmd = 'playwright install chromium firefox webkit';
    } else {
      // Default / 'all'
      envVars.CI = '1';
      cmd += ` --project=chromium --project=firefox-smoke --project=webkit-smoke --workers=1${forwardedArgs}`;
    }

    await runCommand(cmd, envVars);
  },

  // Documentation Generation
  async 'generate:docs'() {
    await runCommand('pnpm exec tsx scripts/generate-docs-meta.ts');
    await runCommand('node scripts/generate-llms-txt.mjs');
    await runCommand('pnpm exec tsx scripts/generate-api-explorer-meta.ts');
    await runCommand('pnpm exec tsx scripts/generate-docs-source-map.ts');
    await runCommand(
      'pnpm exec oxfmt apps/web/src/app/docs/data/*.data.ts apps/web/src/app/docs/data/*/*.data.ts apps/web/src/app/docs/data/docs-source-map.generated.ts apps/web/src/app/docs/data/docs-source-map/*.generated.ts apps/web/src/app/docs/pages/api-explorer/api-explorer-meta.generated.ts apps/web/src/app/docs/pages/api-explorer/api-explorer-meta/*.generated.ts',
    );
  },

  // Documentation Consistency verification
  async 'test:docs-consistency'() {
    await this['generate:docs']();
    await runCommand('pnpm exec tsx scripts/verify-docs-consistency.ts');
    await runCommand('git diff --exit-code');
  },
};

if (tasks[task]) {
  tasks[task]().catch((err) => {
    console.error(err.message);
    exit(1);
  });
} else {
  console.error(`Unknown task: ${task}\nAvailable tasks: ${Object.keys(tasks).join(', ')}`);
  exit(1);
}
