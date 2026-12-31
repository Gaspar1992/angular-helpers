import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATOR } from '@angular-helpers/core';
import { injectStorageManager } from './inject-storage-manager';

describe('injectStorageManager', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectStorageManager()).toThrow(/injectStorageManager/);
  });

  it('should estimate quota and check/request persistence in browser environment', async () => {
    const mockStorage = {
      estimate: vi.fn().mockResolvedValue({
        usage: 1024,
        quota: 10240,
        usageDetails: { indexedDB: 512 },
      }),
      persist: vi.fn().mockResolvedValue(true),
      persisted: vi.fn().mockResolvedValue(false),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { storage: mockStorage } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const sm = injectStorageManager();
      expect(sm.isSupported()).toBe(true);
      expect(sm.estimate()).toBeNull();
      expect(sm.isPersisted()).toBeNull();
      expect(sm.busy()).toBe(false);
      expect(sm.error()).toBeNull();

      const est = await sm.refresh();
      expect(est).toEqual({
        usage: 1024,
        quota: 10240,
        usageDetails: { indexedDB: 512 },
      });
      expect(sm.estimate()).toEqual(est);
      expect(sm.busy()).toBe(false);

      const persistedBefore = await sm.checkPersisted();
      expect(persistedBefore).toBe(false);
      expect(sm.isPersisted()).toBe(false);

      const granted = await sm.persist();
      expect(granted).toBe(true);
      expect(sm.isPersisted()).toBe(true);
    });
  });

  it('should capture errors when storage manager calls reject', async () => {
    const mockStorage = {
      estimate: vi.fn().mockRejectedValue(new Error('quota unavailable')),
      persist: vi.fn().mockRejectedValue(new Error('persist denied')),
      persisted: vi.fn().mockRejectedValue(new Error('persisted error')),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { storage: mockStorage } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const sm = injectStorageManager();
      expect(await sm.refresh()).toBeNull();
      expect(sm.error()).toBe('quota unavailable');

      expect(await sm.persist()).toBe(false);
      expect(sm.error()).toBe('persist denied');

      expect(await sm.checkPersisted()).toBe(false);
      expect(sm.error()).toBe('persisted error');
    });
  });

  it('should handle missing persist/persisted methods gracefully', async () => {
    const mockStorage = {
      estimate: vi.fn().mockResolvedValue({}),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: NAVIGATOR, useValue: { storage: mockStorage } },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const sm = injectStorageManager();
      expect(await sm.refresh()).toEqual({ usage: 0, quota: 0, usageDetails: undefined });
      expect(await sm.persist()).toBe(false);
      expect(await sm.checkPersisted()).toBe(false);
    });
  });

  it('should support custom injector option and be SSR-safe on server', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const sm = injectStorageManager({ injector: child });
    expect(sm.isSupported()).toBe(false);
    expect(await sm.refresh()).toBeNull();
    expect(sm.error()).toContain('not supported');
    expect(await sm.persist()).toBe(false);
    expect(await sm.checkPersisted()).toBe(false);

    child.destroy();
  });
});
