import { DestroyRef, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { AiAvailability, AiProvider, AiSession } from '../models/ai.types';
import { createMockAiSession, type MockAiSession } from '@angular-helpers/ai/testing';
import {
  AI_BUILT_IN_PROVIDER,
  AI_FALLBACK_PROVIDER,
  AI_SSR_SUPPORT,
  provideAi,
  withFallbackProvider,
  withProvider,
  withRoutingPolicy,
  withSsrSupport,
} from '../providers/ai.providers';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import {
  createAiSessionController,
  createAiSessionControllerFromDeps,
} from './ai-session-controller';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('createAiSessionController', () => {
  it.each([2, 4, 8])(
    'deduplicates passive probe and %i concurrent ensureSession() calls into 1 probe, 1 session, and 0 leaks',
    async (concurrency) => {
      const availabilityGate = createDeferred<AiAvailability>();
      const sessionGate = createDeferred<AiSession>();
      const createdSessions: MockAiSession[] = [];

      const provider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn(() => availabilityGate.promise),
        createSession: vi.fn(async () => {
          const session = createMockAiSession();
          createdSessions.push(session);
          await sessionGate.promise;
          return session;
        }),
      };

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const controller = TestBed.runInInjectionContext(() =>
        createAiSessionController('testCaller', {}),
      );

      // Start K concurrent cold-start ensureSession() calls while passive resolveProvider() is in flight
      const calls = Array.from({ length: concurrency }, () => controller.ensureSession());

      availabilityGate.resolve('available');
      // Wait for createSession to be invoked after availability resolves
      await Promise.resolve();
      await Promise.resolve();

      sessionGate.resolve(createdSessions[0]);
      const sessions = await Promise.all(calls);

      expect(provider.availability).toHaveBeenCalledTimes(1);
      expect(provider.createSession).toHaveBeenCalledTimes(1);
      expect(createdSessions).toHaveLength(1);
      for (const s of sessions) {
        expect(s).toBe(createdSessions[0]);
      }
      expect(controller.availability()).toBe('available');
      expect(controller.providerKind()).toBe('fallback');

      controller.destroy();
      const leaked = createdSessions.filter((s) => !s.destroyed);
      expect(leaked).toHaveLength(0);
      expect(createdSessions[0].destroyCount).toBe(1);
    },
  );

  it('guards post-await signal updates when destroy() is called during resolveProvider()', async () => {
    const builtInGate = createDeferred<AiAvailability>();
    const builtIn: AiProvider = {
      kind: 'built-in',
      availability: vi.fn(() => builtInGate.promise),
      createSession: vi.fn(),
    };
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtIn },
        { provide: AI_FALLBACK_PROVIDER, useValue: fallback },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('testCaller', {}),
    );

    controller.destroy();
    builtInGate.resolve('unavailable');
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.availability()).toBe('unavailable');
    expect(controller.providerKind()).toBe('none');
    expect(fallback.availability).not.toHaveBeenCalled();
  });

  it('destroys late session, ignores stale progress, and preserves newer creation across resetSession()', async () => {
    const firstSessionGate = createDeferred<void>();
    const secondSessionGate = createDeferred<void>();
    const createdSessions: MockAiSession[] = [];
    const progressCallbacks: Array<(percent: number) => void> = [];

    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession: vi.fn(async (_opts, onProgress) => {
        const idx = createdSessions.length;
        const session = createMockAiSession();
        createdSessions.push(session);
        if (onProgress) {
          progressCallbacks.push(onProgress);
        }
        if (idx === 0) {
          await firstSessionGate.promise;
        } else {
          await secondSessionGate.promise;
        }
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('myCaller', {}),
    );

    const firstCall = controller.ensureSession();
    // Flush availability microtasks so first createSession is in flight
    await Promise.resolve();
    await Promise.resolve();
    expect(provider.createSession).toHaveBeenCalledTimes(1);

    // Reset mid-flight, then immediately start a second creation before the first resolves
    controller.resetSession();
    const secondCallA = controller.ensureSession();
    const secondCallB = controller.ensureSession();

    await Promise.resolve();
    await Promise.resolve();
    expect(provider.createSession).toHaveBeenCalledTimes(2);

    // Late progress callback from stale creation #1 must be ignored
    progressCallbacks[0]?.(42);
    expect(controller.downloadProgress()).toBeNull();

    // Resolving stale creation #1 must destroy session #1, reject firstCall with callerName,
    // and NOT clear pendingSession for creation #2
    firstSessionGate.resolve();
    await expect(firstCall).rejects.toThrow(/myCaller/);
    expect(createdSessions[0].destroyed).toBe(true);
    expect(createdSessions[0].destroyCount).toBe(1);

    // Concurrent caller joining while creation #2 is still in flight must reuse creation #2
    const secondCallC = controller.ensureSession();
    expect(provider.createSession).toHaveBeenCalledTimes(2);

    // Progress callback from active creation #2 updates signals
    progressCallbacks[1]?.(80);
    expect(controller.downloadProgress()).toBe(80);
    expect(controller.availability()).toBe('downloading');

    secondSessionGate.resolve();
    const [sA, sB, sC] = await Promise.all([secondCallA, secondCallB, secondCallC]);
    expect(sA).toBe(createdSessions[1]);
    expect(sB).toBe(createdSessions[1]);
    expect(sC).toBe(createdSessions[1]);
    expect(controller.availability()).toBe('available');

    controller.destroy();
    expect(createdSessions.filter((s) => !s.destroyed)).toHaveLength(0);
  });

  it('destroys late session and ignores stale progress when destroy() is called mid-flight', async () => {
    const sessionGate = createDeferred<void>();
    const createdSessions: MockAiSession[] = [];
    let capturedProgress: ((percent: number) => void) | undefined;

    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession: vi.fn(async (_opts, onProgress) => {
        capturedProgress = onProgress;
        const session = createMockAiSession();
        createdSessions.push(session);
        await sessionGate.promise;
        return session;
      }),
    };

    const onDestroySpy = vi.fn();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('destroyCaller', {}, onDestroySpy),
    );

    const pending = controller.ensureSession();
    await Promise.resolve();
    await Promise.resolve();
    expect(provider.createSession).toHaveBeenCalledTimes(1);

    controller.destroy();
    expect(controller.isDestroyed()).toBe(true);
    expect(onDestroySpy).toHaveBeenCalledTimes(1);

    capturedProgress?.(75);
    expect(controller.downloadProgress()).toBeNull();

    sessionGate.resolve();
    await expect(pending).rejects.toThrow(/destroyCaller/);
    expect(createdSessions[0].destroyed).toBe(true);
  });

  it('aborts before createSession when resetSession() or destroy() happens while resolveProvider() is pending', async () => {
    const availabilityGate = createDeferred<AiAvailability>();
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(() => availabilityGate.promise),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('earlyResetCaller', {}),
    );

    const pending = controller.ensureSession();
    controller.resetSession();
    availabilityGate.resolve('available');

    await expect(pending).rejects.toThrow(/earlyResetCaller/);
    expect(provider.createSession).not.toHaveBeenCalled();
  });

  it('recovers cleanly after transient availability() and createSession() failures', async () => {
    let availabilityAttempts = 0;
    let createAttempts = 0;
    const session = createMockAiSession();

    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(async () => {
        availabilityAttempts += 1;
        if (availabilityAttempts === 1) {
          throw new Error('Transient probe error');
        }
        return 'available';
      }),
      createSession: vi.fn(async () => {
        createAttempts += 1;
        if (createAttempts === 1) {
          throw new Error('Transient create error');
        }
        return session;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('retryCaller', {}),
    );

    // First attempt fails during availability probe
    await expect(controller.ensureSession()).rejects.toThrow(/Transient probe error/);

    // Second attempt succeeds probe, fails during createSession
    await expect(controller.ensureSession()).rejects.toThrow(/Transient create error/);

    // Third attempt succeeds cleanly
    const resolved = await controller.ensureSession();
    expect(resolved).toBe(session);
    expect(provider.availability).toHaveBeenCalledTimes(2);
    expect(provider.createSession).toHaveBeenCalledTimes(2);

    controller.destroy();
    expect(session.destroyed).toBe(true);
  });

  it('stays unavailable during SSR and resolves registered tools in browser', async () => {
    const session = createMockAiSession();
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(session),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(withFallbackProvider(() => provider)),
      ],
    });

    const ssrController = TestBed.runInInjectionContext(() =>
      createAiSessionController('ssrCaller', {}),
    );
    expect(ssrController.availability()).toBe('unavailable');
    expect(ssrController.providerKind()).toBe('none');
    await expect(ssrController.ensureSession()).rejects.toThrow(/No AI provider/);
    expect(provider.availability).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider)), AiToolRegistry],
    });

    const browserController = TestBed.runInInjectionContext(() =>
      createAiSessionController('toolsCaller', { tools: 'registered' }),
    );
    const created = await browserController.ensureSession();
    expect(created).toBe(session);
    expect(provider.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ tools: [] }),
      expect.any(Function),
    );
  });

  it('prefers built-in provider when available and handles unavailable providers cleanly', async () => {
    const builtInSession = createMockAiSession();
    const builtIn: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(builtInSession),
    };
    const fallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtIn },
        { provide: AI_FALLBACK_PROVIDER, useValue: fallback },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('builtInCaller', {}),
    );
    const session = await controller.ensureSession();
    expect(session).toBe(builtInSession);
    expect(controller.providerKind()).toBe('built-in');
    expect(fallback.availability).not.toHaveBeenCalled();

    // Calling destroy() twice is a safe no-op
    controller.destroy();
    controller.destroy();
    expect(builtInSession.destroyCount).toBe(1);

    // No providers configured at all
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const emptyController = TestBed.runInInjectionContext(() =>
      createAiSessionController('emptyCaller', {}),
    );
    await expect(emptyController.ensureSession()).rejects.toThrow(/No AI provider/);
    expect(emptyController.availability()).toBe('unavailable');
    expect(emptyController.providerKind()).toBe('none');
    expect(emptyController.activeProviderId()).toBeNull();
  });

  it('supports multi-provider registration with routing policies: built-in-first, ready-first, fallback-first, and explicit ID list', async () => {
    const builtInSession = createMockAiSession();
    const fastCloudSession = createMockAiSession();
    const smartCloudSession = createMockAiSession();

    const makeProvider = (
      kind: 'built-in' | 'fallback',
      status: AiAvailability,
      session: AiSession,
    ): AiProvider => ({
      kind,
      availability: vi.fn().mockResolvedValue(status),
      createSession: vi.fn().mockResolvedValue(session),
    });

    // 1. built-in-first (default): selects downloadable built-in over available cloud
    const builtInDownloadable = makeProvider('built-in', 'downloadable', builtInSession);
    const cloudAvailable = makeProvider('fallback', 'available', fastCloudSession);
    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtInDownloadable },
        provideAi(withProvider('cloud-fast', () => cloudAvailable)),
      ],
    });
    const defaultCtrl = TestBed.runInInjectionContext(() =>
      createAiSessionController('defaultPolicy', {}),
    );
    await defaultCtrl.ensureSession();
    expect(defaultCtrl.providerKind()).toBe('built-in');
    expect(defaultCtrl.activeProviderId()).toBe('built-in');
    expect(cloudAvailable.availability).not.toHaveBeenCalled();

    // 2. ready-first: skips downloadable built-in and selects available cloud
    TestBed.resetTestingModule();
    const builtInDownloadable2 = makeProvider('built-in', 'downloadable', builtInSession);
    const cloudAvailable2 = makeProvider('fallback', 'available', fastCloudSession);
    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtInDownloadable2 },
        provideAi(
          withProvider('cloud-fast', () => cloudAvailable2),
          withRoutingPolicy('ready-first'),
        ),
      ],
    });
    const readyCtrl = TestBed.runInInjectionContext(() =>
      createAiSessionController('readyPolicy', {}),
    );
    const readySession = await readyCtrl.ensureSession();
    expect(readySession).toBe(fastCloudSession);
    expect(readyCtrl.providerKind()).toBe('fallback');
    expect(readyCtrl.activeProviderId()).toBe('cloud-fast');

    // 3. ready-first when none are 'available': prefers 'downloading' over 'downloadable'
    TestBed.resetTestingModule();
    const builtInDownloadable3 = makeProvider('built-in', 'downloadable', builtInSession);
    const cloudDownloading = makeProvider('fallback', 'downloading', fastCloudSession);
    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtInDownloadable3 },
        provideAi(
          withProvider('cloud-fast', () => cloudDownloading),
          withRoutingPolicy('ready-first'),
        ),
      ],
    });
    const downloadingCtrl = TestBed.runInInjectionContext(() =>
      createAiSessionController('downloadingPolicy', {}),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(downloadingCtrl.availability()).toBe('downloading');
    expect(downloadingCtrl.activeProviderId()).toBe('cloud-fast');

    // 4. fallback-first: selects available fallback even when built-in is available
    TestBed.resetTestingModule();
    const builtInAvailable = makeProvider('built-in', 'available', builtInSession);
    const cloudAvailable4 = makeProvider('fallback', 'available', fastCloudSession);
    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtInAvailable },
        provideAi(
          withProvider('cloud-fast', () => cloudAvailable4),
          withRoutingPolicy('fallback-first'),
        ),
      ],
    });
    const fallbackFirstCtrl = TestBed.runInInjectionContext(() =>
      createAiSessionController('fallbackFirstPolicy', {}),
    );
    const ffSession = await fallbackFirstCtrl.ensureSession();
    expect(ffSession).toBe(fastCloudSession);
    expect(fallbackFirstCtrl.providerKind()).toBe('fallback');
    expect(fallbackFirstCtrl.activeProviderId()).toBe('cloud-fast');
    expect(builtInAvailable.availability).not.toHaveBeenCalled();

    // 5. Explicit ordered list of provider IDs (skips unknown and duplicates)
    TestBed.resetTestingModule();
    const fastProvider = makeProvider('fallback', 'available', fastCloudSession);
    const smartProvider = makeProvider('fallback', 'available', smartCloudSession);
    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withProvider('cloud-fast', () => fastProvider),
          withProvider('cloud-smart', () => smartProvider),
          withRoutingPolicy(['missing-id', 'cloud-smart', 'cloud-smart', 'cloud-fast']),
        ),
      ],
    });
    const explicitCtrl = TestBed.runInInjectionContext(() =>
      createAiSessionController('explicitList', {}),
    );
    const explicitSession = await explicitCtrl.ensureSession();
    expect(explicitSession).toBe(smartCloudSession);
    expect(explicitCtrl.activeProviderId()).toBe('cloud-smart');
    expect(fastProvider.availability).not.toHaveBeenCalled();
  });

  it('forwards model to availability() and createSession() and honors per-handle provider pinning', async () => {
    const cloudSession = createMockAiSession();
    const builtInProvider: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(createMockAiSession()),
    };
    const cloudProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(cloudSession),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtInProvider },
        provideAi(withProvider('cloud', () => cloudProvider)),
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('pinnedCaller', {
        provider: 'cloud',
        model: 'gpt-4o-mini',
      }),
    );

    const session = await controller.ensureSession();
    expect(session).toBe(cloudSession);
    expect(controller.activeProviderId()).toBe('cloud');
    expect(builtInProvider.availability).not.toHaveBeenCalled();
    expect(cloudProvider.availability).toHaveBeenCalledWith({ model: 'gpt-4o-mini' });
    expect(cloudProvider.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'cloud',
        model: 'gpt-4o-mini',
      }),
      expect.any(Function),
    );

    // Unknown pinned provider stays unavailable and does not fall back
    const missingCtrl = TestBed.runInInjectionContext(() =>
      createAiSessionController('missingPinned', { provider: 'nonexistent' }),
    );
    await expect(missingCtrl.ensureSession()).rejects.toThrow(/No AI provider/);
    expect(missingCtrl.activeProviderId()).toBeNull();
  });

  it('automatically fails over to the next eligible provider on createSession() error and updates signals', async () => {
    const backupSession = createMockAiSession();
    const builtInProvider: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('downloadable'),
      createSession: vi.fn().mockRejectedValue(new Error('GPU initialization failed')),
    };
    const unavailableCloud: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('unavailable'),
      createSession: vi.fn(),
    };
    const backupCloud: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(backupSession),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtInProvider },
        provideAi(
          withProvider('cloud-down', () => unavailableCloud),
          withProvider('cloud-backup', () => backupCloud),
        ),
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('failoverCaller', {}),
    );

    const session = await controller.ensureSession();
    expect(session).toBe(backupSession);
    expect(builtInProvider.createSession).toHaveBeenCalledTimes(1);
    expect(unavailableCloud.createSession).not.toHaveBeenCalled();
    expect(backupCloud.createSession).toHaveBeenCalledTimes(1);
    expect(controller.providerKind()).toBe('fallback');
    expect(controller.activeProviderId()).toBe('cloud-backup');
    expect(controller.availability()).toBe('available');
  });

  it('does not trigger failover on user-initiated abort or AbortError or after destroy()', async () => {
    const abortError = new DOMException('User cancelled', 'AbortError');
    const primaryProvider: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockRejectedValue(abortError),
    };
    const fallbackProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(createMockAiSession()),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: primaryProvider },
        { provide: AI_FALLBACK_PROVIDER, useValue: fallbackProvider },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('abortNoFailover', {}),
    );

    await expect(controller.ensureSession()).rejects.toThrow(/User cancelled/);
    expect(fallbackProvider.availability).not.toHaveBeenCalled();
    expect(fallbackProvider.createSession).not.toHaveBeenCalled();

    // Also verify no failover when destroyed while primary createSession is pending and then rejects
    TestBed.resetTestingModule();
    const createGate = createDeferred<AiSession>();
    const pendingPrimary: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(() => createGate.promise),
    };
    const unusedFallback: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(createMockAiSession()),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: pendingPrimary },
        { provide: AI_FALLBACK_PROVIDER, useValue: unusedFallback },
      ],
    });

    const ctrl2 = TestBed.runInInjectionContext(() =>
      createAiSessionController('destroyNoFailover', {}),
    );
    const pending = ctrl2.ensureSession();
    await Promise.resolve();
    await Promise.resolve();

    ctrl2.destroy();
    createGate.reject(new Error('Primary failed after destroy'));

    await expect(pending).rejects.toThrow(/destroyed/);
    expect(unusedFallback.availability).not.toHaveBeenCalled();
    expect(unusedFallback.createSession).not.toHaveBeenCalled();
  });

  it('clears activeProvider and re-probes availability on resetSession()', async () => {
    let builtInStatus: AiAvailability = 'unavailable';
    const builtInSession = createMockAiSession();
    const fallbackSession = createMockAiSession();

    const builtInProvider: AiProvider = {
      kind: 'built-in',
      availability: vi.fn(async () => builtInStatus),
      createSession: vi.fn().mockResolvedValue(builtInSession),
    };
    const fallbackProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(fallbackSession),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: builtInProvider },
        { provide: AI_FALLBACK_PROVIDER, useValue: fallbackProvider },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('resetReprobeCaller', {}),
    );

    const firstSession = await controller.ensureSession();
    expect(firstSession).toBe(fallbackSession);
    expect(controller.providerKind()).toBe('fallback');
    expect(controller.activeProviderId()).toBe('fallback');

    // Local model finishes downloading and becomes available
    builtInStatus = 'available';
    controller.resetSession();
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.providerKind()).toBe('built-in');
    expect(controller.activeProviderId()).toBe('built-in');
    expect(controller.availability()).toBe('available');

    const secondSession = await controller.ensureSession();
    expect(secondSession).toBe(builtInSession);
  });

  it('acquireIsolatedSession() clones a pristine base session, forwards signal, and destroys late clones on abort or destroy', async () => {
    const cloneDeferred = createDeferred<AiSession>();
    const clone1 = createMockAiSession();
    const clone2 = createMockAiSession();
    const lateClone = createMockAiSession();
    const cloneCalls: Array<{ signal?: AbortSignal } | undefined> = [];

    const baseSession: AiSession = {
      ...createMockAiSession(),
      clone: vi.fn((opts?: { signal?: AbortSignal }) => {
        cloneCalls.push(opts);
        if (cloneCalls.length === 1) {
          return Promise.resolve(clone1);
        }
        if (cloneCalls.length === 2) {
          return Promise.resolve(clone2);
        }
        return cloneDeferred.promise;
      }),
    };

    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockResolvedValue(baseSession),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('isolatedCloneCaller', {}),
    );

    const ac1 = new AbortController();
    const acquired1 = await controller.acquireIsolatedSession(ac1.signal);
    const ac2 = new AbortController();
    const acquired2 = await controller.acquireIsolatedSession(ac2.signal);

    expect(acquired1).toBe(clone1);
    expect(acquired2).toBe(clone2);
    expect(provider.createSession).toHaveBeenCalledTimes(1);
    expect(controller.getActiveSession()).toBe(baseSession);
    expect(cloneCalls[0]).toEqual({ signal: ac1.signal });
    expect(cloneCalls[1]).toEqual({ signal: ac2.signal });

    // Abort while clone() is pending: late clone must be destroyed immediately on resolution.
    const ac3 = new AbortController();
    const pendingClone = controller.acquireIsolatedSession(ac3.signal);
    await Promise.resolve();
    await Promise.resolve();
    ac3.abort();
    cloneDeferred.resolve(lateClone);

    await expect(pendingClone).rejects.toThrow();
    expect(lateClone.destroyed).toBe(true);
    expect(lateClone.destroyCount).toBe(1);

    controller.destroy();
  });

  it('acquireIsolatedSession() detaches a non-cloneable session once and creates fresh sessions on subsequent or concurrent calls', async () => {
    const created: MockAiSession[] = [];
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async () => {
        const s = createMockAiSession();
        // Ensure clone is omitted
        const nonCloneable: AiSession = {
          prompt: s.prompt,
          promptStreaming: s.promptStreaming,
          promptStructured: s.promptStructured,
          destroy: s.destroy,
        };
        created.push(s);
        return nonCloneable;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('nonCloneableCaller', {}),
    );

    // Prepare caches session #1; first acquireIsolatedSession detaches it without extra createSession().
    await controller.ensureSession();
    expect(provider.createSession).toHaveBeenCalledTimes(1);

    const first = await controller.acquireIsolatedSession();
    expect(provider.createSession).toHaveBeenCalledTimes(1);
    expect(controller.getActiveSession()).toBeNull();
    first.destroy();

    // Concurrent calls when activeSession is null must each receive a distinct fresh session.
    const [second, third] = await Promise.all([
      controller.acquireIsolatedSession(),
      controller.acquireIsolatedSession(),
    ]);
    expect(second).not.toBe(third);
    expect(provider.createSession).toHaveBeenCalledTimes(3);
    second.destroy();
    third.destroy();

    expect(created.every((s) => s.destroyed)).toBe(true);
    controller.destroy();
  });

  it('aborts pending creation via abortPendingSession() during probing and destroys late-resolving sessions', async () => {
    const availabilityGate = createDeferred<AiAvailability>();
    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(() => availabilityGate.promise),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('abortProbeCaller', {}),
    );

    const pendingProbe = controller.ensureSession();
    controller.abortPendingSession();
    availabilityGate.resolve('available');

    await expect(pendingProbe).rejects.toMatchObject({ name: 'AbortError' });
    expect(provider.createSession).not.toHaveBeenCalled();

    // Also verify abortPendingSession() while createSession() is in flight destroys the late session
    TestBed.resetTestingModule();
    const sessionGate = createDeferred<void>();
    const lateSession = createMockAiSession();
    const slowProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(async () => {
        await sessionGate.promise;
        return lateSession;
      }),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => slowProvider))],
    });

    const ctrl2 = TestBed.runInInjectionContext(() =>
      createAiSessionController('abortCreateCaller', {}),
    );

    const pendingCreate = ctrl2.ensureSession();
    await Promise.resolve();
    await Promise.resolve();
    expect(slowProvider.createSession).toHaveBeenCalledTimes(1);

    ctrl2.abortPendingSession();
    sessionGate.resolve();

    await expect(pendingCreate).rejects.toMatchObject({ name: 'AbortError' });
    expect(lateSession.destroyed).toBe(true);
    expect(lateSession.destroyCount).toBe(1);
  });

  it('stops failover when aborted or reset during failover probing or failover session creation', async () => {
    const backupProbeGate = createDeferred<AiAvailability>();
    const primaryProvider: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockRejectedValue(new Error('Primary failed')),
    };
    const backupProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn(() => backupProbeGate.promise),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: primaryProvider },
        { provide: AI_FALLBACK_PROVIDER, useValue: backupProvider },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('failoverGuardCaller', {}),
    );

    const pending = controller.ensureSession();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(backupProvider.availability).toHaveBeenCalledTimes(1);

    controller.abortPendingSession();
    backupProbeGate.resolve('available');

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(backupProvider.createSession).not.toHaveBeenCalled();

    // Also verify resetSession() during failover createSession() rejection surfaces reset error
    TestBed.resetTestingModule();
    const failoverCreateStarted = createDeferred<void>();
    const failoverCreateGate = createDeferred<AiSession>();
    const primary2: AiProvider = {
      kind: 'built-in',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn().mockRejectedValue(new Error('Primary 2 failed')),
    };
    const backup2: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(() => {
        failoverCreateStarted.resolve();
        return failoverCreateGate.promise;
      }),
    };
    const thirdProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue('available'),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: primary2 },
        provideAi(
          withProvider('backup-2', () => backup2),
          withProvider('third', () => thirdProvider),
        ),
      ],
    });

    const ctrl2 = TestBed.runInInjectionContext(() =>
      createAiSessionController('failoverResetCaller', {}),
    );

    const pending2 = ctrl2.ensureSession();
    await failoverCreateStarted.promise;
    expect(backup2.createSession).toHaveBeenCalledTimes(1);

    ctrl2.resetSession();
    failoverCreateGate.reject(new Error('Backup 2 failed after reset'));

    await expect(pending2).rejects.toThrow(/failoverResetCaller: session was reset/);
    expect(thirdProvider.createSession).not.toHaveBeenCalled();
  });

  it('propagates the first probe error when all candidates throw and clears pendingProvider for retry', async () => {
    let firstAttempt = true;
    const recoveredSession = createMockAiSession();
    const firstProvider: AiProvider = {
      kind: 'built-in',
      availability: vi.fn(async () => {
        if (firstAttempt) {
          throw new Error('First probe failure');
        }
        return 'available';
      }),
      createSession: vi.fn().mockResolvedValue(recoveredSession),
    };
    const secondProvider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn().mockRejectedValue(new Error('Second probe failure')),
      createSession: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AI_BUILT_IN_PROVIDER, useValue: firstProvider },
        { provide: AI_FALLBACK_PROVIDER, useValue: secondProvider },
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('multiProbeErrCaller', {}),
    );

    await expect(controller.ensureSession()).rejects.toThrow(/First probe failure/);

    firstAttempt = false;
    const session = await controller.ensureSession();
    expect(session).toBe(recoveredSession);
    expect(controller.activeProviderId()).toBe('built-in');
  });

  it('probes all candidates concurrently under ready-first and preserves priority order and availabilityRank', async () => {
    const gates = Array.from({ length: 6 }, () => createDeferred<AiAvailability>());
    const sessions = Array.from({ length: 6 }, () => createMockAiSession());
    const providers: AiProvider[] = gates.map((gate, i) => ({
      kind: 'fallback',
      availability: vi.fn(() => gate.promise),
      createSession: vi.fn().mockResolvedValue(sessions[i]),
    }));

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          ...providers.map((p, i) => withProvider(`p${i}`, () => p)),
          withRoutingPolicy('ready-first'),
        ),
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('parallelReadyFirst', {}),
    );

    // All 6 probes must be launched concurrently before any single probe resolves.
    for (const p of providers) {
      expect(p.availability).toHaveBeenCalledTimes(1);
    }

    // Resolve lower-priority p2 as 'available' first; controller must wait for p0 & p1.
    gates[2].resolve('available');
    await Promise.resolve();
    expect(controller.activeProviderId()).toBeNull();

    // Resolve p0 as 'unavailable' and p1 as 'available'; p1 has higher priority than p2 and must win
    // even while p3..p5 are still pending.
    gates[0].resolve('unavailable');
    gates[1].resolve('available');
    const session = await controller.ensureSession();
    expect(session).toBe(sessions[1]);
    expect(controller.activeProviderId()).toBe('p1');

    // Clean up remaining pending gates.
    gates[3].resolve('unavailable');
    gates[4].resolve('unavailable');
    gates[5].resolve('unavailable');
    controller.destroy();

    // Verify availabilityRank tie-breaking when none are 'available' (earliest highest-rank wins).
    TestBed.resetTestingModule();
    const rankGates = [
      createDeferred<AiAvailability>(),
      createDeferred<AiAvailability>(),
      createDeferred<AiAvailability>(),
    ];
    const rankProviders: AiProvider[] = rankGates.map((gate) => ({
      kind: 'fallback',
      availability: vi.fn(() => gate.promise),
      createSession: vi.fn().mockResolvedValue(createMockAiSession()),
    }));

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          withProvider('r0', () => rankProviders[0]),
          withProvider('r1', () => rankProviders[1]),
          withProvider('r2', () => rankProviders[2]),
          withRoutingPolicy('ready-first'),
        ),
      ],
    });

    const rankCtrl = TestBed.runInInjectionContext(() =>
      createAiSessionController('rankTieBreak', {}),
    );
    rankGates[2].resolve('downloading');
    rankGates[1].resolve('downloading');
    rankGates[0].resolve('downloadable');
    await Promise.resolve();
    await Promise.resolve();

    expect(rankCtrl.availability()).toBe('downloading');
    expect(rankCtrl.activeProviderId()).toBe('r1');
    rankCtrl.destroy();
  });

  it.each([2, 4, 6])(
    'executes at most P=%i total availability probes during full failover under ready-first',
    async (count) => {
      const finalSession = createMockAiSession();
      const providers: AiProvider[] = Array.from({ length: count }, (_, i) => ({
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession:
          i === count - 1
            ? vi.fn().mockResolvedValue(finalSession)
            : vi.fn().mockRejectedValue(new Error(`Provider p${i} failed`)),
      }));

      TestBed.configureTestingModule({
        providers: [
          provideAi(
            ...providers.map((p, i) => withProvider(`p${i}`, () => p)),
            withRoutingPolicy('ready-first'),
          ),
        ],
      });

      const controller = TestBed.runInInjectionContext(() =>
        createAiSessionController('fullFailoverReadyFirst', {}),
      );

      const session = await controller.ensureSession();
      expect(session).toBe(finalSession);
      expect(controller.activeProviderId()).toBe(`p${count - 1}`);

      const totalProbes = providers.reduce(
        (sum, p) => sum + vi.mocked(p.availability).mock.calls.length,
        0,
      );
      expect(totalProbes).toBeLessThanOrEqual(count);
      for (const p of providers) {
        expect(p.availability).toHaveBeenCalledTimes(1);
      }

      controller.destroy();
    },
  );

  it('performs zero redundant re-probes of unavailable prefix providers during ordered-ID failover', async () => {
    const count = 6;
    const unavailablePrefix = count / 2;
    const finalSession = createMockAiSession();
    const ids = Array.from({ length: count }, (_, i) => `p${i}`);

    const providers: AiProvider[] = ids.map((id, i) => ({
      kind: 'fallback',
      availability: vi.fn().mockResolvedValue(i < unavailablePrefix ? 'unavailable' : 'available'),
      createSession:
        i === count - 1
          ? vi.fn().mockResolvedValue(finalSession)
          : vi.fn().mockRejectedValue(new Error(`${id} createSession failed`)),
    }));

    TestBed.configureTestingModule({
      providers: [
        provideAi(
          ...providers.map((p, i) => withProvider(ids[i], () => p)),
          withRoutingPolicy(ids),
        ),
      ],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('orderedFailoverCache', {}),
    );

    const session = await controller.ensureSession();
    expect(session).toBe(finalSession);
    expect(controller.activeProviderId()).toBe(`p${count - 1}`);

    // Every provider (including the P/2 unavailable prefix) must be probed at most once.
    for (let i = 0; i < count; i += 1) {
      expect(providers[i].availability).toHaveBeenCalledTimes(1);
    }
    const totalProbes = providers.reduce(
      (sum, p) => sum + vi.mocked(p.availability).mock.calls.length,
      0,
    );
    expect(totalProbes).toBe(count);

    controller.destroy();
  });

  it('aborts in-flight availability probe signals on destroy(), resetSession(), and abortPendingSession()', async () => {
    const capturedSignals: Array<AbortSignal | undefined> = [];
    const gates: Array<Deferred<AiAvailability>> = [];

    const provider: AiProvider = {
      kind: 'fallback',
      availability: vi.fn((opts) => {
        capturedSignals.push(opts?.signal);
        const gate = createDeferred<AiAvailability>();
        gates.push(gate);
        return gate.promise;
      }),
      createSession: vi.fn().mockResolvedValue(createMockAiSession()),
    };

    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const controller = TestBed.runInInjectionContext(() =>
      createAiSessionController('cancelProbeCaller', {}),
    );

    // 1. Initial passive probe receives a live AbortSignal.
    expect(capturedSignals[0]).toBeInstanceOf(AbortSignal);
    expect(capturedSignals[0]?.aborted).toBe(false);

    // 2. resetSession() aborts the in-flight probe signal and starts a fresh probe.
    controller.resetSession();
    expect(capturedSignals[0]?.aborted).toBe(true);
    expect(capturedSignals[1]).toBeInstanceOf(AbortSignal);
    expect(capturedSignals[1]?.aborted).toBe(false);

    // 3. abortPendingSession() aborts the currently active probe signal immediately.
    controller.abortPendingSession();
    expect(capturedSignals[1]?.aborted).toBe(true);

    // 4. Starting a new ensureSession() launches a fresh probe that destroy() aborts immediately.
    const pending = controller.ensureSession();
    expect(capturedSignals[2]).toBeInstanceOf(AbortSignal);
    expect(capturedSignals[2]?.aborted).toBe(false);

    controller.destroy();
    expect(capturedSignals[2]?.aborted).toBe(true);
    gates[2].resolve('available');
    await expect(pending).rejects.toThrow(/destroyed/);
  });

  describe('opt-in SSR support', () => {
    it('defaults AI_SSR_SUPPORT to false and returns null on server without opt-in', async () => {
      const remote: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue(createMockAiSession()),
      };

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withFallbackProvider(() => remote)),
        ],
      });

      expect(TestBed.inject(AI_SSR_SUPPORT)).toBe(false);

      const controller = TestBed.runInInjectionContext(() =>
        createAiSessionController('ssrDefault', {}),
      );

      await expect(controller.resolveProvider()).resolves.toBeNull();
      expect(controller.availability()).toBe('unavailable');
      expect(controller.providerKind()).toBe('none');
      expect(controller.activeProviderId()).toBeNull();
      expect(remote.availability).not.toHaveBeenCalled();

      controller.destroy();
    });

    it('resolves remote providers on server when withSsrSupport() is configured while skipping built-in providers', async () => {
      const builtIn: AiProvider = {
        kind: 'built-in',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue(createMockAiSession()),
      };
      const remoteSession = createMockAiSession();
      const remote: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue(remoteSession),
      };

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: AI_BUILT_IN_PROVIDER, useValue: builtIn },
          provideAi(
            withProvider('remote-cloud', () => remote),
            withSsrSupport(),
          ),
        ],
      });

      expect(TestBed.inject(AI_SSR_SUPPORT)).toBe(true);

      const controller = TestBed.runInInjectionContext(() =>
        createAiSessionController('ssrRemote', {}),
      );

      const resolved = await controller.resolveProvider();
      expect(resolved?.entry.id).toBe('remote-cloud');
      expect(resolved?.status).toBe('available');
      expect(controller.availability()).toBe('available');
      expect(controller.providerKind()).toBe('fallback');
      expect(controller.activeProviderId()).toBe('remote-cloud');
      expect(builtIn.availability).not.toHaveBeenCalled();

      const session = await controller.ensureSession();
      expect(session).toBe(remoteSession);
      expect(remote.createSession).toHaveBeenCalledTimes(1);

      controller.destroy();
    });

    it('keeps built-in providers unavailable on server even when withSsrSupport() is enabled', async () => {
      const builtIn: AiProvider = {
        kind: 'built-in',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue(createMockAiSession()),
      };

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: AI_BUILT_IN_PROVIDER, useValue: builtIn },
          provideAi(withSsrSupport()),
        ],
      });

      const controller = TestBed.runInInjectionContext(() =>
        createAiSessionController('ssrBuiltInOnly', {}),
      );

      await expect(controller.resolveProvider()).resolves.toBeNull();
      expect(controller.availability()).toBe('unavailable');
      expect(controller.providerKind()).toBe('none');
      expect(builtIn.availability).not.toHaveBeenCalled();

      controller.destroy();
    });

    it('honors per-handle ssr: true without withSsrSupport() and ssr: false overriding withSsrSupport()', async () => {
      const remote: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue(createMockAiSession()),
      };

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(withFallbackProvider(() => remote)),
        ],
      });

      const optIn = TestBed.runInInjectionContext(() =>
        createAiSessionController('ssrOptIn', { ssr: true }),
      );
      const resolved = await optIn.resolveProvider();
      expect(resolved?.entry.id).toBe('fallback');
      expect(optIn.availability()).toBe('available');
      optIn.destroy();

      TestBed.resetTestingModule();
      const remote2: AiProvider = {
        kind: 'fallback',
        availability: vi.fn().mockResolvedValue('available'),
        createSession: vi.fn().mockResolvedValue(createMockAiSession()),
      };
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withFallbackProvider(() => remote2),
            withSsrSupport(),
          ),
        ],
      });

      const optOut = TestBed.runInInjectionContext(() =>
        createAiSessionController('ssrOptOut', { ssr: false }),
      );
      await expect(optOut.resolveProvider()).resolves.toBeNull();
      expect(optOut.availability()).toBe('unavailable');
      expect(remote2.availability).not.toHaveBeenCalled();
      optOut.destroy();
    });
  });

  describe('availabilitySettled and whenAvailabilitySettled()', () => {
    it('tracks async probe settlement for both available and unavailable outcomes', async () => {
      const gate = createDeferred<AiAvailability>();
      const provider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn(() => gate.promise),
        createSession: vi.fn().mockResolvedValue(createMockAiSession()),
      };

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const controller = TestBed.runInInjectionContext(() =>
        createAiSessionController('settledUnavailable', {}),
      );

      expect(controller.availability()).toBe('unavailable');
      expect(controller.availabilitySettled()).toBe(false);

      let waiterResolved = false;
      const waiter = controller.whenAvailabilitySettled().then(() => {
        waiterResolved = true;
      });

      await Promise.resolve();
      expect(waiterResolved).toBe(false);

      gate.resolve('unavailable');
      await waiter;

      expect(waiterResolved).toBe(true);
      expect(controller.availability()).toBe('unavailable');
      expect(controller.availabilitySettled()).toBe(true);

      // Subsequent whenAvailabilitySettled() resolves immediately
      await expect(controller.whenAvailabilitySettled()).resolves.toBeUndefined();
      controller.destroy();
    });

    it('marks availabilitySettled immediately when !canExecute, no candidates exist, or initialSession is provided', async () => {
      // 1. SSR (!canExecute)
      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          provideAi(
            withFallbackProvider(() => ({
              kind: 'fallback',
              availability: vi.fn().mockResolvedValue('available'),
              createSession: vi.fn(),
            })),
          ),
        ],
      });

      const ssrController = TestBed.runInInjectionContext(() =>
        createAiSessionController('ssrSettled', {}),
      );
      expect(ssrController.availabilitySettled()).toBe(true);
      await expect(ssrController.whenAvailabilitySettled()).resolves.toBeUndefined();
      ssrController.destroy();

      // 2. No candidates configured
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const emptyController = TestBed.runInInjectionContext(() =>
        createAiSessionController('noCandidatesSettled', {}),
      );
      expect(emptyController.availabilitySettled()).toBe(true);
      await expect(emptyController.whenAvailabilitySettled()).resolves.toBeUndefined();
      emptyController.destroy();

      // 3. initialSession provided
      const initialSession = createMockAiSession();
      const clonedController = TestBed.runInInjectionContext(() =>
        createAiSessionControllerFromDeps({
          callerName: 'clonedSettled',
          options: {},
          platformId: TestBed.inject(PLATFORM_ID),
          destroyRef: TestBed.inject(DestroyRef),
          builtInProvider: null,
          fallbackProvider: null,
          registeredProviders: null,
          routingPolicy: null,
          toolRegistry: null,
          initialSession,
          initialAvailability: 'available',
          initialProviderKind: 'fallback',
          initialProviderId: 'fallback',
        }),
      );
      expect(clonedController.availabilitySettled()).toBe(true);
      await expect(clonedController.whenAvailabilitySettled()).resolves.toBeUndefined();
      clonedController.destroy();
    });

    it('resets availabilitySettled in resetSession() and resolves pending waiters in destroy()', async () => {
      const firstGate = createDeferred<AiAvailability>();
      const secondGate = createDeferred<AiAvailability>();
      const thirdGate = createDeferred<AiAvailability>();
      let probeCalls = 0;

      const provider: AiProvider = {
        kind: 'fallback',
        availability: vi.fn(() => {
          probeCalls += 1;
          if (probeCalls === 1) {
            return firstGate.promise;
          }
          if (probeCalls === 2) {
            return secondGate.promise;
          }
          return thirdGate.promise;
        }),
        createSession: vi.fn().mockResolvedValue(createMockAiSession()),
      };

      TestBed.configureTestingModule({
        providers: [provideAi(withFallbackProvider(() => provider))],
      });

      const controller = TestBed.runInInjectionContext(() =>
        createAiSessionController('resetDestroySettled', {}),
      );

      expect(controller.availabilitySettled()).toBe(false);
      firstGate.resolve('available');
      await controller.whenAvailabilitySettled();
      expect(controller.availabilitySettled()).toBe(true);

      // resetSession() resets settlement until the new probe finishes
      controller.resetSession();
      expect(controller.availabilitySettled()).toBe(false);

      let resetWaiterDone = false;
      const resetWaiter = controller.whenAvailabilitySettled().then(() => {
        resetWaiterDone = true;
      });
      await Promise.resolve();
      expect(resetWaiterDone).toBe(false);

      secondGate.resolve('unavailable');
      await resetWaiter;
      expect(resetWaiterDone).toBe(true);
      expect(controller.availabilitySettled()).toBe(true);

      // destroy() resolves pending waiters cleanly without hanging
      controller.resetSession();
      expect(controller.availabilitySettled()).toBe(false);
      const destroyWaiter = controller.whenAvailabilitySettled();
      controller.destroy();
      await expect(destroyWaiter).resolves.toBeUndefined();
    });
  });
});
