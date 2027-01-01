import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  injectYjsBroadcastChannel,
  YJS_BROADCAST_CHANNEL_ORIGIN,
} from '@angular-helpers/yjs/broadcast-channel';
import { provideYjsDoc, YJS_DOC, YjsDocService } from './yjs-provider.service';

class MockBroadcastChannel {
  static channels = new Map<string, Set<MockBroadcastChannel>>();
  static instances: MockBroadcastChannel[] = [];

  readonly name: string;
  closed = false;
  closeCalls = 0;
  postMessageCalls: unknown[] = [];

  private readonly messageListeners = new Set<(event: MessageEvent) => void>();
  private readonly messageErrorListeners = new Set<(event: MessageEvent) => void>();

  constructor(name: string) {
    this.name = name;
    let peers = MockBroadcastChannel.channels.get(name);
    if (!peers) {
      peers = new Set();
      MockBroadcastChannel.channels.set(name, peers);
    }
    peers.add(this);
    MockBroadcastChannel.instances.push(this);
  }

  static reset(): void {
    MockBroadcastChannel.channels.clear();
    MockBroadcastChannel.instances = [];
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (typeof listener !== 'function') {
      return;
    }
    if (type === 'message') {
      this.messageListeners.add(listener as (event: MessageEvent) => void);
    } else if (type === 'messageerror') {
      this.messageErrorListeners.add(listener as (event: MessageEvent) => void);
    }
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (typeof listener !== 'function') {
      return;
    }
    if (type === 'message') {
      this.messageListeners.delete(listener as (event: MessageEvent) => void);
    } else if (type === 'messageerror') {
      this.messageErrorListeners.delete(listener as (event: MessageEvent) => void);
    }
  }

  postMessage(message: unknown): void {
    if (this.closed) {
      throw new Error('Cannot postMessage on a closed BroadcastChannel');
    }
    this.postMessageCalls.push(message);
    const peers = MockBroadcastChannel.channels.get(this.name);
    if (!peers) {
      return;
    }
    for (const peer of Array.from(peers)) {
      if (peer === this || peer.closed) {
        continue;
      }
      const event = { data: message } as MessageEvent;
      for (const listener of Array.from(peer.messageListeners)) {
        listener(event);
      }
    }
  }

  dispatchRawMessage(data: unknown): void {
    const event = { data } as MessageEvent;
    for (const listener of Array.from(this.messageListeners)) {
      listener(event);
    }
  }

  dispatchMessageError(): void {
    const event = {} as MessageEvent;
    for (const listener of Array.from(this.messageErrorListeners)) {
      listener(event);
    }
  }

  close(): void {
    this.closed = true;
    this.closeCalls += 1;
    const peers = MockBroadcastChannel.channels.get(this.name);
    peers?.delete(this);
    if (peers && peers.size === 0) {
      MockBroadcastChannel.channels.delete(this.name);
    }
  }

  get listenerCount(): number {
    return this.messageListeners.size + this.messageErrorListeners.size;
  }
}

