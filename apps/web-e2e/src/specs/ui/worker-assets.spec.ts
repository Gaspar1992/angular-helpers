import { test, expect, type Page } from '@playwright/test';

interface WorkerAuditCollector {
  workerStatuses: Map<string, number[]>;
  console404Errors: string[];
  worker404Responses: string[];
}

function attachWorkerAuditListeners(page: Page): WorkerAuditCollector {
  const workerStatuses = new Map<string, number[]>();
  const console404Errors: string[] = [];
  const worker404Responses: string[] = [];

  page.on('response', (response) => {
    const url = response.url();
    const match = url.match(/assets\/workers\/([^/?#]+\.js)/);
    if (!match) {
      return;
    }

    const workerFile = match[1];
    const status = response.status();
    const existing = workerStatuses.get(workerFile) ?? [];
    existing.push(status);
    workerStatuses.set(workerFile, existing);

    if (status === 404) {
      worker404Responses.push(`${status} ${url}`);
    }
  });

  page.on('console', (message) => {
    if (message.type() === 'error' && /\b404\b/.test(message.text())) {
      console404Errors.push(message.text());
    }
  });

  return { workerStatuses, console404Errors, worker404Responses };
}

function expectWorkerLoadedWithout404(collector: WorkerAuditCollector, workerFile: string): void {
  const statuses = collector.workerStatuses.get(workerFile) ?? [];
  expect(statuses.length, `Expected ${workerFile} to be requested at least once`).toBeGreaterThan(
    0,
  );
  expect(statuses, `Expected all requests for ${workerFile} to return HTTP 200`).toEqual(
    statuses.map(() => 200),
  );
  expect(collector.worker404Responses, 'Unexpected 404 worker responses').toEqual([]);
  expect(collector.console404Errors, 'Unexpected 404 console errors').toEqual([]);
}

test.describe('Worker Asset Serving Smoke Checks', () => {
  test('serves echo.worker.js and completes Send Echo on /demo/worker-http', async ({ page }) => {
    const audit = attachWorkerAuditListeners(page);

    await page.goto('/demo/worker-http');
    const sendEchoButton = page.getByRole('button', { name: 'Send Echo' });
    await expect(sendEchoButton).toBeVisible();
    await sendEchoButton.click();

    const resultBlock = page.locator('app-worker-http-transport-card .mono-block');
    await expect(resultBlock).toBeVisible();
    await expect(resultBlock).toContainText('Hello from main thread');

    expectWorkerLoadedWithout404(audit, 'echo.worker.js');
  });

  test('serves benchmark.worker.js and runs a benchmark scenario on /demo/worker-http-benchmark', async ({
    page,
  }) => {
    const audit = attachWorkerAuditListeners(page);

    await page.goto('/demo/worker-http-benchmark');
    const firstRunButton = page.getByRole('button', { name: 'Run', exact: true }).first();
    await expect(firstRunButton).toBeVisible();
    await firstRunButton.click();

    const statusBanner = page.getByTestId('benchmark-status-banner');
    await expect(statusBanner).toBeVisible({ timeout: 30_000 });
    await expect(statusBanner).toContainText('Benchmark complete');

    expectWorkerLoadedWithout404(audit, 'benchmark.worker.js');
  });

  test('serves storage.worker.js and completes Encrypt in Worker on /demo/storage', async ({
    page,
  }) => {
    const audit = attachWorkerAuditListeners(page);

    await page.goto('/demo/storage');
    const cryptoInput = page.locator('#crypto-input');
    const encryptButton = page.getByTestId('crypto-encrypt-btn');
    const decryptButton = page.getByTestId('crypto-decrypt-btn');

    await expect(cryptoInput).toBeVisible();
    await cryptoInput.fill('Worker asset smoke test payload');
    await expect(encryptButton).toBeEnabled();
    await encryptButton.click();

    await expect(decryptButton).toBeEnabled({ timeout: 15_000 });

    expectWorkerLoadedWithout404(audit, 'storage.worker.js');
  });

  test('serves regex.worker.js and completes Run Safe Test on /demo/security', async ({ page }) => {
    const audit = attachWorkerAuditListeners(page);

    await page.goto('/demo/security');
    const runSafeTestButton = page.getByRole('button', { name: 'Run Safe Test' });
    await expect(runSafeTestButton).toBeVisible();
    await runSafeTestButton.click();

    const regexResult = page.locator('.svc-result').first();
    await expect(regexResult).toBeVisible();

    expectWorkerLoadedWithout404(audit, 'regex.worker.js');
  });

  test('serves prime-count.worker.js and runs concurrent tasks in Web Worker mode on /demo/core', async ({
    page,
  }) => {
    const audit = attachWorkerAuditListeners(page);

    await page.goto('/demo/core');
    const runBatchButton = page.getByTestId('core-run-batch');
    await expect(runBatchButton).toBeVisible();
    await runBatchButton.click();

    await expect(page.getByTestId('core-completed-jobs')).toHaveText('4');
    await expect(page.getByTestId('core-worker-execution-mode')).toHaveText('Web Worker');

    expectWorkerLoadedWithout404(audit, 'prime-count.worker.js');
  });
});
