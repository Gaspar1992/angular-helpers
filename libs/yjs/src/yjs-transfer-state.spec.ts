import {
  createEnvironmentInjector,
  EnvironmentInjector,
  makeStateKey,
  PLATFORM_ID,
  runInInjectionContext,
  TransferState,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  decodeYjsDocSnapshot,
  encodeYjsDocSnapshot,
  injectYjsTransferState,
  provideYjsTransferState,
  YJS_TRANSFER_STATE_ORIGIN,
} from '@angular-helpers/yjs/transfer-state';
import { provideYjsDoc, YJS_DOC, YjsDocService } from './yjs-provider.service';
import { yjsSignal } from './yjs-signal';
import { injectYjsUndoManager } from './yjs-undo';

function simulateSsrTransfer(serverTransferState: TransferState): Record<string, unknown> {
  const json = serverTransferState.toJson();
  return JSON.parse(json) as Record<string, unknown>;
}

describe('@angular-helpers/yjs/transfer-state', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  describe('encodeYjsDocSnapshot & decodeYjsDocSnapshot', () => {
    it('round-trips Y.Map, Y.Array, and Y.Text snapshots cleanly', () => {
      const sourceDoc = new Y.Doc();
      sourceDoc.getMap<unknown>('meta').set('title', 'Collaborative Spec');
      sourceDoc.getMap<unknown>('meta').set('count', 42);
      sourceDoc.getArray<string>('tags').push(['angular', 'ssr', 'yjs']);
      sourceDoc.getText('body').insert(0, 'Hello from SSR!');

      const encoded = encodeYjsDocSnapshot(sourceDoc);
      expect(typeof encoded).toBe('string');
      expect(encoded.length).toBeGreaterThan(0);

      const decoded = decodeYjsDocSnapshot(encoded);
      expect(decoded).toBeInstanceOf(Uint8Array);

      const targetDoc = new Y.Doc();
      Y.applyUpdate(targetDoc, decoded);

      expect(targetDoc.getMap('meta').get('title')).toBe('Collaborative Spec');
      expect(targetDoc.getMap('meta').get('count')).toBe(42);
      expect(targetDoc.getArray('tags').toArray()).toEqual(['angular', 'ssr', 'yjs']);
      expect(targetDoc.getText('body').toString()).toBe('Hello from SSR!');

      sourceDoc.destroy();
      targetDoc.destroy();
    });

    it('handles empty base64 string and all base64 padding cases (0, 1, and 2 "=")', () => {
      expect(decodeYjsDocSnapshot('')).toEqual(new Uint8Array(0));

      // Verify exact byte-for-byte round trips across lengths 1..15 to hit every padding remainder
      for (let len = 1; len <= 15; len += 1) {
        const doc = new Y.Doc();
        doc.getText('t').insert(0, 'a'.repeat(len));
        const encoded = encodeYjsDocSnapshot(doc);
        const decoded = decodeYjsDocSnapshot(encoded);
        const restored = new Y.Doc();
        Y.applyUpdate(restored, decoded);
        expect(restored.getText('t').toString()).toBe('a'.repeat(len));
        doc.destroy();
        restored.destroy();
      }
    });

    it('encodes and decodes large payloads (>150KB) without call-stack overflow', () => {
      const sourceDoc = new Y.Doc();
      const largeText = 'Angular-Yjs-SSR-Payload-'.repeat(8_000); // ~192KB
      sourceDoc.getText('large').insert(0, largeText);

      const encoded = encodeYjsDocSnapshot(sourceDoc);
      const decoded = decodeYjsDocSnapshot(encoded);

      expect(decoded.byteLength).toBeGreaterThan(150_000);

      const targetDoc = new Y.Doc();
      Y.applyUpdate(targetDoc, decoded);
      expect(targetDoc.getText('large').toString()).toBe(largeText);

      sourceDoc.destroy();
      targetDoc.destroy();
    });

    it('enforces maxBytes on encode and decode', () => {
      const doc = new Y.Doc();
      doc.getText('content').insert(0, 'x'.repeat(200));

      expect(() => encodeYjsDocSnapshot(doc, { maxBytes: 10 })).toThrow(/maxBytes/);
      expect(() => encodeYjsDocSnapshot(doc, { maxBytes: -1 })).toThrow(/maxBytes/);
      expect(() => encodeYjsDocSnapshot(doc, { maxBytes: Number.NaN })).toThrow(/maxBytes/);

      const encoded = encodeYjsDocSnapshot(doc);
      expect(() => decodeYjsDocSnapshot(encoded, { maxBytes: 10 })).toThrow(/maxBytes/);

      const decoded = decodeYjsDocSnapshot(encoded, { maxBytes: 10_000 });
      expect(decoded.byteLength).toBeGreaterThan(10);

      doc.destroy();
    });

    it('rejects non-string, invalid length, invalid characters, and malformed padding', () => {
      expect(() => decodeYjsDocSnapshot(123 as unknown as string)).toThrow(TypeError);
      expect(() => decodeYjsDocSnapshot('abc')).toThrow(/multiple of 4/);
      expect(() => decodeYjsDocSnapshot('!!!!')).toThrow(/unexpected character/);
      expect(() => decodeYjsDocSnapshot('AA\u0100A')).toThrow(/unexpected character/);
      expect(() => decodeYjsDocSnapshot('AB=C')).toThrow(/unexpected character/);
      expect(() => decodeYjsDocSnapshot('A===')).toThrow(/unexpected character/);
      expect(() => decodeYjsDocSnapshot('AA!=')).toThrow(/unexpected character/);
      expect(() => decodeYjsDocSnapshot('AA==AAAA')).toThrow(/unexpected character/);
    });
  });

  describe('SSR-to-browser round trip via injectYjsTransferState', () => {
    it('serializes on server via onSerialize and hydrates Y.Map, Y.Array, and Y.Text synchronously in browser', () => {
      // --- SERVER PHASE ---
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, TransferState, provideYjsDoc()],
      });

      const serverTransferState = TestBed.inject(TransferState);
      const serverDoc = TestBed.inject(YJS_DOC);

      const serverRef = TestBed.runInInjectionContext(() => injectYjsTransferState('yjs:doc:main'));

      // Mutate doc AFTER calling injectYjsTransferState to verify onSerialize captures latest state
      serverDoc.getMap<string>('meta').set('title', 'SSR Hydrated Title');
      serverDoc.getArray<number>('items').push([1, 2, 3]);
      serverDoc.getText('notes').insert(0, 'Initial server content');

      expect(serverRef.isHydrated()).toBe(false);
      expect(serverRef.error()).toBeNull();

      const serializedStore = simulateSsrTransfer(serverTransferState);
      expect(typeof serializedStore['yjs:doc:main']).toBe('string');

      TestBed.resetTestingModule();

      // --- BROWSER PHASE ---
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState, provideYjsDoc()],
      });

      const browserTransferState = TestBed.inject(TransferState);
      const stateKey = makeStateKey<string>('yjs:doc:main');
      browserTransferState.set(stateKey, serializedStore['yjs:doc:main'] as string);

      const browserDoc = TestBed.inject(YJS_DOC);
      const browserRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:doc:main'),
      );

      // Hydrated synchronously before yjsSignal reads initial value
      expect(browserRef.isHydrated()).toBe(true);
      expect(browserRef.error()).toBeNull();

      const titleSig = TestBed.runInInjectionContext(() =>
        yjsSignal<string>(browserDoc.getMap<string>('meta'), {
          key: 'title',
          initialValue: 'Fallback',
        }),
      );
      expect(titleSig()).toBe('SSR Hydrated Title');
      expect(browserDoc.getArray<number>('items').toArray()).toEqual([1, 2, 3]);
      expect(browserDoc.getText('notes').toString()).toBe('Initial server content');
    });

    it('removes the transfer key by default (removeOnRead: true) and retains it when removeOnRead: false', () => {
      const sourceDoc = new Y.Doc();
      sourceDoc.getMap('m').set('k', 'v');
      const payload = encodeYjsDocSnapshot(sourceDoc);
      sourceDoc.destroy();

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const transferState = TestBed.inject(TransferState);
      const keyRemove = makeStateKey<string>('yjs:remove');
      const keyRetain = makeStateKey<string>('yjs:retain');
      transferState.set(keyRemove, payload);
      transferState.set(keyRetain, payload);

      const doc1 = new Y.Doc();
      const doc2 = new Y.Doc();

      const ref1 = TestBed.runInInjectionContext(() =>
        injectYjsTransferState({ key: 'yjs:remove' }, doc1),
      );
      const ref2 = TestBed.runInInjectionContext(() =>
        injectYjsTransferState({ key: 'yjs:retain', removeOnRead: false }, doc2),
      );

      expect(ref1.isHydrated()).toBe(true);
      expect(transferState.hasKey(keyRemove)).toBe(false);

      expect(ref2.isHydrated()).toBe(true);
      expect(transferState.hasKey(keyRetain)).toBe(true);

      doc1.destroy();
      doc2.destroy();
    });

    it('tags hydrated updates with YJS_TRANSFER_STATE_ORIGIN, excludes them from UndoManager, and merges cleanly with remote updates', () => {
      const serverDoc = new Y.Doc();
      serverDoc.getMap<string>('meta').set('title', 'From SSR');
      serverDoc.getText('body').insert(0, 'Hello');
      const payload = encodeYjsDocSnapshot(serverDoc);

      // Simulate a remote peer (e.g., WebSocket / IndexedDB) that also started from serverDoc and added edits
      const remotePeerDoc = new Y.Doc();
      Y.applyUpdate(remotePeerDoc, Y.encodeStateAsUpdate(serverDoc));
      remotePeerDoc.getMap<string>('meta').set('author', 'Remote Peer');
      remotePeerDoc.getText('body').insert(5, ' World');
      const remoteUpdate = Y.encodeStateAsUpdate(remotePeerDoc);

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const transferState = TestBed.inject(TransferState);
      transferState.set(makeStateKey<string>('yjs:origin-test'), payload);

      const clientDoc = new Y.Doc();
      const origins: unknown[] = [];
      clientDoc.on('update', (_update: Uint8Array, origin: unknown) => {
        origins.push(origin);
      });

      const undoRef = TestBed.runInInjectionContext(() =>
        injectYjsUndoManager(clientDoc.getMap('meta')),
      );

      const transferRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:origin-test', clientDoc),
      );

      expect(transferRef.isHydrated()).toBe(true);
      expect(origins).toContain(YJS_TRANSFER_STATE_ORIGIN);
      // Hydration must not pollute undo stack
      expect(undoRef.canUndo()).toBe(false);

      // Client makes a local edit, then remote update arrives (simulating WebSocket / IndexedDB sync)
      clientDoc.getMap<string>('meta').set('localFlag', 'yes');
      expect(undoRef.canUndo()).toBe(true);

      Y.applyUpdate(clientDoc, remoteUpdate, 'remote-transport');

      // Both hydrated, local, and remote updates converge cleanly
      expect(clientDoc.getMap<string>('meta').get('title')).toBe('From SSR');
      expect(clientDoc.getMap<string>('meta').get('author')).toBe('Remote Peer');
      expect(clientDoc.getMap<string>('meta').get('localFlag')).toBe('yes');
      expect(clientDoc.getText('body').toString()).toBe('Hello World');

      serverDoc.destroy();
      remotePeerDoc.destroy();
      clientDoc.destroy();
    });

    it('supports custom transaction origin option', () => {
      const sourceDoc = new Y.Doc();
      sourceDoc.getText('t').insert(0, 'custom-origin');
      const payload = encodeYjsDocSnapshot(sourceDoc);
      sourceDoc.destroy();

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const transferState = TestBed.inject(TransferState);
      transferState.set(makeStateKey<string>('yjs:custom-origin'), payload);

      const customOrigin = Symbol('custom-ssr-origin');
      const targetDoc = new Y.Doc();
      const observedOrigins: unknown[] = [];
      targetDoc.on('update', (_u: Uint8Array, origin: unknown) => observedOrigins.push(origin));

      const ref = TestBed.runInInjectionContext(() =>
        injectYjsTransferState({ key: 'yjs:custom-origin', origin: customOrigin }, targetDoc),
      );

      expect(ref.isHydrated()).toBe(true);
      expect(observedOrigins).toEqual([customOrigin]);
      targetDoc.destroy();
    });
  });

  describe('provideYjsTransferState DI provider', () => {
    it('hydrates default YJS_DOC when wired alongside provideYjsDoc', () => {
      const sourceDoc = new Y.Doc();
      sourceDoc.getMap<string>('settings').set('theme', 'dark');
      const payload = encodeYjsDocSnapshot(sourceDoc);
      sourceDoc.destroy();

      const transferState = new TransferState();
      transferState.set(makeStateKey<string>('yjs:di-default'), payload);

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: TransferState, useValue: transferState },
          provideYjsDoc(),
          provideYjsTransferState('yjs:di-default'),
        ],
      });

      const doc = TestBed.inject(YJS_DOC);
      expect(doc.getMap<string>('settings').get('theme')).toBe('dark');
    });

    it('hydrates independent named rooms via docName and YjsDocService.getDoc', () => {
      const roomAServer = new Y.Doc();
      roomAServer.getText('doc').insert(0, 'Room A Content');
      const roomBServer = new Y.Doc();
      roomBServer.getText('doc').insert(0, 'Room B Content');

      const transferState = new TransferState();
      transferState.set(makeStateKey<string>('yjs:room-a'), encodeYjsDocSnapshot(roomAServer));
      transferState.set(makeStateKey<string>('yjs:room-b'), encodeYjsDocSnapshot(roomBServer));

      roomAServer.destroy();
      roomBServer.destroy();

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: TransferState, useValue: transferState },
          provideYjsTransferState('yjs:room-a', 'room-a'),
          provideYjsTransferState('yjs:room-b', 'room-b'),
        ],
      });

      const docService = TestBed.inject(YjsDocService);
      expect(docService.getDoc('room-a').getText('doc').toString()).toBe('Room A Content');
      expect(docService.getDoc('room-b').getText('doc').toString()).toBe('Room B Content');
    });

    it('serializes named room on server via provideYjsTransferState', () => {
      const transferState = new TransferState();

      TestBed.configureTestingModule({
        providers: [
          { provide: PLATFORM_ID, useValue: 'server' },
          { provide: TransferState, useValue: transferState },
          provideYjsTransferState('yjs:ssr-room', 'ssr-room'),
        ],
      });

      const docService = TestBed.inject(YjsDocService);
      docService.getDoc('ssr-room').getMap<string>('m').set('ready', 'true');

      const serialized = simulateSsrTransfer(transferState);
      expect(typeof serialized['yjs:ssr-room']).toBe('string');

      const restored = new Y.Doc();
      Y.applyUpdate(restored, decodeYjsDocSnapshot(serialized['yjs:ssr-room'] as string));
      expect(restored.getMap<string>('m').get('ready')).toBe('true');
      restored.destroy();
    });
  });

  describe('manual serialize(), hydrate(), injector option, and custom codecs', () => {
    it('supports manual serialize() on server and manual hydrate() in browser', () => {
      // Server manual serialize
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, TransferState],
      });

      const serverTs = TestBed.inject(TransferState);
      const serverDoc = new Y.Doc();
      serverDoc.getText('t').insert(0, 'Manual snapshot');

      const serverRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:manual', serverDoc),
      );
      expect(serverRef.serialize()).toBe(true);
      expect(serverRef.hydrate()).toBe(false); // no-op on server
      expect(serverTs.hasKey(makeStateKey<string>('yjs:manual'))).toBe(true);
      const saved = serverTs.get(makeStateKey<string>('yjs:manual'), '');

      TestBed.resetTestingModule();

      // Browser manual hydrate (key added after initial call)
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const browserTs = TestBed.inject(TransferState);
      const browserDoc = new Y.Doc();
      const browserRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:manual', browserDoc),
      );

      expect(browserRef.isHydrated()).toBe(false);
      expect(browserRef.serialize()).toBe(false); // no-op in browser

      browserTs.set(makeStateKey<string>('yjs:manual'), saved);
      expect(browserRef.hydrate()).toBe(true);
      expect(browserRef.isHydrated()).toBe(true);
      expect(browserDoc.getText('t').toString()).toBe('Manual snapshot');

      serverDoc.destroy();
      browserDoc.destroy();
    });

    it('supports calling injectYjsTransferState outside an injection context via options.injector', () => {
      const sourceDoc = new Y.Doc();
      sourceDoc.getText('t').insert(0, 'Via injector');
      const payload = encodeYjsDocSnapshot(sourceDoc);
      sourceDoc.destroy();

      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const transferState = TestBed.inject(TransferState);
      transferState.set(makeStateKey<string>('yjs:ext-inj'), payload);

      const injector = TestBed.inject(EnvironmentInjector);
      const targetDoc = new Y.Doc();

      // Called outside runInInjectionContext using options.injector
      const ref = injectYjsTransferState({ key: 'yjs:ext-inj', injector }, targetDoc);
      expect(ref.isHydrated()).toBe(true);
      expect(targetDoc.getText('t').toString()).toBe('Via injector');
      targetDoc.destroy();
    });

    it('supports custom serialize and deserialize hooks', () => {
      // Server with number[] custom codec
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, TransferState],
      });

      const serverTs = TestBed.inject(TransferState);
      const serverDoc = new Y.Doc();
      serverDoc.getMap<number>('nums').set('answer', 42);

      TestBed.runInInjectionContext(() =>
        injectYjsTransferState<number[]>(
          {
            key: 'yjs:custom-codec',
            serialize: (doc) => Array.from(Y.encodeStateAsUpdate(doc)),
          },
          serverDoc,
        ),
      );

      const serialized = simulateSsrTransfer(serverTs);
      expect(Array.isArray(serialized['yjs:custom-codec'])).toBe(true);

      TestBed.resetTestingModule();

      // Browser with matching custom deserialize
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const browserTs = TestBed.inject(TransferState);
      browserTs.set(
        makeStateKey<number[]>('yjs:custom-codec'),
        serialized['yjs:custom-codec'] as number[],
      );

      const browserDoc = new Y.Doc();
      const browserRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState<number[]>(
          {
            key: 'yjs:custom-codec',
            deserialize: (raw) => new Uint8Array(raw),
          },
          browserDoc,
        ),
      );

      expect(browserRef.isHydrated()).toBe(true);
      expect(browserRef.error()).toBeNull();
      expect(browserDoc.getMap<number>('nums').get('answer')).toBe(42);

      serverDoc.destroy();
      browserDoc.destroy();
    });
  });

  describe('graceful fallbacks and error handling', () => {
    it('falls back safely without throwing when TransferState is not provided', () => {
      const parent = TestBed.inject(EnvironmentInjector);
      const child = createEnvironmentInjector(
        [
          { provide: PLATFORM_ID, useValue: 'browser' },
          { provide: TransferState, useValue: null },
        ],
        parent,
      );

      const doc = new Y.Doc();
      const ref = runInInjectionContext(child, () => injectYjsTransferState('yjs:missing-ts', doc));

      expect(ref.isHydrated()).toBe(false);
      expect(ref.error()).toBeNull();
      expect(ref.hydrate()).toBe(false);
      expect(ref.serialize()).toBe(false);

      doc.destroy();
      child.destroy();
    });

    it('falls back safely when doc is null or transfer key is absent', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const nullDocRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:null-doc', null),
      );
      expect(nullDocRef.isHydrated()).toBe(false);
      expect(nullDocRef.error()).toBeNull();
      expect(nullDocRef.hydrate()).toBe(false);
      expect(nullDocRef.serialize()).toBe(false);

      const doc = new Y.Doc();
      const absentRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:not-present', doc),
      );
      expect(absentRef.isHydrated()).toBe(false);
      expect(absentRef.error()).toBeNull();
      doc.destroy();
    });

    it('falls back safely and sets error signal when base64 payload is corrupt', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const transferState = TestBed.inject(TransferState);
      transferState.set(makeStateKey<string>('yjs:corrupt-b64'), 'not-valid-base64!!!');

      const doc = new Y.Doc();
      const ref = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:corrupt-b64', doc),
      );

      expect(ref.isHydrated()).toBe(false);
      expect(ref.error()).toBeInstanceOf(Error);
      doc.destroy();
    });

    it('falls back safely and sets error signal when payload is valid base64 but invalid Yjs binary', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const transferState = TestBed.inject(TransferState);
      // Valid base64 ("////") decoding to [255, 255, 255] which is invalid Yjs update binary
      transferState.set(makeStateKey<string>('yjs:corrupt-yjs'), '////');

      const doc = new Y.Doc();
      const ref = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:corrupt-yjs', doc),
      );

      expect(ref.isHydrated()).toBe(false);
      expect(ref.error()).toBeInstanceOf(Error);
      doc.destroy();
    });

    it('falls back safely when payload is non-string or null/undefined', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const transferState = TestBed.inject(TransferState);
      transferState.set(makeStateKey<unknown>('yjs:non-string'), { invalid: true });
      transferState.set(makeStateKey<unknown>('yjs:null-val'), null);

      const doc = new Y.Doc();
      const ref1 = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:non-string', doc),
      );
      expect(ref1.isHydrated()).toBe(false);
      expect(ref1.error()).toBeInstanceOf(Error);

      const ref2 = TestBed.runInInjectionContext(() => injectYjsTransferState('yjs:null-val', doc));
      expect(ref2.isHydrated()).toBe(false);
      expect(ref2.error()).toBeNull();
      doc.destroy();
    });

    it('falls back safely when payload exceeds maxBytes on server and browser', () => {
      // Server side: exceeds maxBytes -> omits key from TransferState without throwing
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, TransferState],
      });

      const serverTs = TestBed.inject(TransferState);
      const serverDoc = new Y.Doc();
      serverDoc.getText('big').insert(0, 'A'.repeat(500));

      const serverRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState({ key: 'yjs:too-big', maxBytes: 16 }, serverDoc),
      );

      // Manual serialize fails gracefully
      expect(serverRef.serialize()).toBe(false);
      expect(serverRef.error()).toBeInstanceOf(Error);
      expect(serverRef.error()?.message).toMatch(/maxBytes/);

      // onSerialize omits key cleanly during toJson()
      const serialized = simulateSsrTransfer(serverTs);
      expect(serialized['yjs:too-big']).toBeUndefined();

      const fullPayload = encodeYjsDocSnapshot(serverDoc);
      serverDoc.destroy();
      TestBed.resetTestingModule();

      // Browser side: payload exceeds maxBytes -> skips hydration and records error
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const browserTs = TestBed.inject(TransferState);
      browserTs.set(makeStateKey<string>('yjs:too-big'), fullPayload);

      const browserDoc = new Y.Doc();
      const browserRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState({ key: 'yjs:too-big', maxBytes: 16 }, browserDoc),
      );

      expect(browserRef.isHydrated()).toBe(false);
      expect(browserRef.error()).toBeInstanceOf(Error);
      expect(browserRef.error()?.message).toMatch(/maxBytes/);
      expect(browserDoc.getText('big').toString()).toBe('');
      browserDoc.destroy();
    });

    it('handles custom codec errors and invalid return values gracefully', () => {
      // Server custom serializer throwing non-Error
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, TransferState],
      });

      const serverTs = TestBed.inject(TransferState);
      const serverDoc = new Y.Doc();
      const serverRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState(
          {
            key: 'yjs:bad-ser',
            serialize: () => {
              throw 'custom string error';
            },
          },
          serverDoc,
        ),
      );

      expect(serverRef.serialize()).toBe(false);
      expect(serverRef.error()?.message).toBe('custom string error');
      expect(simulateSsrTransfer(serverTs)['yjs:bad-ser']).toBeUndefined();

      // Server TransferState.set throwing
      const setSpy = vi.spyOn(serverTs, 'set').mockImplementation(() => {
        throw 404;
      });
      const serverRef2 = TestBed.runInInjectionContext(() =>
        injectYjsTransferState('yjs:set-err', serverDoc),
      );
      expect(serverRef2.serialize()).toBe(false);
      expect(serverRef2.error()?.message).toBe('Failed to write Yjs snapshot to TransferState');
      setSpy.mockRestore();

      serverDoc.destroy();
      TestBed.resetTestingModule();

      // Browser custom deserializer returning non-Uint8Array
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'browser' }, TransferState],
      });

      const browserTs = TestBed.inject(TransferState);
      browserTs.set(makeStateKey<string>('yjs:bad-deser'), 'payload');

      const browserDoc = new Y.Doc();
      const browserRef = TestBed.runInInjectionContext(() =>
        injectYjsTransferState(
          {
            key: 'yjs:bad-deser',
            deserialize: () => 'not-a-uint8array' as unknown as Uint8Array,
          },
          browserDoc,
        ),
      );

      expect(browserRef.isHydrated()).toBe(false);
      expect(browserRef.error()).toBeInstanceOf(TypeError);
      browserDoc.destroy();
    });
  });
});
