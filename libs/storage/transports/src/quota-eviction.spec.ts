import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  provideStorage,
  storageResource,
  withQuotaEviction,
  withWebStorage,
} from '@angular-helpers/storage';
import { isQuotaExceededError } from './quota-eviction.utils';
import { STORAGE_TRANSPORT, type StorageEvictionEvent } from './storage.tokens';

function makeExpiredEnvelope(data: unknown, expiredMsAgo = 5_000) {
  return {
    __ah_storage_envelope__: 1 as const,
    v: 1,
    data,
    expiresAt: Date.now() - expiredMsAgo,
  };
}

function makeLiveEnvelope(data: unknown, ttlMs = 60_000) {
  return {
    __ah_storage_envelope__: 1 as const,
    v: 1,
    data,
    expiresAt: Date.now() + ttlMs,
  };
}

describe('isQuotaExceededError normalization', () => {
  it('recognizes browser QuotaExceededError variants and nested causes', () => {
    expect(isQuotaExceededError(new DOMException('Storage full', 'QuotaExceededError'))).toBe(true);
    expect(isQuotaExceededError(new DOMException('QuotaExceededError'))).toBe(true);
    expect(
      isQuotaExceededError(
        new DOMException('Persistent storage maximum', 'NS_ERROR_DOM_QUOTA_REACHED'),
      ),
    ).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError({ code: 1014 })).toBe(true);
    expect(isQuotaExceededError(new Error('The quota has been exceeded.'))).toBe(true);
    expect(
      isQuotaExceededError(
        new Error('Write failed', { cause: new DOMException('Full', 'QuotaExceededError') }),
      ),
    ).toBe(true);
    expect(isQuotaExceededError('QuotaExceededError: localStorage limit')).toBe(true);
  });

  it('returns false for non-quota errors and primitives', () => {
    expect(isQuotaExceededError(null)).toBe(false);
    expect(isQuotaExceededError(undefined)).toBe(false);
    expect(isQuotaExceededError(42)).toBe(false);
    expect(isQuotaExceededError(new Error('Network offline'))).toBe(false);
    expect(isQuotaExceededError(new DOMException('Aborted', 'AbortError'))).toBe(false);
  });
});

