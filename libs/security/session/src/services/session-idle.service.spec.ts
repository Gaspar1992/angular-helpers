import '@angular/compiler';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { SessionIdleService } from './session-idle.service';
import { injectSessionIdle } from '../fns/inject-session-idle';
import { SecureStorageService } from '@angular-helpers/security/crypto';
import { SensitiveClipboardService } from '@angular-helpers/security/crypto';
import {
  Component,
  createEnvironmentInjector,
  DOCUMENT,
  EnvironmentInjector,
  NgZone,
  PLATFORM_ID,
} from '@angular/core';

describe('SessionIdleService', () => {
  let service: SessionIdleService;
  let secureStorageSpy: any;
  let clipboardSpy: any;
  let mockDocument: any;

  beforeEach(() => {
    vi.useFakeTimers();
    secureStorageSpy = { clear: vi.fn() };
    clipboardSpy = { clear: vi.fn() };
    mockDocument = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };

    TestBed.configureTestingModule({
      providers: [
        SessionIdleService,
        { provide: SecureStorageService, useValue: secureStorageSpy },
        { provide: SensitiveClipboardService, useValue: clipboardSpy },
        { provide: DOCUMENT, useValue: mockDocument },
      ],
    });
    service = TestBed.inject(SessionIdleService);
  });

  afterEach(() => {
    service.stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should initialize with null state', () => {
    expect(service.isIdle()).toBe(false);
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBeNull();
  });

  it('should set timeRemaining when started', () => {
    service.start({ timeoutMs: 10000 });
    expect(service.timeRemaining()).toBe(10000);
    expect(service.isIdle()).toBe(false);

    vi.advanceTimersByTime(2000);
    expect(service.timeRemaining()).toBe(8000);
  });

  it('should trigger warning when threshold is reached', () => {
    service.start({ timeoutMs: 10000, warningThresholdMs: 3000 });
    expect(service.isWarning()).toBe(false);

    vi.advanceTimersByTime(7000); // 3 seconds remaining
    expect(service.isWarning()).toBe(true);
  });

  it('should trigger timeout and idle state when time runs out', () => {
    let timeoutFired = false;
    service.onTimeout.subscribe(() => (timeoutFired = true));

    service.start({ timeoutMs: 5000 });

    vi.advanceTimersByTime(5000);
    expect(service.isIdle()).toBe(true);
    expect(service.timeRemaining()).toBe(0);
    expect(timeoutFired).toBe(true);
  });

  it('should reset timers on DOM event', () => {
    service.start({ timeoutMs: 5000 });

    vi.advanceTimersByTime(3000);
    expect(service.timeRemaining()).toBe(2000);

    // Simulate DOM event
    const addEventListenerCall = mockDocument.addEventListener.mock.calls.find(
      (c: any) => c[0] === 'mousemove',
    );
    const handler = addEventListenerCall?.[1];
    expect(handler).toBeTruthy();

    handler({ type: 'mousemove' } as any);

    // Check if reset
    vi.advanceTimersByTime(1000);
    expect(service.timeRemaining()).toBeGreaterThan(3800); // 5000 - 1000 = 4000
  });

  it('should manually reset when reset() is called', () => {
    service.start({ timeoutMs: 5000, warningThresholdMs: 2000 });

    vi.advanceTimersByTime(4000); // 1000ms left -> Warning state
    expect(service.isWarning()).toBe(true);

    service.reset();
    expect(service.timeRemaining()).toBe(5000);
    expect(service.isWarning()).toBe(false);
  });

  it('should clear secure storage if autoClearStorage is true', () => {
    service.start({ timeoutMs: 1000, autoClearStorage: true });

    vi.advanceTimersByTime(1000);
    expect(secureStorageSpy.clear).toHaveBeenCalled();
  });

  it('should not clear secure storage if autoClearStorage is false', () => {
    service.start({ timeoutMs: 1000, autoClearStorage: false });

    vi.advanceTimersByTime(1000);
    expect(secureStorageSpy.clear).not.toHaveBeenCalled();
  });

  it('should clear clipboard if autoClearClipboard is true', () => {
    service.start({ timeoutMs: 1000, autoClearClipboard: true });

    vi.advanceTimersByTime(1000);
    expect(clipboardSpy.clear).toHaveBeenCalled();
  });

  it('should not clear clipboard if autoClearClipboard is false', () => {
    service.start({ timeoutMs: 1000, autoClearClipboard: false });

    vi.advanceTimersByTime(1000);
    expect(clipboardSpy.clear).not.toHaveBeenCalled();
  });

  it('should register all default document listeners with { passive: true }', () => {
    service.start({ timeoutMs: 300_000, warningThresholdMs: 30_000 });

    const defaultEvents = ['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'];
    expect(mockDocument.addEventListener).toHaveBeenCalledTimes(defaultEvents.length);

    for (const eventName of defaultEvents) {
      expect(mockDocument.addEventListener).toHaveBeenCalledWith(eventName, expect.any(Function), {
        passive: true,
      });
    }
  });

  it('should not re-enter NgZone during 60 seconds of active non-warning ticks', () => {
    const ngZone = TestBed.inject(NgZone);
    const runSpy = vi.spyOn(ngZone, 'run');

    service.start({ timeoutMs: 300_000, warningThresholdMs: 30_000 });

    const addEventListenerCall = mockDocument.addEventListener.mock.calls.find(
      (c: unknown[]) => c[0] === 'mousemove',
    );
    const mousemoveHandler = addEventListenerCall?.[1] as ((event: Event) => void) | undefined;
    expect(mousemoveHandler).toBeTruthy();

    for (let second = 1; second <= 60; second++) {
      if (second % 10 === 0) {
        mousemoveHandler?.({ type: 'mousemove' } as Event);
      }
      vi.advanceTimersByTime(1000);
    }

    expect(runSpy).not.toHaveBeenCalled();
    expect(service.isWarning()).toBe(false);
    expect(service.isIdle()).toBe(false);
    expect(service.timeRemaining()).toBe(299_000);
  });

  it('should enter NgZone on warning transitions, warning countdown ticks, and timeout', () => {
    const ngZone = TestBed.inject(NgZone);
    const runSpy = vi.spyOn(ngZone, 'run');

    service.start({ timeoutMs: 10_000, warningThresholdMs: 3_000 });

    // 6 ticks outside warning window (remaining: 9000..4000) -> 0 NgZone.run calls
    vi.advanceTimersByTime(6_000);
    expect(runSpy).not.toHaveBeenCalled();
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBe(4_000);

    // 7th tick enters warning window (remaining: 3000) -> 1 NgZone.run call
    vi.advanceTimersByTime(1_000);
    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(service.isWarning()).toBe(true);
    expect(service.timeRemaining()).toBe(3_000);

    // 8th tick stays in warning window (remaining: 2000) -> live countdown inside NgZone
    vi.advanceTimersByTime(1_000);
    expect(runSpy).toHaveBeenCalledTimes(2);
    expect(service.isWarning()).toBe(true);
    expect(service.timeRemaining()).toBe(2_000);

    // User activity resumes while in warning window
    const addEventListenerCall = mockDocument.addEventListener.mock.calls.find(
      (c: unknown[]) => c[0] === 'mousemove',
    );
    const mousemoveHandler = addEventListenerCall?.[1] as ((event: Event) => void) | undefined;
    expect(mousemoveHandler).toBeTruthy();
    mousemoveHandler?.({ type: 'mousemove' } as Event);

    // Next tick transitions isWarning true -> false inside NgZone
    vi.advanceTimersByTime(1_000);
    expect(runSpy).toHaveBeenCalledTimes(3);
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBe(9_000);

    // Subsequent non-warning ticks do not re-enter NgZone
    vi.advanceTimersByTime(5_000);
    expect(runSpy).toHaveBeenCalledTimes(3);
    expect(service.isWarning()).toBe(false);
    expect(service.timeRemaining()).toBe(4_000);

    // Advance through warning window (3 ticks) and timeout (1 tick)
    let timeoutFired = false;
    service.onTimeout.subscribe(() => (timeoutFired = true));
    vi.advanceTimersByTime(4_000);

    expect(runSpy).toHaveBeenCalledTimes(7);
    expect(service.isIdle()).toBe(true);
    expect(service.timeRemaining()).toBe(0);
    expect(timeoutFired).toBe(true);
  });
});

