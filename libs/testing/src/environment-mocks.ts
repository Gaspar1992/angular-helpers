import { createMockIndexedDB } from './browser-api-mocks';

/**
 * Options for configuring headless browser mocks in test environments.
 */
export interface HeadlessMocksOptions {
  resizeObserver?: boolean;
  intersectionObserver?: boolean;
  mutationObserver?: boolean;
  performanceObserver?: boolean;
  broadcastChannel?: boolean;
  webCrypto?: boolean;
  canvas2D?: boolean;
  indexedDB?: boolean;
}

/**
 * Lightweight mock for ResizeObserver.
 */
export class MockResizeObserver implements ResizeObserver {
  private static readonly instances = new Set<MockResizeObserver>();
  readonly elements = new Set<Element>();

  constructor(public readonly callback: ResizeObserverCallback) {
    MockResizeObserver.instances.add(this);
  }

  observe(target: Element): void {
    this.elements.add(target);
  }

  unobserve(target: Element): void {
    this.elements.delete(target);
  }

  disconnect(): void {
    this.elements.clear();
    MockResizeObserver.instances.delete(this);
  }

  /**
   * Triggers resize event on this observer instance.
   */
  trigger(entries: Partial<ResizeObserverEntry>[] = []): void {
    this.callback(entries as ResizeObserverEntry[], this);
  }

  /**
   * Triggers resize on all active observer instances.
   */
  static triggerAll(entries: Partial<ResizeObserverEntry>[] = []): void {
    for (const instance of MockResizeObserver.instances) {
      instance.trigger(entries);
    }
  }

  static clearInstances(): void {
    MockResizeObserver.instances.clear();
  }
}

/**
 * Lightweight mock for IntersectionObserver.
 */
export class MockIntersectionObserver implements IntersectionObserver {
  private static readonly instances = new Set<MockIntersectionObserver>();
  readonly elements = new Set<Element>();
  readonly root: Element | Document | null = null;
  readonly rootMargin: string = '0px';
  readonly scrollMargin: string = '0px';
  readonly thresholds: ReadonlyArray<number> = [0];

  constructor(
    public readonly callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    if (options?.root) this.root = options.root;
    if (options?.rootMargin) this.rootMargin = options.rootMargin;
    if (options?.threshold) {
      this.thresholds = Array.isArray(options.threshold) ? options.threshold : [options.threshold];
    }
    MockIntersectionObserver.instances.add(this);
  }

  observe(target: Element): void {
    this.elements.add(target);
  }

  unobserve(target: Element): void {
    this.elements.delete(target);
  }

  disconnect(): void {
    this.elements.clear();
    MockIntersectionObserver.instances.delete(this);
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  trigger(entries: Partial<IntersectionObserverEntry>[] = []): void {
    this.callback(entries as IntersectionObserverEntry[], this);
  }

  static triggerAll(entries: Partial<IntersectionObserverEntry>[] = []): void {
    for (const instance of MockIntersectionObserver.instances) {
      instance.trigger(entries);
    }
  }

  static clearInstances(): void {
    MockIntersectionObserver.instances.clear();
  }
}

/**
 * Lightweight mock for MutationObserver.
 */
export class MockMutationObserver implements MutationObserver {
  private static readonly instances = new Set<MockMutationObserver>();
  readonly targets = new Map<Node, MutationObserverInit | undefined>();
  private records: MutationRecord[] = [];

  constructor(public readonly callback: MutationCallback) {
    MockMutationObserver.instances.add(this);
  }

  observe(target: Node, options?: MutationObserverInit): void {
    this.targets.set(target, options);
  }

  disconnect(): void {
    this.targets.clear();
    this.records = [];
    MockMutationObserver.instances.delete(this);
  }

  takeRecords(): MutationRecord[] {
    const pending = this.records;
    this.records = [];
    return pending;
  }

  /**
   * Triggers mutation records on this observer instance.
   */
  trigger(records: Partial<MutationRecord>[] = []): void {
    this.callback(records as MutationRecord[], this);
  }

  /**
   * Triggers mutation records on all active observer instances.
   */
  static triggerAll(records: Partial<MutationRecord>[] = []): void {
    for (const instance of MockMutationObserver.instances) {
      instance.trigger(records);
    }
  }

  static clearInstances(): void {
    MockMutationObserver.instances.clear();
  }
}

/**
 * Lightweight mock for PerformanceObserver.
 */
export class MockPerformanceObserver implements PerformanceObserver {
  private static readonly instances = new Set<MockPerformanceObserver>();
  static readonly supportedEntryTypes: readonly string[] = [
    'element',
    'event',
    'first-input',
    'largest-contentful-paint',
    'layout-shift',
    'longtask',
    'mark',
    'measure',
    'navigation',
    'paint',
    'resource',
  ];

  readonly observedOptions: PerformanceObserverInit[] = [];
  private entries: PerformanceEntry[] = [];