describe('injectYjsBroadcastChannel', () => {
  let injector: EnvironmentInjector;

  beforeEach(() => {
    MockBroadcastChannel.reset();
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
    injector = createEnvironmentInjector([YjsDocService]);
  });

  afterEach(() => {
    injector.destroy();
    MockBroadcastChannel.reset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should synchronize incremental edits between two Y.Doc instances without infinite update loops', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const updateCountsA = vi.fn();
    const updateCountsB = vi.fn();
    docA.on('update', updateCountsA);
    docB.on('update', updateCountsB);

    const injectorA = createEnvironmentInjector([YjsDocService]);
    const injectorB = createEnvironmentInjector([YjsDocService]);

    const refA = runInInjectionContext(injectorA, () =>
      injectYjsBroadcastChannel('offline-room', docA),
    );
    const refB = runInInjectionContext(injectorB, () =>
      injectYjsBroadcastChannel('offline-room', docB),
    );

    expect(refA.isSupported).toBe(true);
    expect(refA.isConnected()).toBe(true);
    expect(refB.isConnected()).toBe(true);
    expect(refA.error()).toBeNull();
    expect(refB.error()).toBeNull();

    docA.getText('content').insert(0, 'Hello from Tab A');
    expect(docB.getText('content').toString()).toBe('Hello from Tab A');
    expect(refA.lastSyncTime()).toBeTypeOf('number');
    expect(refB.lastSyncTime()).toBeTypeOf('number');

    // Verify no echo loop: each doc received exactly one update event for the edit
    expect(updateCountsA).toHaveBeenCalledTimes(1);
    expect(updateCountsB).toHaveBeenCalledTimes(1);
    expect(updateCountsB.mock.calls[0][1]).toBe(YJS_BROADCAST_CHANNEL_ORIGIN);

    // Edit from Tab B propagates back to Tab A cleanly
    docB.getMap<string>('meta').set('title', 'Draft 2');
    expect(docA.getMap<string>('meta').get('title')).toBe('Draft 2');
    expect(updateCountsA).toHaveBeenCalledTimes(2);
    expect(updateCountsA.mock.calls[1][1]).toBe(YJS_BROADCAST_CHANNEL_ORIGIN);
    expect(updateCountsB).toHaveBeenCalledTimes(2);

    injectorA.destroy();
    injectorB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('should catch up a newly joined Y.Doc via state-vector handshake (sync-request / sync-response)', () => {
    const docA = new Y.Doc();
    docA.getText('notes').insert(0, 'Existing offline edits');
    docA.getMap<number>('counters').set('count', 42);

    const injectorA = createEnvironmentInjector([YjsDocService]);
    const refA = runInInjectionContext(injectorA, () =>
      injectYjsBroadcastChannel('catchup-room', docA),
    );

    // Tab B joins later with an empty Y.Doc
    const docB = new Y.Doc();
    const injectorB = createEnvironmentInjector([YjsDocService]);
    const refB = runInInjectionContext(injectorB, () =>
      injectYjsBroadcastChannel('catchup-room', docB),
    );

    expect(docB.getText('notes').toString()).toBe('Existing offline edits');
    expect(docB.getMap<number>('counters').get('count')).toBe(42);
    expect(refA.lastSyncTime()).toBeTypeOf('number');
    expect(refB.lastSyncTime()).toBeTypeOf('number');

    injectorA.destroy();
    injectorB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('should support manual requestSync() when syncOnConnect is false', () => {
    const docA = new Y.Doc();
    docA.getText('notes').insert(0, 'Manual sync content');

    const injectorA = createEnvironmentInjector([YjsDocService]);
    runInInjectionContext(injectorA, () => injectYjsBroadcastChannel('manual-sync', docA));

    const docB = new Y.Doc();
    const injectorB = createEnvironmentInjector([YjsDocService]);
    const refB = runInInjectionContext(injectorB, () =>
      injectYjsBroadcastChannel('manual-sync', docB, { syncOnConnect: false }),
    );

    expect(docB.getText('notes').toString()).toBe('');

    refB.requestSync();
    expect(docB.getText('notes').toString()).toBe('Manual sync content');

    injectorA.destroy();
    injectorB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('should resolve doc default in priority order: explicit doc > YJS_DOC > YjsDocService.doc', () => {
    const docService = injector.get(YjsDocService);
    const peerDoc = new Y.Doc();
    const peerInjector = createEnvironmentInjector([YjsDocService]);

    // 1. Default to YjsDocService.doc when no YJS_DOC is provided
    runInInjectionContext(injector, () => {
      injectYjsBroadcastChannel('default-doc-room');
    });
    runInInjectionContext(peerInjector, () => {
      injectYjsBroadcastChannel('default-doc-room', peerDoc);
    });

    docService.doc.getText('t').insert(0, 'from-service');
    expect(peerDoc.getText('t').toString()).toBe('from-service');

    // 2. Prefer scoped YJS_DOC over YjsDocService.doc
    const scopedInjector = createEnvironmentInjector([provideYjsDoc('scoped-room')], injector);
    const scopedDoc = scopedInjector.get(YJS_DOC);
    const scopedPeerDoc = new Y.Doc();
    const scopedPeerInjector = createEnvironmentInjector([YjsDocService]);

    runInInjectionContext(scopedInjector, () => {
      injectYjsBroadcastChannel('scoped-channel');
    });
    runInInjectionContext(scopedPeerInjector, () => {
      injectYjsBroadcastChannel('scoped-channel', scopedPeerDoc);
    });

    scopedDoc.getText('s').insert(0, 'from-token');
    expect(scopedPeerDoc.getText('s').toString()).toBe('from-token');

    scopedInjector.destroy();
    scopedPeerInjector.destroy();
    peerInjector.destroy();
    peerDoc.destroy();
    scopedPeerDoc.destroy();
  });

  it('should tear down previous channel and bind new one when reactive channelName or doc Signal changes', () => {
    const channelNameSig = signal<string | null>('room-1');
    const doc1 = new Y.Doc();
    const doc2 = new Y.Doc();
    const docSig = signal<Y.Doc | null>(doc1);

    const peer1 = new Y.Doc();
    const peer2 = new Y.Doc();
    const peerInjector = createEnvironmentInjector([YjsDocService]);
    runInInjectionContext(peerInjector, () => {
      injectYjsBroadcastChannel('room-1', peer1);
      injectYjsBroadcastChannel('room-2', peer2);
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectYjsBroadcastChannel(channelNameSig, docSig),
    );
    TestBed.tick();

    expect(ref.isConnected()).toBe(true);
    const firstChannel = MockBroadcastChannel.instances.find(
      (ch) => ch.name === 'room-1' && !ch.closed && ch !== MockBroadcastChannel.instances[0],
    )!;
    expect(firstChannel).toBeDefined();

    doc1.getText('a').insert(0, 'in-room-1');
    expect(peer1.getText('a').toString()).toBe('in-room-1');

    // Switch channelName signal to room-2
    channelNameSig.set('room-2');
    TestBed.tick();

    expect(firstChannel.closed).toBe(true);
    expect(firstChannel.listenerCount).toBe(0);
    expect(ref.isConnected()).toBe(true);

    doc1.getText('a').insert(doc1.getText('a').length, '!');
    // Old peer1 should NOT receive new edits; peer2 receives them
    expect(peer1.getText('a').toString()).toBe('in-room-1');
    expect(peer2.getText('a').toString()).toBe('in-room-1!');

    // Switch doc signal to doc2
    docSig.set(doc2);
    TestBed.tick();

    doc1.getText('a').insert(0, 'ignored-');
    expect(peer2.getText('a').toString()).toBe('in-room-1!');

    doc2.getText('b').insert(0, 'from-doc2');
    expect(peer2.getText('b').toString()).toBe('from-doc2');

    // Pause by setting channelName to null
    channelNameSig.set(null);
    TestBed.tick();
    expect(ref.isConnected()).toBe(false);

    // Calling connect while paused is a no-op
    ref.connect();
    expect(ref.isConnected()).toBe(false);

    peerInjector.destroy();
    doc1.destroy();
    doc2.destroy();
    peer1.destroy();
    peer2.destroy();
  });

  it('should support getter functions for channelName and doc', () => {
    const roomSig = signal('getter-room');
    const doc = new Y.Doc();
    const peerDoc = new Y.Doc();

    const peerInjector = createEnvironmentInjector([YjsDocService]);
    runInInjectionContext(peerInjector, () => {
      injectYjsBroadcastChannel('getter-room', peerDoc);
    });

    const ref = TestBed.runInInjectionContext(() =>
      injectYjsBroadcastChannel(
        () => roomSig(),
        () => doc,
      ),
    );
    TestBed.tick();

    expect(ref.isConnected()).toBe(true);
    doc.getText('g').insert(0, 'via-getter');
    expect(peerDoc.getText('g').toString()).toBe('via-getter');

    peerInjector.destroy();
    doc.destroy();
    peerDoc.destroy();
  });

  it('should detach Y.Doc listeners and close BroadcastChannel on DestroyRef teardown', () => {
    const doc = new Y.Doc();
    const docOffSpy = vi.spyOn(doc, 'off');
    const localInjector = createEnvironmentInjector([YjsDocService]);

    const ref = runInInjectionContext(localInjector, () =>
      injectYjsBroadcastChannel('cleanup-room', doc),
    );

    expect(ref.isConnected()).toBe(true);
    const channel = MockBroadcastChannel.instances[0];
    expect(channel.closed).toBe(false);
    expect(channel.listenerCount).toBe(2);

    localInjector.destroy();

    expect(ref.isConnected()).toBe(false);
    expect(channel.closed).toBe(true);
    expect(channel.closeCalls).toBe(1);
    expect(channel.listenerCount).toBe(0);
    expect(docOffSpy).toHaveBeenCalledWith('update', expect.any(Function));

    // Subsequent edits and lifecycle calls after destroy are no-ops
    const postCallsBefore = channel.postMessageCalls.length;
    doc.getText('after').insert(0, 'should-not-broadcast');
    expect(channel.postMessageCalls.length).toBe(postCallsBefore);

    ref.connect();
    ref.requestSync();
    expect(ref.isConnected()).toBe(false);

    doc.destroy();
  });

  it('should support options.connect = false, manual connect(), disconnect(), and custom origin', () => {
    const customOrigin = Symbol('custom-bc-origin');
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const originsB: unknown[] = [];
    docB.on('update', (_u, origin) => originsB.push(origin));

    const injectorA = createEnvironmentInjector([YjsDocService]);
    const injectorB = createEnvironmentInjector([YjsDocService]);

    const refA = runInInjectionContext(injectorA, () =>
      injectYjsBroadcastChannel('manual-room', docA, { connect: false }),
    );
    const refB = runInInjectionContext(injectorB, () =>
      injectYjsBroadcastChannel('manual-room', docB, { origin: customOrigin }),
    );

    expect(refA.isConnected()).toBe(false);
    expect(refB.isConnected()).toBe(true);

    // Edits while disconnected do not propagate
    docA.getText('x').insert(0, 'before-connect');
    expect(docB.getText('x').toString()).toBe('');

    // Calling requestSync while disconnected is a no-op
    refA.requestSync();

    // Connect manually
    refA.connect();
    expect(refA.isConnected()).toBe(true);
    // Calling connect again when already connected is a no-op
    refA.connect();

    docA.getText('x').insert(docA.getText('x').length, '-live');
    expect(docB.getText('x').toString()).toBe('before-connect-live');
    expect(originsB).toContain(customOrigin);

    // Disconnect manually
    refA.disconnect();
    expect(refA.isConnected()).toBe(false);
    docA.getText('x').insert(0, 'offline-');
    expect(docB.getText('x').toString()).toBe('before-connect-live');

    injectorA.destroy();
    injectorB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('should return an inert ref without throwing in SSR (PLATFORM_ID = server)', () => {
    const serverInjector = createEnvironmentInjector([
      { provide: PLATFORM_ID, useValue: 'server' },
      YjsDocService,
    ]);

    const ref = runInInjectionContext(serverInjector, () => injectYjsBroadcastChannel('ssr-room'));

    expect(ref.isSupported).toBe(false);
    expect(ref.isConnected()).toBe(false);
    expect(ref.lastSyncTime()).toBeNull();
    expect(ref.error()).toBeNull();
    expect(MockBroadcastChannel.instances.length).toBe(0);

    // Inert lifecycle methods must not throw
    expect(() => {
      ref.connect();
      ref.requestSync();
      ref.disconnect();
    }).not.toThrow();

    serverInjector.destroy();
  });

  it('should return an inert ref without throwing when BroadcastChannel global is unavailable', () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    const ref = runInInjectionContext(injector, () => injectYjsBroadcastChannel('no-bc-room'));

    expect(ref.isSupported).toBe(false);
    expect(ref.isConnected()).toBe(false);
    expect(ref.lastSyncTime()).toBeNull();
    expect(ref.error()).toBeNull();
  });

  it('should capture BroadcastChannel constructor, postMessage, messageerror, and applyUpdate errors in error signal', () => {
    // 1. Constructor throws
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        constructor() {
          throw new Error('BroadcastChannel blocked');
        }
      },
    );

    const doc1 = new Y.Doc();
    const ref1 = runInInjectionContext(injector, () =>
      injectYjsBroadcastChannel('blocked-room', doc1),
    );
    expect(ref1.isConnected()).toBe(false);
    expect(ref1.error()?.message).toBe('BroadcastChannel blocked');
    doc1.destroy();

    // 2. messageerror, malformed messages, ArrayBuffer/DataView payloads, and corrupt updates
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
    MockBroadcastChannel.reset();
    const doc2 = new Y.Doc();
    const ref2 = runInInjectionContext(injector, () =>
      injectYjsBroadcastChannel('error-room', doc2, { syncOnConnect: false }),
    );
    const ch = MockBroadcastChannel.instances[0];

    // Malformed / irrelevant messages are ignored silently
    ch.dispatchRawMessage(null);
    ch.dispatchRawMessage('string-payload');
    ch.dispatchRawMessage({ type: 'unknown' });
    ch.dispatchRawMessage({ type: 'update', update: 'not-bytes' });
    ch.dispatchRawMessage({ type: 'sync-request', stateVector: 123 });
    expect(ref2.error()).toBeNull();

    // Valid ArrayBuffer & Int8Array payloads are accepted
    const srcDoc = new Y.Doc();
    srcDoc.getText('buf').insert(0, 'from-ab');
    const rawUpdate = Y.encodeStateAsUpdate(srcDoc);
    ch.dispatchRawMessage({
      type: 'update',
      update: rawUpdate.buffer.slice(
        rawUpdate.byteOffset,
        rawUpdate.byteOffset + rawUpdate.byteLength,
      ),
    });
    expect(doc2.getText('buf').toString()).toBe('from-ab');

    const srcDoc2 = new Y.Doc();
    srcDoc2.getText('dv').insert(0, 'from-view');
    const rawUpdate2 = Y.encodeStateAsUpdate(srcDoc2);
    ch.dispatchRawMessage({
      type: 'sync-response',
      update: new DataView(rawUpdate2.buffer, rawUpdate2.byteOffset, rawUpdate2.byteLength),
    });
    expect(doc2.getText('dv').toString()).toBe('from-view');

    // messageerror event populates error signal
    ch.dispatchMessageError();
    expect(ref2.error()?.message).toContain('deserialize');

    // Corrupt update triggers Y.applyUpdate catch
    ch.dispatchRawMessage({ type: 'update', update: new Uint8Array([255, 255, 255, 255]) });
    expect(ref2.error()).toBeInstanceOf(Error);

    // postMessage error populates error signal
    vi.spyOn(ch, 'postMessage').mockImplementation(() => {
      throw 'post failed';
    });
    doc2.getText('err').insert(0, 'trigger');
    expect(ref2.error()?.message).toBe('post failed');

    // Non-string, non-Error throw falls back to default message
    vi.spyOn(ch, 'postMessage').mockImplementation(() => {
      throw 404;
    });
    doc2.getText('err2').insert(0, 'trigger2');
    expect(ref2.error()?.message).toBe('Failed to post BroadcastChannel message');

    // Corrupt stateVector in sync-request triggers encodeStateAsUpdate catch
    ch.dispatchRawMessage({
      type: 'sync-request',
      stateVector: new Uint8Array([255, 255, 255, 255]),
    });
    expect(ref2.error()).toBeInstanceOf(Error);

    doc2.destroy();
    srcDoc.destroy();
    srcDoc2.destroy();
  });

  it('should converge bidirectionally when both tabs have prior edits and skip redundant replies when already synced', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    docA.getText('a').insert(0, 'tab-a');
    docB.getText('b').insert(0, 'tab-b');

    const injectorA = createEnvironmentInjector([YjsDocService]);
    const injectorB = createEnvironmentInjector([YjsDocService]);

    const refA = runInInjectionContext(injectorA, () =>
      injectYjsBroadcastChannel('bidir-room', docA),
    );
    const refB = runInInjectionContext(injectorB, () =>
      injectYjsBroadcastChannel('bidir-room', docB),
    );

    expect(docA.getText('a').toString()).toBe('tab-a');
    expect(docA.getText('b').toString()).toBe('tab-b');
    expect(docB.getText('a').toString()).toBe('tab-a');
    expect(docB.getText('b').toString()).toBe('tab-b');

    // Already converged: calling requestSync() sends sync-request, peer sees identical stateVector and sends no reply
    const chA = MockBroadcastChannel.instances[0];
    const chB = MockBroadcastChannel.instances[1];
    const postsBeforeA = chA.postMessageCalls.length;
    const postsBeforeB = chB.postMessageCalls.length;

    refA.requestSync();
    expect(chA.postMessageCalls.length).toBe(postsBeforeA + 1);
    expect(chB.postMessageCalls.length).toBe(postsBeforeB);

    refB.disconnect();
    injectorA.destroy();
    injectorB.destroy();
    docA.destroy();
    docB.destroy();
  });
});