class TestBroadcastChannel {
  static channels = new Map<string, Set<TestBroadcastChannel>>();
  static instances: TestBroadcastChannel[] = [];

  readonly name: string;
  closed = false;
  closeCalls = 0;
  private readonly listeners = new Map<string, Set<EventListener>>();

  constructor(name: string) {
    this.name = name;
    TestBroadcastChannel.instances.push(this);
    let peers = TestBroadcastChannel.channels.get(name);
    if (!peers) {
      peers = new Set();
      TestBroadcastChannel.channels.set(name, peers);
    }
    peers.add(this);
  }

  addEventListener(type: string, listener: EventListener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  postMessage(data: unknown): void {
    if (this.closed) {
      throw new Error('Cannot post message on closed channel');
    }
    const peers = TestBroadcastChannel.channels.get(this.name);
    if (!peers) return;
    for (const peer of peers) {
      if (peer === this || peer.closed) continue;
      const event = new MessageEvent('message', { data });
      for (const listener of peer.listeners.get('message') ?? []) {
        listener(event);
      }
    }
  }

  close(): void {
    this.closed = true;
    this.closeCalls++;
    TestBroadcastChannel.channels.get(this.name)?.delete(this);
  }

  static reset(): void {
    TestBroadcastChannel.channels.clear();
    TestBroadcastChannel.instances = [];
  }
}

interface SimulatedTab {
  service: SessionIdleService;
  storageSpy: { clear: ReturnType<typeof vi.fn> };
  ngZone: NgZone;
  triggerDomEvent: (eventName?: string) => void;
  destroy: () => void;
}

function createSimulatedTab(parentInjector: EnvironmentInjector): SimulatedTab {
  const listeners = new Map<string, EventListener[]>();
  const mockDoc = {
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      const list = listeners.get(type);
      if (!list) return;
      listeners.set(
        type,
        list.filter((fn) => fn !== listener),
      );
    }),
  };
  const storageSpy = { clear: vi.fn() };
  const clipboardSpy = { clear: vi.fn() };

  const injector = createEnvironmentInjector(
    [
      SessionIdleService,
      { provide: SecureStorageService, useValue: storageSpy },
      { provide: SensitiveClipboardService, useValue: clipboardSpy },
      { provide: DOCUMENT, useValue: mockDoc },
    ],
    parentInjector,
  );

  const service = injector.get(SessionIdleService);
  const ngZone = injector.get(NgZone);

  return {
    service,
    storageSpy,
    ngZone,
    triggerDomEvent: (eventName = 'mousemove') => {
      for (const fn of listeners.get(eventName) ?? []) {
        fn({ type: eventName } as Event);
      }
    },
    destroy: () => injector.destroy(),
  };
}