  constructor(public readonly callback: PerformanceObserverCallback) {
    MockPerformanceObserver.instances.add(this);
  }

  observe(options?: PerformanceObserverInit): void {
    if (options) {
      this.observedOptions.push(options);
    }
  }

  disconnect(): void {
    this.observedOptions.length = 0;
    this.entries = [];
    MockPerformanceObserver.instances.delete(this);
  }

  takeRecords(): PerformanceEntryList {
    const pending = this.entries;
    this.entries = [];
    return pending;
  }

  /**
   * Triggers performance entries on this observer instance.
   */
  trigger(entries: Partial<PerformanceEntry>[] = []): void {
    const list = entries as PerformanceEntry[];
    const entryList: PerformanceObserverEntryList = {
      getEntries: () => [...list],
      getEntriesByName: (name: string, type?: string) =>
        list.filter((entry) => entry.name === name && (!type || entry.entryType === type)),
      getEntriesByType: (type: string) => list.filter((entry) => entry.entryType === type),
    };
    this.callback(entryList, this);
  }

  /**
   * Triggers performance entries on all active observer instances.
   */
  static triggerAll(entries: Partial<PerformanceEntry>[] = []): void {
    for (const instance of MockPerformanceObserver.instances) {
      instance.trigger(entries);
    }
  }

  static clearInstances(): void {
    MockPerformanceObserver.instances.clear();
  }
}

/**
 * In-memory BroadcastChannel mock facilitating cross-channel communication in headless tests.
 */
export class MockBroadcastChannel implements EventTarget {
  private static readonly channels = new Map<string, Set<MockBroadcastChannel>>();

  readonly name: string;
  onmessage: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null = null;
  onmessageerror: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null = null;
  private readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  private closed = false;

  constructor(name: string) {
    this.name = name;
    let set = MockBroadcastChannel.channels.get(name);
    if (!set) {
      set = new Set<MockBroadcastChannel>();
      MockBroadcastChannel.channels.set(name, set);
    }
    set.add(this);
  }

  postMessage(message: unknown): void {
    if (this.closed) {
      throw new DOMException(
        'Cannot post message on a closed BroadcastChannel',
        'InvalidStateError',
      );
    }
    const siblings = MockBroadcastChannel.channels.get(this.name);
    if (!siblings) return;

    for (const target of siblings) {
      if (target === this || target.closed) continue;
      const event = new MessageEvent('message', { data: message });
      if (typeof target.onmessage === 'function') {
        target.onmessage.call(target as unknown as BroadcastChannel, event);
      }
      target.dispatchEvent(event);
    }
  }

  close(): void {
    this.closed = true;
    const siblings = MockBroadcastChannel.channels.get(this.name);
    if (siblings) {
      siblings.delete(this);
      if (siblings.size === 0) {
        MockBroadcastChannel.channels.delete(this.name);
      }
    }
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    const set = this.listeners.get(event.type);
    if (!set) return true;
    for (const listener of set) {
      if (typeof listener === 'function') {
        listener.call(this, event);
      } else {
        listener.handleEvent(event);
      }
    }
    return !event.defaultPrevented;
  }

