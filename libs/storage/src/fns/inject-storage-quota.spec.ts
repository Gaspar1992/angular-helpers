import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NAVIGATOR } from '@angular-helpers/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_QUOTA_NOTIFIER } from '@angular-helpers/storage/transports';
import { injectStorageQuota } from './inject-storage-quota';

describe('injectStorageQuota', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('is SSR-safe: returns isSupported() === false and never throws on server', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: NAVIGATOR, useValue: {} },
      ],
    });

    const quota = TestBed.runInInjectionContext(() => injectStorageQuota());

    expect(quota.isSupported()).toBe(false);
    expect(quota.usage()).toBe(0);
    expect(quota.quota()).toBe(0);
    expect(quota.percentUsed()).toBe(0);
    expect(quota.isPersisted()).toBeNull();
    expect(quota.busy()).toBe(false);
    expect(quota.error()).toBeNull();

    expect(await quota.refresh()).toBeNull();
    expect(await quota.persist()).toBe(false);
    expect(await quota.checkPersisted()).toBe(false);
  });

  it('computes usage, quota, and percentUsed accurately in browser environments', async () => {
    const estimate = vi.fn().mockResolvedValue({
      usage: 250_000,
      quota: 1_000_000,
    });
    const persist = vi.fn().mockResolvedValue(true);
    const persisted = vi.fn().mockResolvedValue(false);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: NAVIGATOR,
          useValue: { storage: { estimate, persist, persisted } },
        },
      ],
    });

    const quota = TestBed.runInInjectionContext(() => injectStorageQuota());

    expect(quota.isSupported()).toBe(true);
    expect(quota.percentUsed()).toBe(0);

    const snapshot = await quota.refresh();
    expect(snapshot).toEqual({
      usage: 250_000,
      quota: 1_000_000,
      percentUsed: 25,
    });
    expect(quota.usage()).toBe(250_000);
    expect(quota.quota()).toBe(1_000_000);
    expect(quota.percentUsed()).toBe(25);
    expect(quota.busy()).toBe(false);
    expect(quota.error()).toBeNull();

    expect(await quota.checkPersisted()).toBe(false);
    expect(quota.isPersisted()).toBe(false);

    expect(await quota.persist()).toBe(true);
    expect(quota.isPersisted()).toBe(true);
  });

  it('handles zero quota and StorageManager errors gracefully', async () => {
    const estimate = vi
      .fn()
      .mockResolvedValueOnce({ usage: 0, quota: 0 })
      .mockRejectedValueOnce(new Error('Permission denied'));

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: NAVIGATOR,
          useValue: { storage: { estimate } },
        },
      ],
    });

    const quota = TestBed.runInInjectionContext(() => injectStorageQuota());

    await quota.refresh();
    expect(quota.percentUsed()).toBe(0);

    expect(await quota.refresh()).toBeNull();
    expect(quota.error()).toBe('Permission denied');
    expect(quota.busy()).toBe(false);

    // Missing persist/persisted methods return false gracefully
    expect(await quota.persist()).toBe(false);
    expect(quota.isPersisted()).toBe(false);
    expect(await quota.checkPersisted()).toBe(false);
  });

  it('automatically refreshes when STORAGE_QUOTA_NOTIFIER emits an eviction event', async () => {
    const estimate = vi
      .fn()
      .mockResolvedValueOnce({ usage: 900, quota: 1_000 })
      .mockResolvedValueOnce({ usage: 400, quota: 1_000 });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: NAVIGATOR,
          useValue: { storage: { estimate } },
        },
      ],
    });

    const quota = TestBed.runInInjectionContext(() => injectStorageQuota());
    const notifier = TestBed.inject(STORAGE_QUOTA_NOTIFIER);

    await quota.refresh();
    expect(quota.percentUsed()).toBe(90);

    notifier.notify({ key: 'stale-key', reason: 'expired', storageType: 'local' });
    await new Promise((r) => setTimeout(r, 10));

    expect(estimate).toHaveBeenCalledTimes(2);
    expect(quota.usage()).toBe(400);
    expect(quota.percentUsed()).toBe(40);
  });
});
