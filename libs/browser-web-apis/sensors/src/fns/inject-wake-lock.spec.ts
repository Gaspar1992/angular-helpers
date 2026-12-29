import { TestBed } from '@angular/core/testing';
import {
  DOCUMENT,
  PLATFORM_ID,
  EnvironmentInjector,
  createEnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { NAVIGATOR } from '@angular-helpers/core';
import { injectWakeLock, type WakeLockRef } from './inject-wake-lock';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

interface MockSentinel {
  released: boolean;
  type: 'screen';
  release: ReturnType<typeof vi.fn>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  dispatchRelease: () => void;
}

function createMockSentinel(): MockSentinel {
  const listeners = new Set<() => void>();
  const sentinel: MockSentinel = {
    released: false,
    type: 'screen',
    release: vi.fn().mockImplementation(async () => {
      sentinel.released = true;
    }),
    addEventListener: vi.fn((event: string, handler: () => void) => {
      if (event === 'release') listeners.add(handler);
    }),
    removeEventListener: vi.fn((event: string, handler: () => void) => {
      if (event === 'release') listeners.delete(handler);
    }),
    dispatchRelease: () => {
      sentinel.released = true;
      for (const handler of listeners) {
        handler();
      }
    },
  };
  return sentinel;
}

function createMockDocument(initialVisibility: DocumentVisibilityState = 'visible') {
  const listeners = new Set<() => void>();
  return {
    defaultView: globalThis,
    querySelectorAll: () => [],
    visibilityState: initialVisibility,
    addEventListener: vi.fn((event: string, handler: () => void) => {
      if (event === 'visibilitychange') listeners.add(handler);
    }),
    removeEventListener: vi.fn((event: string, handler: () => void) => {
      if (event === 'visibilitychange') listeners.delete(handler);
    }),
    dispatchVisibilityChange(nextState: DocumentVisibilityState) {
      this.visibilityState = nextState;
      for (const handler of listeners) {
        handler();
      }
    },
    listenerCount() {
      return listeners.size;
    },
  };
}

describe('injectWakeLock', () => {
  let originalNavigator: unknown;

  beforeEach(() => {
    originalNavigator = globalThis.navigator;
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      writable: true,
      configurable: true,
    });
  });

  it('should throw an error when called outside an injection context', () => {
    expect(() => injectWakeLock()).toThrow(/injectWakeLock/);
  });

  it('should report isSupported as false when on server platform', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();
      expect(wakeLockRef.isSupported()).toBe(false);
    });
  });

  it('should report isSupported as false when wakeLock is not in navigator', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      writable: true,
      configurable: true,
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();
      await new Promise((resolve) => queueMicrotask(resolve));
      expect(wakeLockRef.isSupported()).toBe(false);
    });
  });

  it('should request and release wake lock successfully in browser', async () => {
    const releaseSpy = vi.fn().mockResolvedValue(undefined);
    const mockSentinel = {
      released: false,
      type: 'screen',
      release: releaseSpy,
      addEventListener: vi.fn((_event, handler) => {
        mockSentinel._handler = handler;
      }),
      removeEventListener: vi.fn(),
      _handler: null as unknown,
    };

    const requestSpy = vi.fn().mockResolvedValue(mockSentinel);

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        wakeLock: {
          request: requestSpy,
        },
      },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      await new Promise((resolve) => queueMicrotask(resolve));
      expect(wakeLockRef.isSupported()).toBe(true);
      expect(wakeLockRef.active()).toBe(false);

      const success = await wakeLockRef.request();
      expect(success).toBe(true);
      expect(requestSpy).toHaveBeenCalledWith('screen');
      expect(wakeLockRef.active()).toBe(true);

      await wakeLockRef.release();
      expect(releaseSpy).toHaveBeenCalled();
      expect(wakeLockRef.active()).toBe(false);
    });
  });

  it('should handle request rejection and set error signal', async () => {
    const requestSpy = vi.fn().mockRejectedValue(new Error('Permission Denied'));

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        wakeLock: {
          request: requestSpy,
        },
      },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();
      await new Promise((resolve) => queueMicrotask(resolve));

      const success = await wakeLockRef.request();
      expect(success).toBe(false);
      expect(wakeLockRef.active()).toBe(false);
      expect(wakeLockRef.error()).toBe('Permission Denied');
    });
  });

  it('should release wake lock on DestroyRef onDestroy', async () => {
    const releaseSpy = vi.fn().mockResolvedValue(undefined);
    const mockSentinel = {
      released: false,
      type: 'screen',
      release: releaseSpy,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        wakeLock: {
          request: vi.fn().mockResolvedValue(mockSentinel),
        },
      },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let wakeLockRef!: WakeLockRef;

    runInInjectionContext(childInjector, () => {
      wakeLockRef = injectWakeLock();
    });

    await new Promise((resolve) => queueMicrotask(resolve));
    await wakeLockRef.request();
    expect(wakeLockRef.active()).toBe(true);

    childInjector.destroy();
    expect(releaseSpy).toHaveBeenCalled();
  });

  it('should re-acquire wake lock on visibilitychange after system release', async () => {
    const sentinel1 = createMockSentinel();
    const sentinel2 = createMockSentinel();
    const requestSpy = vi.fn().mockResolvedValueOnce(sentinel1).mockResolvedValueOnce(sentinel2);
    const mockDoc = createMockDocument('visible');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      expect(await wakeLockRef.request()).toBe(true);
      expect(wakeLockRef.active()).toBe(true);
      expect(requestSpy).toHaveBeenCalledTimes(1);

      // Simulate browser releasing the sentinel when tab becomes hidden
      mockDoc.dispatchVisibilityChange('hidden');
      sentinel1.dispatchRelease();
      expect(wakeLockRef.active()).toBe(false);

      // Simulate returning to the tab
      mockDoc.dispatchVisibilityChange('visible');
      await new Promise((resolve) => queueMicrotask(resolve));

      expect(requestSpy).toHaveBeenCalledTimes(2);
      expect(wakeLockRef.active()).toBe(true);
    });
  });

  it('should not re-acquire wake lock on visibilitychange after explicit release', async () => {
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockResolvedValue(sentinel);
    const mockDoc = createMockDocument('visible');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      await wakeLockRef.request();
      expect(wakeLockRef.active()).toBe(true);

      await wakeLockRef.release();
      expect(wakeLockRef.active()).toBe(false);

      mockDoc.dispatchVisibilityChange('hidden');
      mockDoc.dispatchVisibilityChange('visible');
      await new Promise((resolve) => queueMicrotask(resolve));

      expect(requestSpy).toHaveBeenCalledTimes(1);
      expect(wakeLockRef.active()).toBe(false);
    });
  });

  it('should queue request while hidden and acquire when document becomes visible', async () => {
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockResolvedValue(sentinel);
    const mockDoc = createMockDocument('hidden');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      const acquired = await wakeLockRef.request();
      expect(acquired).toBe(false);
      expect(requestSpy).not.toHaveBeenCalled();
      expect(wakeLockRef.active()).toBe(false);

      mockDoc.dispatchVisibilityChange('visible');
      await new Promise((resolve) => queueMicrotask(resolve));

      expect(requestSpy).toHaveBeenCalledTimes(1);
      expect(wakeLockRef.active()).toBe(true);
    });
  });

  it('should cancel a queued hidden-tab request when release is called before becoming visible', async () => {
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockResolvedValue(sentinel);
    const mockDoc = createMockDocument('hidden');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      await wakeLockRef.request();
      expect(requestSpy).not.toHaveBeenCalled();

      await wakeLockRef.release();

      mockDoc.dispatchVisibilityChange('visible');
      await new Promise((resolve) => queueMicrotask(resolve));

      expect(requestSpy).not.toHaveBeenCalled();
      expect(wakeLockRef.active()).toBe(false);
    });
  });

  it('should remove visibilitychange listener on DestroyRef onDestroy', async () => {
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockResolvedValue(sentinel);
    const mockDoc = createMockDocument('visible');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let wakeLockRef!: WakeLockRef;

    runInInjectionContext(childInjector, () => {
      wakeLockRef = injectWakeLock();
    });

    expect(mockDoc.listenerCount()).toBe(1);

    await wakeLockRef.request();
    sentinel.dispatchRelease();
    childInjector.destroy();

    expect(mockDoc.removeEventListener).toHaveBeenCalledWith(
      'visibilitychange',
      expect.any(Function),
    );
    expect(mockDoc.listenerCount()).toBe(0);

    mockDoc.dispatchVisibilityChange('visible');
    await new Promise((resolve) => queueMicrotask(resolve));
    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  it('should immediately release sentinel if injector is destroyed while request is pending', async () => {
    let resolveRequest!: (sentinel: MockSentinel) => void;
    const pendingPromise = new Promise<MockSentinel>((resolve) => {
      resolveRequest = resolve;
    });
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockReturnValue(pendingPromise);
    const mockDoc = createMockDocument('visible');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let wakeLockRef!: WakeLockRef;

    runInInjectionContext(childInjector, () => {
      wakeLockRef = injectWakeLock();
    });

    const reqPromise = wakeLockRef.request();
    childInjector.destroy();

    resolveRequest(sentinel);
    const result = await reqPromise;

    expect(result).toBe(false);
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(wakeLockRef.active()).toBe(false);
  });

  it('should immediately release sentinel if release() is called while request is pending', async () => {
    let resolveRequest!: (sentinel: MockSentinel) => void;
    const pendingPromise = new Promise<MockSentinel>((resolve) => {
      resolveRequest = resolve;
    });
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockReturnValue(pendingPromise);
    const mockDoc = createMockDocument('visible');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      const reqPromise = wakeLockRef.request();
      await wakeLockRef.release();

      resolveRequest(sentinel);
      const result = await reqPromise;

      expect(result).toBe(false);
      expect(sentinel.release).toHaveBeenCalledTimes(1);
      expect(wakeLockRef.active()).toBe(false);
    });
  });

  it('should deduplicate concurrent in-flight request() calls', async () => {
    let resolveRequest!: (sentinel: MockSentinel) => void;
    const pendingPromise = new Promise<MockSentinel>((resolve) => {
      resolveRequest = resolve;
    });
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockReturnValue(pendingPromise);
    const mockDoc = createMockDocument('visible');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      const p1 = wakeLockRef.request();
      const p2 = wakeLockRef.request();
      // Rapid visibilitychange while request is already in flight
      mockDoc.dispatchVisibilityChange('visible');

      resolveRequest(sentinel);
      const [r1, r2] = await Promise.all([p1, p2]);

      expect(r1).toBe(true);
      expect(r2).toBe(true);
      expect(requestSpy).toHaveBeenCalledTimes(1);
      expect(wakeLockRef.active()).toBe(true);
    });
  });

  it('should store error signal when visibilitychange re-acquisition is rejected', async () => {
    const sentinel = createMockSentinel();
    const requestSpy = vi
      .fn()
      .mockResolvedValueOnce(sentinel)
      .mockRejectedValueOnce(new Error('Focus permission denied'));
    const mockDoc = createMockDocument('visible');

    Object.defineProperty(globalThis, 'navigator', {
      value: { wakeLock: { request: requestSpy } },
      writable: true,
      configurable: true,
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: DOCUMENT, useValue: mockDoc },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const wakeLockRef = injectWakeLock();

      expect(await wakeLockRef.request()).toBe(true);
      sentinel.dispatchRelease();
      expect(wakeLockRef.active()).toBe(false);

      mockDoc.dispatchVisibilityChange('visible');
      await new Promise((resolve) => queueMicrotask(resolve));

      expect(requestSpy).toHaveBeenCalledTimes(2);
      expect(wakeLockRef.active()).toBe(false);
      expect(wakeLockRef.error()).toBe('Focus permission denied');
    });
  });

  it('should work without throwing when DOCUMENT token is missing in a custom injector', async () => {
    const sentinel = createMockSentinel();
    const requestSpy = vi.fn().mockResolvedValue(sentinel);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector(
      [
        { provide: DOCUMENT, useValue: null },
        { provide: NAVIGATOR, useValue: { wakeLock: { request: requestSpy } } },
      ],
      parentInjector,
    );

    let wakeLockRef!: WakeLockRef;
    runInInjectionContext(childInjector, () => {
      wakeLockRef = injectWakeLock();
    });

    expect(await wakeLockRef.request()).toBe(true);
    expect(wakeLockRef.active()).toBe(true);
    await wakeLockRef.release();
    expect(wakeLockRef.active()).toBe(false);
    childInjector.destroy();
  });
});