describe('StorageTransportRouter quota eviction', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('sweeps expired StorageEnvelope entries on QuotaExceededError and succeeds on retry', async () => {
    const evicted: StorageEvictionEvent[] = [];

    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withWebStorage(),
          withQuotaEviction({
            strategy: 'expired-only',
            onEvict: (event) => evicted.push(event),
          }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);

    await transport.write('app:expired-1', makeExpiredEnvelope('old-1'), {
      storageType: 'local',
      prefix: 'app',
    });
    await transport.write('app:live-1', makeLiveEnvelope('fresh-1'), {
      storageType: 'local',
      prefix: 'app',
    });
    await transport.write('other:expired-foreign', makeExpiredEnvelope('foreign'), {
      storageType: 'local',
      prefix: 'other',
    });

    const originalSetItem = Storage.prototype.setItem;
    let shouldFail = true;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (shouldFail && key === 'app:new-draft') {
        shouldFail = false;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return originalSetItem.call(this, key, value);
    });

    await transport.write(
      'app:new-draft',
      { body: 'saved' },
      {
        storageType: 'local',
        prefix: 'app',
      },
    );

    expect(localStorage.getItem('app:expired-1')).toBeNull();
    expect(localStorage.getItem('app:live-1')).not.toBeNull();
    // Foreign namespace key must remain untouched
    expect(localStorage.getItem('other:expired-foreign')).not.toBeNull();
    expect(await transport.read('app:new-draft', { storageType: 'local', prefix: 'app' })).toEqual({
      body: 'saved',
    });
    expect(evicted).toEqual([
      { key: 'expired-1', reason: 'expired', storageType: 'local', prefix: 'app' },
    ]);
  });

  it('evicts oldest keys with fifo strategy, respects prefix, preserveKeys, maxEvictions, and triggers onEvict', async () => {
    const evicted: StorageEvictionEvent[] = [];

    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withWebStorage(),
          withQuotaEviction({
            strategy: 'fifo',
            maxEvictions: 2,
            preserveKeys: ['k1'],
            onEvict: (event) => evicted.push(event),
          }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);
    const opts = { storageType: 'local' as const, prefix: 'ns' };

    await transport.write('ns:k1', 'v1', opts);
    await transport.write('ns:k2', 'v2', opts);
    await transport.write('ns:k3', 'v3', opts);
    await transport.write('ns:k4', 'v4', opts);
    localStorage.setItem('unrelated:key', JSON.stringify('keep-me'));

    const originalSetItem = Storage.prototype.setItem;
    let remainingFailures = 2;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === 'ns:k5' && remainingFailures > 0) {
        remainingFailures--;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return originalSetItem.call(this, key, value);
    });

    await transport.write('ns:k5', 'v5', opts);

    // k1 preserved, k2 and k3 evicted in FIFO order, k4 and unrelated kept
    expect(localStorage.getItem('ns:k1')).not.toBeNull();
    expect(localStorage.getItem('ns:k2')).toBeNull();
    expect(localStorage.getItem('ns:k3')).toBeNull();
    expect(localStorage.getItem('ns:k4')).not.toBeNull();
    expect(localStorage.getItem('unrelated:key')).not.toBeNull();
    expect(await transport.read('ns:k5', opts)).toBe('v5');
    expect(evicted).toEqual([
      { key: 'k2', reason: 'fifo', storageType: 'local', prefix: 'ns' },
      { key: 'k3', reason: 'fifo', storageType: 'local', prefix: 'ns' },
    ]);
  });

  it('evicts least-recently-used keys with lru strategy after reads promote older entries', async () => {
    const evicted: StorageEvictionEvent[] = [];

    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withWebStorage(),
          withQuotaEviction({
            strategy: 'lru',
            maxEvictions: 2,
            onEvict: (event) => evicted.push(event),
          }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);
    const opts = { storageType: 'local' as const, prefix: 'cache' };

    await transport.write('cache:a', 'val-a', opts);
    await transport.write('cache:b', 'val-b', opts);
    await transport.write('cache:c', 'val-c', opts);

    // Reading 'a' makes it most-recently-used; 'b' becomes least-recently-used
    expect(await transport.read('cache:a', opts)).toBe('val-a');

    const originalSetItem = Storage.prototype.setItem;
    let failedOnce = false;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === 'cache:d' && !failedOnce) {
        failedOnce = true;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return originalSetItem.call(this, key, value);
    });

    await transport.write('cache:d', 'val-d', opts);

    expect(localStorage.getItem('cache:b')).toBeNull();
    expect(localStorage.getItem('cache:a')).not.toBeNull();
    expect(localStorage.getItem('cache:c')).not.toBeNull();
    expect(await transport.read('cache:d', opts)).toBe('val-d');
    expect(evicted).toEqual([{ key: 'b', reason: 'lru', storageType: 'local', prefix: 'cache' }]);
  });

  it('recovers from QuotaExceededError during writeMany()', async () => {
    const evicted: StorageEvictionEvent[] = [];

    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withWebStorage(),
          withQuotaEviction({
            strategy: 'expired-only',
            onEvict: (event) => evicted.push(event),
          }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);
    const opts = { storageType: 'local' as const, prefix: 'batch' };

    await transport.write('batch:stale', makeExpiredEnvelope('old'), opts);

    const originalSetItem = Storage.prototype.setItem;
    let shouldFail = true;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (shouldFail && key === 'batch:item-1') {
        shouldFail = false;
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return originalSetItem.call(this, key, value);
    });

    await transport.writeMany(
      [
        ['batch:item-1', { n: 1 }],
        ['batch:item-2', { n: 2 }],
      ],
      opts,
    );

    expect(localStorage.getItem('batch:stale')).toBeNull();
    expect(await transport.read('batch:item-1', opts)).toEqual({ n: 1 });
    expect(await transport.read('batch:item-2', opts)).toEqual({ n: 2 });
    expect(evicted).toHaveLength(1);
    expect(evicted[0].key).toBe('stale');
  });

  it('rethrows QuotaExceededError and rolls back storageResource optimistic state when eviction cannot free space', async () => {
    const evicted: StorageEvictionEvent[] = [];

    TestBed.configureTestingModule({
      providers: [
        provideStorage(
          withWebStorage(),
          withQuotaEviction({
            strategy: 'fifo',
            maxEvictions: 1,
            onEvict: (event) => evicted.push(event),
          }),
        ),
      ],
    });

    const transport = TestBed.inject(STORAGE_TRANSPORT);
    await transport.write('draft-old', 'old-data', { storageType: 'local' });
    await transport.write('draft-cur', 'initial', { storageType: 'local' });

    const res = TestBed.runInInjectionContext(() =>
      storageResource<string>({
        key: 'draft-cur',
        defaultValue: 'initial',
        storageType: 'local',
      }),
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(res.value()).toBe('initial');

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    });

    await expect(res.set('too-large-payload')).rejects.toThrow(/QuotaExceededError/i);
    // Respects maxEvictions: 1, never loops infinitely, and rolls back optimistic value
    expect(evicted).toHaveLength(1);
    expect(res.value()).toBe('initial');
    expect(res.error()?.name).toBe('QuotaExceededError');
  });
});