describe('SessionIdleService cross-tab synchronization', () => {
  const originalBroadcastChannel = globalThis.BroadcastChannel;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBroadcastChannel.reset();
    globalThis.BroadcastChannel = TestBroadcastChannel as unknown as typeof BroadcastChannel;
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    globalThis.BroadcastChannel = originalBroadcastChannel;
    TestBroadcastChannel.reset();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe.each([
    { transportName: 'BroadcastChannel', useStorageFallback: false },
    { transportName: 'localStorage fallback', useStorageFallback: true },
  ])('using $transportName', ({ useStorageFallback }) => {
    beforeEach(() => {
      if (useStorageFallback) {
        globalThis.BroadcastChannel = undefined as unknown as typeof BroadcastChannel;
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
          window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
        });
      }
    });

    it('prevents background tab from warning, timing out, or clearing storage while sibling tab is active', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const tabA = createSimulatedTab(parent);
      const tabB = createSimulatedTab(parent);

      let tabATimeout = false;
      tabA.service.onTimeout.subscribe(() => (tabATimeout = true));

      const config = {
        timeoutMs: 10_000,
        warningThresholdMs: 3_000,
        autoClearStorage: true,
        crossTab: true,
      };
      tabA.service.start(config);
      tabB.service.start(config);

      // Simulate 20 seconds of active work in Tab B while Tab A stays untouched in background
      for (let second = 1; second <= 20; second++) {
        if (second % 4 === 0) {
          tabB.triggerDomEvent('mousemove');
        }
        vi.advanceTimersByTime(1000);
        expect(tabA.service.isWarning()).toBe(false);
        expect(tabA.service.isIdle()).toBe(false);
      }

      expect(tabATimeout).toBe(false);
      expect(tabA.storageSpy.clear).not.toHaveBeenCalled();
      expect(tabB.storageSpy.clear).not.toHaveBeenCalled();

      tabA.destroy();
      tabB.destroy();
    });

    it('clears warning in sibling tab immediately when another tab receives DOM activity', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const tabA = createSimulatedTab(parent);
      const tabB = createSimulatedTab(parent);

      const config = {
        timeoutMs: 10_000,
        warningThresholdMs: 3_000,
        crossTab: true,
      };
      tabA.service.start(config);
      tabB.service.start(config);

      // Advance into warning window in both tabs
      vi.advanceTimersByTime(8_000);
      expect(tabA.service.isWarning()).toBe(true);
      expect(tabB.service.isWarning()).toBe(true);

      // User interacts in Tab B -> Tab A exits warning immediately
      tabB.triggerDomEvent('keydown');
      expect(tabA.service.isWarning()).toBe(false);
      expect(tabA.service.timeRemaining()).toBe(10_000);

      tabA.destroy();
      tabB.destroy();
    });

    it('syncs manual reset() across all sibling tabs', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const tabA = createSimulatedTab(parent);
      const tabB = createSimulatedTab(parent);

      const config = {
        timeoutMs: 10_000,
        warningThresholdMs: 3_000,
        crossTab: true,
      };
      tabA.service.start(config);
      tabB.service.start(config);

      vi.advanceTimersByTime(8_000);
      expect(tabA.service.isWarning()).toBe(true);
      expect(tabB.service.isWarning()).toBe(true);

      // User clicks "Stay signed in" in Tab B
      tabB.service.reset();

      expect(tabB.service.isWarning()).toBe(false);
      expect(tabB.service.timeRemaining()).toBe(10_000);
      expect(tabA.service.isWarning()).toBe(false);
      expect(tabA.service.timeRemaining()).toBe(10_000);

      tabA.destroy();
      tabB.destroy();
    });

    it('transitions all tabs to idle together on genuine timeout and clears storage only once', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const tabA = createSimulatedTab(parent);
      const tabB = createSimulatedTab(parent);

      let timeoutCountA = 0;
      let timeoutCountB = 0;
      tabA.service.onTimeout.subscribe(() => timeoutCountA++);
      tabB.service.onTimeout.subscribe(() => timeoutCountB++);

      const config = {
        timeoutMs: 5_000,
        warningThresholdMs: 2_000,
        autoClearStorage: true,
        crossTab: true,
      };
      tabA.service.start(config);
      tabB.service.start(config);

      vi.advanceTimersByTime(5_000);

      expect(tabA.service.isIdle()).toBe(true);
      expect(tabB.service.isIdle()).toBe(true);
      expect(tabA.service.timeRemaining()).toBe(0);
      expect(tabB.service.timeRemaining()).toBe(0);
      expect(timeoutCountA).toBe(1);
      expect(timeoutCountB).toBe(1);

      const totalStorageClears =
        tabA.storageSpy.clear.mock.calls.length + tabB.storageSpy.clear.mock.calls.length;
      expect(totalStorageClears).toBe(1);

      tabA.destroy();
      tabB.destroy();
    });
  });

  it('does not call NgZone.run during 60 seconds of active non-warning cross-tab sync', () => {
    const parent = TestBed.inject(EnvironmentInjector);
    const tabA = createSimulatedTab(parent);
    const tabB = createSimulatedTab(parent);

    const runSpy = vi.spyOn(tabA.ngZone, 'run');

    const config = {
      timeoutMs: 300_000,
      warningThresholdMs: 30_000,
      crossTab: { channelName: 'zone-test-channel', throttleMs: 1000 },
    };
    tabA.service.start(config);
    tabB.service.start(config);

    for (let second = 1; second <= 60; second++) {
      if (second % 5 === 0) {
        tabB.triggerDomEvent('mousemove');
      }
      vi.advanceTimersByTime(1000);
    }

    expect(runSpy).not.toHaveBeenCalled();
    expect(tabA.service.isWarning()).toBe(false);
    expect(tabA.service.isIdle()).toBe(false);

    tabA.destroy();
    tabB.destroy();
  });

  it('throttles outbound activity broadcasts and isolates distinct channel names', () => {
    const parent = TestBed.inject(EnvironmentInjector);
    const tabA = createSimulatedTab(parent);
    const tabB = createSimulatedTab(parent);
    const tabOther = createSimulatedTab(parent);

    tabA.service.start({
      timeoutMs: 10_000,
      crossTab: { channelName: 'app-a', throttleMs: 3_000 },
    });
    tabB.service.start({
      timeoutMs: 10_000,
      crossTab: { channelName: 'app-a', throttleMs: 3_000 },
    });
    tabOther.service.start({
      timeoutMs: 10_000,
      crossTab: { channelName: 'app-b', throttleMs: 3_000 },
    });

    const postSpy = vi.spyOn(TestBroadcastChannel.instances[1], 'postMessage');

    // First activity broadcasts immediately
    tabB.triggerDomEvent('mousemove');
    expect(postSpy).toHaveBeenCalledTimes(1);

    // 1 second later (< 3000ms throttleMs) -> throttled
    vi.advanceTimersByTime(1_000);
    tabB.triggerDomEvent('mousemove');
    expect(postSpy).toHaveBeenCalledTimes(1);

    // 3 seconds after first broadcast -> allowed
    vi.advanceTimersByTime(2_000);
    tabB.triggerDomEvent('mousemove');
    expect(postSpy).toHaveBeenCalledTimes(2);

    // tabOther on 'app-b' did not receive 'app-a' activity and continues counting down
    expect(tabOther.service.timeRemaining()).toBe(7_000);
    expect(tabA.service.timeRemaining()).toBe(10_000);

    tabA.destroy();
    tabB.destroy();
    tabOther.destroy();
  });

  it('closes BroadcastChannel and removes window storage listener on stop() and injectSessionIdle teardown', () => {
    // 1. BroadcastChannel teardown via injectSessionIdle last-owner destroy
    @Component({ template: '' })
    class HostCmp {
      idle = injectSessionIdle({
        timeoutMs: 10_000,
        crossTab: { channelName: 'teardown-channel' },
      });
    }

    TestBed.configureTestingModule({
      imports: [HostCmp],
      providers: [SessionIdleService],
    });

    const fixture = TestBed.createComponent(HostCmp);
    expect(TestBroadcastChannel.instances).toHaveLength(1);
    const channel = TestBroadcastChannel.instances[0];
    expect(channel.closed).toBe(false);

    fixture.destroy();
    expect(channel.closed).toBe(true);
    expect(channel.closeCalls).toBe(1);

    // 2. localStorage fallback listener teardown via stop()
    globalThis.BroadcastChannel = undefined as unknown as typeof BroadcastChannel;
    const removeListenerSpy = vi.spyOn(window, 'removeEventListener');

    const service = TestBed.inject(SessionIdleService);
    service.start({ timeoutMs: 10_000, crossTab: true });
    service.stop();

    expect(removeListenerSpy).toHaveBeenCalledWith('storage', expect.any(Function));
  });

  it('does not initialize cross-tab listeners on server platform (SSR)', () => {
    const parent = TestBed.inject(EnvironmentInjector);
    const addListenerSpy = vi.spyOn(window, 'addEventListener');

    const serverInjector = createEnvironmentInjector(
      [SessionIdleService, { provide: PLATFORM_ID, useValue: 'server' }],
      parent,
    );

    const serverService = serverInjector.get(SessionIdleService);
    serverService.start({ timeoutMs: 10_000, crossTab: true });

    expect(TestBroadcastChannel.instances).toHaveLength(0);
    expect(addListenerSpy).not.toHaveBeenCalledWith('storage', expect.any(Function));

    serverInjector.destroy();
  });

  it('does not open cross-tab transport when crossTab is false or omitted', () => {
    const parent = TestBed.inject(EnvironmentInjector);
    const tab = createSimulatedTab(parent);

    tab.service.start({ timeoutMs: 10_000, crossTab: false });
    expect(TestBroadcastChannel.instances).toHaveLength(0);

    tab.destroy();
  });

  it('ignores duplicate remote timeout messages once already idle', () => {
    const parent = TestBed.inject(EnvironmentInjector);
    const tabA = createSimulatedTab(parent);

    let timeoutCount = 0;
    tabA.service.onTimeout.subscribe(() => timeoutCount++);
    tabA.service.start({ timeoutMs: 5_000, crossTab: { channelName: 'dup-timeout' } });

    const externalPeer = new TestBroadcastChannel('dup-timeout');
    externalPeer.postMessage({ type: 'timeout', tabId: 'peer-1', timestamp: Date.now() });
    externalPeer.postMessage({ type: 'timeout', tabId: 'peer-2', timestamp: Date.now() });
    externalPeer.postMessage({ type: 'activity', tabId: 'peer-2', timestamp: Date.now() });

    expect(tabA.service.isIdle()).toBe(true);
    expect(timeoutCount).toBe(1);

    externalPeer.close();
    tabA.destroy();
  });
});
