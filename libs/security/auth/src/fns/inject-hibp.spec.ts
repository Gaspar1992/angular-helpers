import '@angular/compiler';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebCryptoService } from '@angular-helpers/security/crypto';
import { injectHibp } from './inject-hibp';
import { HibpService } from '../services/hibp.service';

describe('injectHibp', () => {
  let originalFetch: typeof globalThis.fetch;
  let mockWebCrypto: {
    hash: ReturnType<typeof vi.fn>;
    isSupported: ReturnType<typeof vi.fn>;
  };
  let trackedInjectors: EnvironmentInjector[] = [];

  const createChildInjector = (
    providers: Parameters<typeof createEnvironmentInjector>[0] = [],
  ): EnvironmentInjector => {
    const child = createEnvironmentInjector(providers, TestBed.inject(EnvironmentInjector));
    trackedInjectors.push(child);
    return child;
  };

  beforeEach(() => {
    trackedInjectors = [];
    originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn();

    mockWebCrypto = {
      hash: vi.fn().mockImplementation(async (password: string) => {
        // Produce distinct 5-char prefixes for distinct passwords
        const index = Number(password.replace(/\D+/g, '')) || 0;
        const prefix = index.toString(16).toUpperCase().padStart(5, '0');
        return `${prefix}1E4C9B93F3F0682250B6CF8331B7EE68FD8`;
      }),
      isSupported: vi.fn().mockReturnValue(true),
    };

    TestBed.configureTestingModule({
      providers: [
        HibpService,
        { provide: WebCryptoService, useValue: mockWebCrypto },
        { provide: PLATFORM_ID, useValue: 'browser' },
      ],
    });
  });

  afterEach(() => {
    for (const injector of trackedInjectors) {
      if (!injector.destroyed) {
        injector.destroy();
      }
    }
    trackedInjectors = [];
    globalThis.fetch = originalFetch;
    TestBed.resetTestingModule();
  });

  it('aborts 19 previous AbortSignal instances and completes 1 network request across 20 rapid check() calls', async () => {
    const service = TestBed.inject(HibpService);
    const receivedSignals: AbortSignal[] = [];
    let completedFetches = 0;

    const spy = vi.spyOn(service, 'isPasswordLeaked');

    (globalThis.fetch as any).mockImplementation((_url: string, init?: RequestInit) => {
      return new Promise((resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        const timer = setTimeout(() => {
          completedFetches++;
          resolve({
            ok: true,
            status: 200,
            text: () => Promise.resolve('1E4C9B93F3F0682250B6CF8331B7EE68FD8:99'),
          });
        }, 25);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    });

    const childInjector = createChildInjector();
    const hibp = injectHibp({ injector: childInjector });

    const promises: Promise<unknown>[] = [];
    for (let i = 1; i <= 20; i++) {
      promises.push(hibp.check(`password-${i}`));
    }

    for (const call of spy.mock.calls) {
      const sig = call[1]?.signal;
      expect(sig).toBeInstanceOf(AbortSignal);
      if (sig) {
        receivedSignals.push(sig);
      }
    }

    expect(receivedSignals).toHaveLength(20);
    for (let i = 0; i < 19; i++) {
      expect(receivedSignals[i].aborted).toBe(true);
    }
    expect(receivedSignals[19].aborted).toBe(false);

    await Promise.all(promises);

    expect(completedFetches).toBe(1);
    expect(hibp.loading()).toBe(false);
    expect(hibp.result()).toEqual({ leaked: true, count: 99 });
  });

  it('aborts an in-flight fetch when reset() is called', async () => {
    let fetchSignal: AbortSignal | undefined;
    (globalThis.fetch as any).mockImplementation((_url: string, init?: RequestInit) => {
      fetchSignal = init?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });

    const childInjector = createChildInjector();
    const hibp = injectHibp({ injector: childInjector });

    const pending = hibp.check('password-1');
    await vi.waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });
    expect(hibp.loading()).toBe(true);
    expect(fetchSignal?.aborted).toBe(false);

    hibp.reset();
    expect(fetchSignal?.aborted).toBe(true);
    expect(hibp.loading()).toBe(false);
    expect(hibp.result()).toBeNull();

    await pending;
    expect(hibp.result()).toBeNull();
    expect(hibp.loading()).toBe(false);
  });

  it('aborts an in-flight fetch when the injection context is destroyed', async () => {
    let fetchSignal: AbortSignal | undefined;
    (globalThis.fetch as any).mockImplementation((_url: string, init?: RequestInit) => {
      fetchSignal = init?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });

    const childInjector = createChildInjector();
    const hibp = injectHibp({ injector: childInjector });

    const pending = hibp.check('password-1');
    await vi.waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });
    expect(fetchSignal?.aborted).toBe(false);

    childInjector.destroy();
    expect(fetchSignal?.aborted).toBe(true);

    await pending;
  });

  it('returns unsupported when environment is not supported', async () => {
    mockWebCrypto.isSupported.mockReturnValue(false);
    const childInjector = createChildInjector();
    const hibp = injectHibp({ injector: childInjector });

    expect(hibp.isSupported()).toBe(false);
    const res = await hibp.check('password-1');
    expect(res).toEqual({ leaked: false, count: 0, error: 'unsupported' });
    expect(hibp.result()).toEqual({ leaked: false, count: 0, error: 'unsupported' });
    expect(hibp.loading()).toBe(false);
  });
});
