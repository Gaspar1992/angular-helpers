// @vitest-environment node
import type express from 'express';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@angular/ssr/node', () => ({
  AngularNodeAppEngine: class MockAngularNodeAppEngine {
    handle = vi.fn(async () => null);
  },
  createNodeRequestHandler: vi.fn((handler: express.Application) => handler),
  isMainModule: vi.fn(() => false),
  writeResponseToNodeResponse: vi.fn(),
}));

import { getAdkExampleHandler } from './server';

describe('getAdkExampleHandler', () => {
  it('clears the cached promise after a rejection so a subsequent call retries and succeeds', async () => {
    const transientError = new Error('transient ADK import failure');
    const failingLoader = vi
      .fn<() => Promise<express.RequestHandler>>()
      .mockRejectedValueOnce(transientError);

    await expect(getAdkExampleHandler(failingLoader)).rejects.toThrow(transientError);
    expect(failingLoader).toHaveBeenCalledTimes(1);

    const mockHandler: express.RequestHandler = (_req, res) => {
      res.status(200).json({ ok: true });
    };
    const succeedingLoader = vi
      .fn<() => Promise<express.RequestHandler>>()
      .mockResolvedValueOnce(mockHandler);

    const resolvedHandler = await getAdkExampleHandler(succeedingLoader);
    expect(resolvedHandler).toBe(mockHandler);
    expect(succeedingLoader).toHaveBeenCalledTimes(1);

    // Subsequent calls reuse the cached handler without invoking the loader again
    const cachedHandler = await getAdkExampleHandler(succeedingLoader);
    expect(cachedHandler).toBe(mockHandler);
    expect(succeedingLoader).toHaveBeenCalledTimes(1);
  });
});