  static clearChannels(): void {
    MockBroadcastChannel.channels.clear();
  }
}

/**
 * Polyfills WebCrypto (`crypto.subtle`) using Node.js's built-in webcrypto when available.
 */
export function mockWebCrypto(): void {
  if (!globalThis.crypto?.subtle) {
    const proc = (
      globalThis as unknown as {
        process?: {
          getBuiltinModule?: (m: string) => { webcrypto?: Crypto };
        };
        require?: (m: string) => { webcrypto?: Crypto };
      }
    ).process;

    const nodeCrypto =
      proc?.getBuiltinModule?.('node:crypto') ??
      (globalThis as unknown as { require?: (m: string) => { webcrypto?: Crypto } }).require?.(
        'node:crypto',
      );

    const webcryptoObj = nodeCrypto?.webcrypto;
    if (webcryptoObj) {
      if (!globalThis.crypto) {
        Object.defineProperty(globalThis, 'crypto', {
          value: webcryptoObj,
          configurable: true,
          writable: true,
        });
      } else {
        Object.defineProperty(globalThis.crypto, 'subtle', {
          value: webcryptoObj.subtle,
          configurable: true,
          writable: true,
        });
      }
    }
  }
}

/**
 * Installs MockResizeObserver on `globalThis.ResizeObserver` if not already defined.
 */
export function mockResizeObserver(): () => void {
  const original = globalThis.ResizeObserver;
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  return () => {
    globalThis.ResizeObserver = original;
    MockResizeObserver.clearInstances();
  };
}

/**
 * Installs MockIntersectionObserver on `globalThis.IntersectionObserver` if not already defined.
 */
export function mockIntersectionObserver(): () => void {
  const original = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver =
    MockIntersectionObserver as unknown as typeof IntersectionObserver;
  return () => {
    globalThis.IntersectionObserver = original;
    MockIntersectionObserver.clearInstances();
  };
}

/**
 * Installs MockMutationObserver on `globalThis.MutationObserver`.
 */
export function mockMutationObserver(): () => void {
  const original = globalThis.MutationObserver;
  globalThis.MutationObserver = MockMutationObserver as unknown as typeof MutationObserver;
  return () => {
    globalThis.MutationObserver = original;
    MockMutationObserver.clearInstances();
  };
}

/**
 * Installs MockPerformanceObserver on `globalThis.PerformanceObserver`.
 */
export function mockPerformanceObserver(): () => void {
  const original = globalThis.PerformanceObserver;
  globalThis.PerformanceObserver = MockPerformanceObserver as unknown as typeof PerformanceObserver;
  return () => {
    globalThis.PerformanceObserver = original;
    MockPerformanceObserver.clearInstances();
  };
}

/**
 * Installs MockBroadcastChannel on `globalThis.BroadcastChannel` if not already defined.
 */
export function mockBroadcastChannel(): () => void {
  const original = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = MockBroadcastChannel as unknown as typeof BroadcastChannel;
  return () => {
    globalThis.BroadcastChannel = original;
    MockBroadcastChannel.clearChannels();
  };
}

/**
 * Mocks HTMLCanvasElement 2D rendering context for headless tests.
 */
export function mockCanvas2D(): () => void {
  if (typeof HTMLCanvasElement === 'undefined') return () => {};

  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const mockContext = {
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    fillRect: () => {},
    clearRect: () => {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData: () => {},
    createImageData: () => ({ data: new Uint8ClampedArray(4) }),
    setTransform: () => {},
    drawImage: () => {},
    save: () => {},
    fillText: () => {},
    restore: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    closePath: () => {},
    stroke: () => {},
    translate: () => {},
    scale: () => {},
    rotate: () => {},
    arc: () => {},
    fill: () => {},
    measureText: () => ({ width: 0 }),
    transform: () => {},
    rect: () => {},
    clip: () => {},
  };

  HTMLCanvasElement.prototype.getContext = function () {
    return mockContext as unknown as RenderingContext;
  } as unknown as typeof HTMLCanvasElement.prototype.getContext;

  return () => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  };
}

/**
 * Mocks IndexedDB with a safe in-memory fallback factory for tests.
 */
export function mockIndexedDB(): () => void {
  const original = globalThis.indexedDB;
  if (typeof globalThis.indexedDB === 'undefined') {
    const mockFactory = createMockIndexedDB();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: mockFactory,
      configurable: true,
      writable: true,
    });
  }
  const originalKeyRange = globalThis.IDBKeyRange;
  if (typeof globalThis.IDBKeyRange === 'undefined') {
    Object.defineProperty(globalThis, 'IDBKeyRange', {
      value: {
        lowerBound: (lower: unknown) => ({ lower }),
        upperBound: (upper: unknown) => ({ upper }),
        bound: (lower: unknown, upper: unknown) => ({ lower, upper }),
        only: (value: unknown) => ({ lower: value, upper: value }),
      },
      configurable: true,
      writable: true,
    });
  }
  return () => {
    if (originalKeyRange !== undefined) {
      Object.defineProperty(globalThis, 'IDBKeyRange', {
        value: originalKeyRange,
        configurable: true,
        writable: true,
      });
    } else {
      // @ts-expect-error Safe deletion for mock restoration
      delete globalThis.IDBKeyRange;
    }
    if (original !== undefined) {
      Object.defineProperty(globalThis, 'indexedDB', {
        value: original,
        configurable: true,
        writable: true,
      });
    } else {
      // @ts-expect-error Safe deletion for mock restoration
      delete globalThis.indexedDB;
    }
  };
}

/**
 * Automatically sets up all common headless browser mocks (ResizeObserver,
 * IntersectionObserver, BroadcastChannel, WebCrypto, Canvas2D, IndexedDB).
 */
export function setupHeadlessBrowserMocks(options: HeadlessMocksOptions = {}): () => void {
  const cleanups: (() => void)[] = [];

  if (options.webCrypto ?? true) {
    mockWebCrypto();
  }
  if (options.resizeObserver ?? true) {
    cleanups.push(mockResizeObserver());
  }
  if (options.intersectionObserver ?? true) {
    cleanups.push(mockIntersectionObserver());
  }
  if (options.mutationObserver ?? false) {
    cleanups.push(mockMutationObserver());
  }
  if (options.performanceObserver ?? false) {
    cleanups.push(mockPerformanceObserver());
  }
  if (options.broadcastChannel ?? true) {
    cleanups.push(mockBroadcastChannel());
  }
  if (options.canvas2D ?? true) {
    cleanups.push(mockCanvas2D());
  }
  if (options.indexedDB ?? true) {
    cleanups.push(mockIndexedDB());
  }

  return () => {
    for (let i = cleanups.length - 1; i >= 0; i--) {
      cleanups[i]();
    }
  };
}
