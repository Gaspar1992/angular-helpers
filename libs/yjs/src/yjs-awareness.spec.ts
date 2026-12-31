import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  Awareness,
  encodeAwarenessUpdate,
  applyAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';
import { injectYjsAwareness } from '@angular-helpers/yjs/awareness';
import { injectYjsWebsocket } from '@angular-helpers/yjs/websocket';
import { YjsDocService } from './yjs-provider.service';

describe('injectYjsAwareness', () => {
  let doc: Y.Doc;
  let awareness: Awareness;
  let injector: EnvironmentInjector;

  beforeEach(() => {
    doc = new Y.Doc();
    awareness = new Awareness(doc);
    injector = createEnvironmentInjector([]);
  });

  afterEach(() => {
    if (!injector.destroyed) {
      injector.destroy();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should initialize local state and reactive signals', () => {
    runInInjectionContext(injector, () => {
      const pres = injectYjsAwareness<{ name: string; color: string }>(awareness, {
        name: 'Gaspar',
        color: '#ff0000',
      });

      expect(pres.localState()).toEqual({ name: 'Gaspar', color: '#ff0000' });
      expect(pres.users()).toHaveLength(1);
      expect(pres.users()[0]).toEqual({
        clientID: awareness.clientID,
        state: { name: 'Gaspar', color: '#ff0000' },
        isLocal: true,
      });
      expect(pres.remoteUsers()).toHaveLength(0);
    });
  });

  it('should update local state via setLocalState and patchLocalState', () => {
    runInInjectionContext(injector, () => {
      const pres = injectYjsAwareness<{ name: string; cursor?: { x: number; y: number } }>(
        awareness,
        {
          name: 'User 1',
        },
      );

      pres.patchLocalState({ cursor: { x: 10, y: 20 } });
      expect(pres.localState()).toEqual({ name: 'User 1', cursor: { x: 10, y: 20 } });

      pres.setLocalState({ name: 'Updated User' });
      expect(pres.localState()).toEqual({ name: 'Updated User' });
    });
  });

  it('should patch local state when initial state is undefined', () => {
    runInInjectionContext(injector, () => {
      const pres = injectYjsAwareness<{ name?: string }>(awareness);
      expect(pres.localState()).toEqual({});

      pres.patchLocalState({ name: 'Patched User' });
      expect(pres.localState()).toEqual({ name: 'Patched User' });
    });
  });

  it('should update users signal when remote clients change awareness state', () => {
    const doc2 = new Y.Doc();
    const remoteAwareness = new Awareness(doc2);

    runInInjectionContext(injector, () => {
      const pres = injectYjsAwareness<{ name: string }>(
        awareness,
        { name: 'Local User' },
        { throttleMs: 0, batching: 'none' },
      );

      // Simulate remote user joining awareness
      remoteAwareness.setLocalState({ name: 'Remote User' });
      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
        'remote',
      );

      expect(pres.users()).toHaveLength(2);
      expect(pres.remoteUsers()).toHaveLength(1);
      expect(pres.remoteUsers()[0].state).toEqual({ name: 'Remote User' });
    });
  });

  it('should re-announce local presence when document becomes visible', () => {
    runInInjectionContext(injector, () => {
      const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');
      injectYjsAwareness<{ name: string }>(
        awareness,
        { name: 'Gaspar' },
        { autoResyncOnVisibility: true },
      );

      // Simulate visibilitychange event
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });

      document.dispatchEvent(new Event('visibilitychange'));
      expect(setLocalStateSpy).toHaveBeenCalled();
    });
  });

  it('should clean up awareness listeners and reset local state on DestroyRef', () => {
    const offSpy = vi.spyOn(awareness, 'off');
    const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');

    runInInjectionContext(injector, () => {
      injectYjsAwareness<{ name: string }>(
        awareness,
        { name: 'Cleanup User' },
        { clearOnDestroy: true },
      );
    });

    injector.destroy();

    expect(offSpy).toHaveBeenCalledWith('change', expect.any(Function));
    expect(setLocalStateSpy).toHaveBeenCalledWith(null);
  });

  it('should not clear local state on DestroyRef when clearOnDestroy is false', () => {
    runInInjectionContext(injector, () => {
      injectYjsAwareness<{ name: string }>(
        awareness,
        { name: 'Persisted User' },
        { clearOnDestroy: false, autoResyncOnVisibility: false },
      );
    });

    const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');
    injector.destroy();

    expect(setLocalStateSpy).not.toHaveBeenCalledWith(null);
  });

  describe('SSR and nullish awareness guards', () => {
    it('should return an inert ref when awareness is null or undefined', () => {
      runInInjectionContext(injector, () => {
        const nullRef = injectYjsAwareness<{ name: string; color?: string }>(null, {
          name: 'Offline',
        });
        expect(nullRef.localState()).toEqual({ name: 'Offline' });
        expect(nullRef.users()).toEqual([]);
        expect(nullRef.remoteUsers()).toEqual([]);

        nullRef.patchLocalState({ color: '#00ff00' });
        expect(nullRef.localState()).toEqual({ name: 'Offline', color: '#00ff00' });

        nullRef.setLocalState(null);
        expect(nullRef.localState()).toBeNull();

        const undefinedRef = injectYjsAwareness<{ name?: string }>(undefined);
        expect(undefinedRef.localState()).toBeNull();
        expect(undefinedRef.users()).toEqual([]);
        expect(undefinedRef.remoteUsers()).toEqual([]);

        undefinedRef.patchLocalState({ name: 'Patched' });
        expect(undefinedRef.localState()).toEqual({ name: 'Patched' });
      });

      expect(() => injector.destroy()).not.toThrow();
    });

    it('should return an inert ref without touching awareness when PLATFORM_ID is server', () => {
      const serverInjector = createEnvironmentInjector([
        { provide: PLATFORM_ID, useValue: 'server' },
      ]);

      const getLocalStateSpy = vi.spyOn(awareness, 'getLocalState');
      const getStatesSpy = vi.spyOn(awareness, 'getStates');
      const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');
      const onSpy = vi.spyOn(awareness, 'on');
      const offSpy = vi.spyOn(awareness, 'off');

      runInInjectionContext(serverInjector, () => {
        const pres = injectYjsAwareness<{ name: string; role?: string }>(awareness, {
          name: 'SSR User',
        });

        expect(pres.localState()).toEqual({ name: 'SSR User' });
        expect(pres.users()).toEqual([]);
        expect(pres.remoteUsers()).toEqual([]);

        pres.patchLocalState({ role: 'editor' });
        expect(pres.localState()).toEqual({ name: 'SSR User', role: 'editor' });

        pres.setLocalState({ name: 'Updated SSR' });
        expect(pres.localState()).toEqual({ name: 'Updated SSR' });
      });

      serverInjector.destroy();

      expect(getLocalStateSpy).not.toHaveBeenCalled();
      expect(getStatesSpy).not.toHaveBeenCalled();
      expect(setLocalStateSpy).not.toHaveBeenCalled();
      expect(onSpy).not.toHaveBeenCalled();
      expect(offSpy).not.toHaveBeenCalled();
    });

    it('should compose cleanly with injectYjsWebsocket during SSR when provider is null', () => {
      const serverInjector = createEnvironmentInjector([
        YjsDocService,
        { provide: PLATFORM_ID, useValue: 'server' },
      ]);

      runInInjectionContext(serverInjector, () => {
        const ws = injectYjsWebsocket('wss://example.com', 'ssr-room', doc);
        expect(ws.provider).toBeNull();

        const pres = injectYjsAwareness<{ name: string }>(ws.provider?.awareness, {
          name: 'Server Rendered',
        });
        expect(pres.localState()).toEqual({ name: 'Server Rendered' });
        expect(pres.users()).toEqual([]);
        expect(pres.remoteUsers()).toEqual([]);
      });

      expect(() => serverInjector.destroy()).not.toThrow();
    });
  });

  describe('incremental delta reconciliation', () => {
    it('should keep remoteUsers referentially stable across 60 local patchLocalState calls with 50 remote peers', () => {
      const remoteDocs: Y.Doc[] = [];
      const remoteAwarenesses: Awareness[] = [];

      for (let i = 0; i < 50; i++) {
        const remoteDoc = new Y.Doc();
        const remoteAwareness = new Awareness(remoteDoc);
        remoteAwareness.setLocalState({ name: `Remote ${i}`, cursor: { x: i, y: i } });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
          'remote',
        );
        remoteDocs.push(remoteDoc);
        remoteAwarenesses.push(remoteAwareness);
      }

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; cursor?: { x: number; y: number } }>(
          awareness,
          { name: 'Local', cursor: { x: 0, y: 0 } },
        );

        const initialRemoteUsers = pres.remoteUsers();
        const initialRemotePeerRefs = new Map(initialRemoteUsers.map((u) => [u.clientID, u]));
        expect(initialRemoteUsers).toHaveLength(50);

        let remoteComputations = 0;
        const remoteDerived = computed(() => {
          remoteComputations++;
          return pres.remoteUsers().length;
        });
        expect(remoteDerived()).toBe(50);
        expect(remoteComputations).toBe(1);

        let localComputations = 0;
        const localDerived = computed(() => {
          localComputations++;
          return pres.localState()?.cursor?.x ?? -1;
        });
        expect(localDerived()).toBe(0);
        expect(localComputations).toBe(1);

        for (let i = 1; i <= 60; i++) {
          pres.patchLocalState({ cursor: { x: i, y: i * 2 } });

          expect(pres.localState()).toEqual({ name: 'Local', cursor: { x: i, y: i * 2 } });
          expect(pres.remoteUsers()).toBe(initialRemoteUsers);
          expect(remoteDerived()).toBe(50);
          expect(localDerived()).toBe(i);
        }

        expect(remoteComputations).toBe(1);
        expect(localComputations).toBe(61);

        for (const user of pres.users()) {
          if (!user.isLocal) {
            expect(user).toBe(initialRemotePeerRefs.get(user.clientID));
          }
        }
      });

      for (const remoteAwareness of remoteAwarenesses) {
        remoteAwareness.destroy();
      }
      for (const remoteDoc of remoteDocs) {
        remoteDoc.destroy();
      }
    });

    it('should update only the changed remote peer and preserve unchanged peer references and localState', () => {
      const docA = new Y.Doc();
      const awarenessA = new Awareness(docA);
      const docB = new Y.Doc();
      const awarenessB = new Awareness(docB);

      awarenessA.setLocalState({ name: 'Peer A', cursor: { x: 1, y: 1 } });
      awarenessB.setLocalState({ name: 'Peer B', cursor: { x: 2, y: 2 } });

      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(awarenessA, [awarenessA.clientID]),
        'remote',
      );
      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(awarenessB, [awarenessB.clientID]),
        'remote',
      );

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; cursor?: { x: number; y: number } }>(
          awareness,
          { name: 'Local', cursor: { x: 0, y: 0 } },
          { throttleMs: 0, batching: 'none' },
        );

        let localComputations = 0;
        const localDerived = computed(() => {
          localComputations++;
          return pres.localState();
        });
        const initialLocalState = localDerived();
        expect(localComputations).toBe(1);

        const peerABefore = pres.remoteUsers().find((u) => u.clientID === awarenessA.clientID);
        const peerBBefore = pres.remoteUsers().find((u) => u.clientID === awarenessB.clientID);
        expect(peerABefore).toBeDefined();
        expect(peerBBefore).toBeDefined();

        // Update only Peer A
        awarenessA.setLocalState({ name: 'Peer A', cursor: { x: 99, y: 42 } });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(awarenessA, [awarenessA.clientID]),
          'remote',
        );

        const peerAAfter = pres.remoteUsers().find((u) => u.clientID === awarenessA.clientID);
        const peerBAfter = pres.remoteUsers().find((u) => u.clientID === awarenessB.clientID);

        expect(peerAAfter).not.toBe(peerABefore);
        expect(peerAAfter?.state).toEqual({ name: 'Peer A', cursor: { x: 99, y: 42 } });
        expect(peerBAfter).toBe(peerBBefore);
        expect(localDerived()).toBe(initialLocalState);
        expect(localComputations).toBe(1);

        // Remove Peer A and verify Peer B reference remains intact
        removeAwarenessStates(awareness, [awarenessA.clientID], 'remote');
        expect(pres.remoteUsers()).toHaveLength(1);
        expect(pres.remoteUsers()[0]).toBe(peerBBefore);
        expect(pres.users()).toHaveLength(2);
        expect(localDerived()).toBe(initialLocalState);
        expect(localComputations).toBe(1);
      });

      awarenessA.destroy();
      docA.destroy();
      awarenessB.destroy();
      docB.destroy();
    });

    it('should remove local user from users on setLocalState(null) or setLocalState({}) without invalidating remoteUsers', () => {
      const remoteDoc = new Y.Doc();
      const remoteAwareness = new Awareness(remoteDoc);
      remoteAwareness.setLocalState({ name: 'Remote Peer' });
      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
        'remote',
      );

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name?: string }>(
          awareness,
          { name: 'Local Peer' },
          { throttleMs: 0, batching: 'none' },
        );

        const initialRemoteUsers = pres.remoteUsers();
        expect(initialRemoteUsers).toHaveLength(1);
        expect(pres.users()).toHaveLength(2);

        pres.setLocalState(null);
        expect(pres.localState()).toBeNull();
        expect(pres.users()).toHaveLength(1);
        expect(pres.users()[0].isLocal).toBe(false);
        expect(pres.remoteUsers()).toBe(initialRemoteUsers);

        pres.setLocalState({ name: 'Local Again' });
        expect(pres.localState()).toEqual({ name: 'Local Again' });
        expect(pres.users()).toHaveLength(2);
        expect(pres.remoteUsers()).toBe(initialRemoteUsers);

        pres.setLocalState({});
        expect(pres.localState()).toEqual({});
        expect(pres.users()).toHaveLength(1);
        expect(pres.users()[0].isLocal).toBe(false);
        expect(pres.remoteUsers()).toBe(initialRemoteUsers);
      });

      remoteAwareness.destroy();
      remoteDoc.destroy();
    });

    it('should ignore remote peers joining with an empty state and remove remote peers transitioning to an empty state', () => {
      const emptyRemoteDoc = new Y.Doc();
      const emptyRemoteAwareness = new Awareness(emptyRemoteDoc);

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name?: string }>(
          awareness,
          { name: 'Local Peer' },
          { throttleMs: 0, batching: 'none' },
        );
        const initialRemoteUsers = pres.remoteUsers();
        const initialUsers = pres.users();

        // Newly created Awareness has `{}` state — should not pollute peers or invalidate signals
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(emptyRemoteAwareness, [emptyRemoteAwareness.clientID]),
          'remote',
        );
        expect(pres.remoteUsers()).toBe(initialRemoteUsers);
        expect(pres.users()).toBe(initialUsers);

        // Give the remote peer a non-empty state
        emptyRemoteAwareness.setLocalState({ name: 'Now Active' });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(emptyRemoteAwareness, [emptyRemoteAwareness.clientID]),
          'remote',
        );
        expect(pres.remoteUsers()).toHaveLength(1);
        expect(pres.users()).toHaveLength(2);

        // Transition remote peer back to `{}` — should remove it from both rosters
        emptyRemoteAwareness.setLocalState({});
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(emptyRemoteAwareness, [emptyRemoteAwareness.clientID]),
          'remote',
        );
        expect(pres.remoteUsers()).toHaveLength(0);
        expect(pres.users()).toHaveLength(1);
      });

      emptyRemoteAwareness.destroy();
      emptyRemoteDoc.destroy();
    });
  });

  describe('outbound throttling and patch coalescing', () => {
    it('should coalesce 60 tight-loop patchLocalState calls into 1 leading + 1 trailing outbound call at 100 ms default', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{
          name: string;
          cursor?: { x: number; y: number };
          typing?: boolean;
        }>(awareness, { name: 'Local', cursor: { x: 0, y: 0 } });

        const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');

        for (let i = 1; i <= 60; i++) {
          pres.patchLocalState(
            i === 30
              ? { cursor: { x: i, y: i * 2 }, typing: true }
              : { cursor: { x: i, y: i * 2 } },
          );
          expect(pres.localState()).toEqual({
            name: 'Local',
            cursor: { x: i, y: i * 2 },
            ...(i >= 30 ? { typing: true } : {}),
          });
        }

        // Only 1 leading outbound call should have fired immediately
        expect(setLocalStateSpy).toHaveBeenCalledTimes(1);
        expect(setLocalStateSpy).toHaveBeenNthCalledWith(1, {
          name: 'Local',
          cursor: { x: 1, y: 2 },
        });

        // Before 100 ms elapses, no trailing call should fire
        vi.advanceTimersByTime(99);
        expect(setLocalStateSpy).toHaveBeenCalledTimes(1);

        // At 100 ms, 1 trailing call fires with the final merged state
        vi.advanceTimersByTime(1);
        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
        expect(setLocalStateSpy).toHaveBeenNthCalledWith(2, {
          name: 'Local',
          cursor: { x: 60, y: 120 },
          typing: true,
        });

        // No further calls after cooldown expires
        vi.advanceTimersByTime(500);
        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
      });
    });

    it('should clamp positive throttleMs to [16, 1000] and allow 0 to disable throttling', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        // Below 16 ms -> clamped to 16 ms
        const fastPres = injectYjsAwareness<{ x: number }>(awareness, { x: 0 }, { throttleMs: 5 });
        const spy = vi.spyOn(awareness, 'setLocalState');

        fastPres.patchLocalState({ x: 1 });
        fastPres.patchLocalState({ x: 2 });
        expect(spy).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(15);
        expect(spy).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1);
        expect(spy).toHaveBeenCalledTimes(2);
        expect(spy).toHaveBeenLastCalledWith({ x: 2 });
      });

      const doc2 = new Y.Doc();
      const awareness2 = new Awareness(doc2);
      const injector2 = createEnvironmentInjector([]);
      runInInjectionContext(injector2, () => {
        // Above 1000 ms -> clamped to 1000 ms
        const slowPres = injectYjsAwareness<{ x: number }>(
          awareness2,
          { x: 0 },
          { throttleMs: 5000 },
        );
        const spy2 = vi.spyOn(awareness2, 'setLocalState');

        slowPres.patchLocalState({ x: 1 });
        slowPres.patchLocalState({ x: 2 });
        expect(spy2).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(999);
        expect(spy2).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1);
        expect(spy2).toHaveBeenCalledTimes(2);
        expect(spy2).toHaveBeenLastCalledWith({ x: 2 });
      });
      injector2.destroy();
      awareness2.destroy();
      doc2.destroy();

      const doc3 = new Y.Doc();
      const awareness3 = new Awareness(doc3);
      const injector3 = createEnvironmentInjector([]);
      runInInjectionContext(injector3, () => {
        // throttleMs: 0 -> synchronous outbound
        const syncPres = injectYjsAwareness<{ x: number }>(
          awareness3,
          { x: 0 },
          { throttleMs: 0, batching: 'none' },
        );
        const spy3 = vi.spyOn(awareness3, 'setLocalState');

        syncPres.patchLocalState({ x: 1 });
        syncPres.patchLocalState({ x: 2 });
        syncPres.patchLocalState({ x: 3 });
        expect(spy3).toHaveBeenCalledTimes(3);
      });
      injector3.destroy();
      awareness3.destroy();
      doc3.destroy();
    });

    it('should cancel pending throttle timers and send null immediately on setLocalState(null)', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; cursor?: { x: number; y: number } }>(
          awareness,
          { name: 'Local', cursor: { x: 0, y: 0 } },
          { throttleMs: 100 },
        );

        const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');

        pres.patchLocalState({ cursor: { x: 10, y: 10 } });
        pres.patchLocalState({ cursor: { x: 20, y: 20 } });
        expect(setLocalStateSpy).toHaveBeenCalledTimes(1);

        // Sign out / clear presence while trailing update is pending
        pres.setLocalState(null);
        expect(pres.localState()).toBeNull();
        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
        expect(setLocalStateSpy).toHaveBeenLastCalledWith(null);
        expect(awareness.getLocalState()).toBeNull();

        // Advance past throttle window — stale coordinates must never arrive
        vi.advanceTimersByTime(500);
        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
        expect(awareness.getLocalState()).toBeNull();
      });
    });

    it('should flush queued outbound state immediately when visibilitychange becomes visible', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; cursor?: { x: number; y: number } }>(
          awareness,
          { name: 'Local', cursor: { x: 0, y: 0 } },
          { throttleMs: 100, autoResyncOnVisibility: true },
        );

        const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');

        pres.patchLocalState({ cursor: { x: 1, y: 1 } });
        pres.patchLocalState({ cursor: { x: 42, y: 84 } });
        expect(setLocalStateSpy).toHaveBeenCalledTimes(1);

        Object.defineProperty(document, 'visibilityState', {
          value: 'visible',
          configurable: true,
        });
        document.dispatchEvent(new Event('visibilitychange'));

        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
        expect(setLocalStateSpy).toHaveBeenLastCalledWith({
          name: 'Local',
          cursor: { x: 42, y: 84 },
        });

        // Advancing timers must not emit a duplicate trailing call
        vi.advanceTimersByTime(200);
        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('inbound signal batching and flush()', () => {
    it('should coalesce burst remote awareness updates into one signal update per animationFrame', () => {
      const rafCallbacks: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});

      const remoteDocA = new Y.Doc();
      const remoteAwarenessA = new Awareness(remoteDocA);
      const remoteDocB = new Y.Doc();
      const remoteAwarenessB = new Awareness(remoteDocB);

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; x?: number }>(awareness, { name: 'Local' });

        let usersComputations = 0;
        const usersCount = computed(() => {
          usersComputations++;
          return pres.users().length;
        });
        let remoteComputations = 0;
        const remoteSnapshot = computed(() => {
          remoteComputations++;
          return pres.remoteUsers();
        });

        expect(usersCount()).toBe(1);
        expect(remoteSnapshot()).toHaveLength(0);
        expect(usersComputations).toBe(1);
        expect(remoteComputations).toBe(1);

        // Burst 3 remote updates within the same frame
        remoteAwarenessA.setLocalState({ name: 'Peer A', x: 1 });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwarenessA, [remoteAwarenessA.clientID]),
          'remote',
        );
        remoteAwarenessA.setLocalState({ name: 'Peer A', x: 2 });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwarenessA, [remoteAwarenessA.clientID]),
          'remote',
        );
        remoteAwarenessB.setLocalState({ name: 'Peer B', x: 10 });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwarenessB, [remoteAwarenessB.clientID]),
          'remote',
        );

        // Signals have not updated yet before the animation frame fires
        expect(rafCallbacks).toHaveLength(1);
        expect(usersCount()).toBe(1);
        expect(remoteSnapshot()).toHaveLength(0);

        // Flush the animation frame
        rafCallbacks.shift()?.(16);

        expect(usersCount()).toBe(3);
        expect(remoteSnapshot()).toHaveLength(2);
        expect(usersComputations).toBe(2);
        expect(remoteComputations).toBe(2);
        expect(
          remoteSnapshot().find((u) => u.clientID === remoteAwarenessA.clientID)?.state,
        ).toEqual({ name: 'Peer A', x: 2 });
      });

      remoteAwarenessA.destroy();
      remoteDocA.destroy();
      remoteAwarenessB.destroy();
      remoteDocB.destroy();
    });

    it('should preserve newer optimistic localState when a queued animationFrame reconciles an earlier leading write', () => {
      vi.useFakeTimers();
      const rafCallbacks: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => {});

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; cursor: { x: number; y: number } }>(
          awareness,
          { name: 'Local', cursor: { x: 0, y: 0 } },
          { throttleMs: 100, batching: 'animationFrame' },
        );

        pres.patchLocalState({ cursor: { x: 1, y: 1 } });
        pres.patchLocalState({ cursor: { x: 50, y: 50 } });
        expect(pres.localState()?.cursor).toEqual({ x: 50, y: 50 });

        // Animation frame fires before 100 ms trailing throttle timer
        rafCallbacks.shift()?.(16);

        // Optimistic localState must NOT regress to { x: 1, y: 1 }
        expect(pres.localState()?.cursor).toEqual({ x: 50, y: 50 });

        // Trailing timer sends { x: 50, y: 50 }
        vi.advanceTimersByTime(100);
        expect(awareness.getLocalState()).toEqual({ name: 'Local', cursor: { x: 50, y: 50 } });
      });
    });

    it('should fall back to microtask batching when requestAnimationFrame is unavailable', async () => {
      const originalRaf = globalThis.requestAnimationFrame;
      // @ts-expect-error simulating environment without requestAnimationFrame
      delete globalThis.requestAnimationFrame;

      const remoteDoc = new Y.Doc();
      const remoteAwareness = new Awareness(remoteDoc);

      try {
        await runInInjectionContext(injector, async () => {
          const pres = injectYjsAwareness<{ name: string; step?: number }>(awareness, {
            name: 'Local',
          });

          let remoteComputations = 0;
          const remoteSnapshot = computed(() => {
            remoteComputations++;
            return pres.remoteUsers();
          });
          expect(remoteSnapshot()).toHaveLength(0);
          expect(remoteComputations).toBe(1);

          remoteAwareness.setLocalState({ name: 'Peer', step: 1 });
          applyAwarenessUpdate(
            awareness,
            encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
            'remote',
          );
          remoteAwareness.setLocalState({ name: 'Peer', step: 2 });
          applyAwarenessUpdate(
            awareness,
            encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
            'remote',
          );

          // Not yet flushed synchronously
          expect(remoteSnapshot()).toHaveLength(0);

          // Wait for microtask queue to drain
          await Promise.resolve();

          expect(remoteSnapshot()).toHaveLength(1);
          expect(remoteSnapshot()[0].state).toEqual({ name: 'Peer', step: 2 });
          expect(remoteComputations).toBe(2);
        });
      } finally {
        globalThis.requestAnimationFrame = originalRaf;
        remoteAwareness.destroy();
        remoteDoc.destroy();
      }
    });

    it('should flush both queued outbound state and queued inbound updates immediately via flush()', () => {
      vi.useFakeTimers();
      const rafCallbacks: FrameRequestCallback[] = [];
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });
      const cancelRafSpy = vi
        .spyOn(globalThis, 'cancelAnimationFrame')
        .mockImplementation(() => {});

      const remoteDoc = new Y.Doc();
      const remoteAwareness = new Awareness(remoteDoc);

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; x?: number }>(
          awareness,
          { name: 'Local', x: 0 },
          { throttleMs: 100, batching: 'animationFrame' },
        );

        const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');

        // Queue outbound patch
        pres.patchLocalState({ x: 1 });
        pres.patchLocalState({ x: 99 });
        expect(setLocalStateSpy).toHaveBeenCalledTimes(1);

        // Queue inbound remote update
        remoteAwareness.setLocalState({ name: 'Remote', x: 7 });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
          'remote',
        );
        expect(pres.remoteUsers()).toHaveLength(0);

        // Flush immediately
        pres.flush();

        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
        expect(setLocalStateSpy).toHaveBeenLastCalledWith({ name: 'Local', x: 99 });
        expect(pres.remoteUsers()).toHaveLength(1);
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Remote', x: 7 });
        expect(cancelRafSpy).toHaveBeenCalled();

        // Advancing timers after flush must not emit stale updates
        vi.advanceTimersByTime(500);
        expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
      });

      remoteAwareness.destroy();
      remoteDoc.destroy();
    });

    it('should allocate no timers in SSR inert mode and support flush() as a no-op', () => {
      const serverInjector = createEnvironmentInjector([
        { provide: PLATFORM_ID, useValue: 'server' },
      ]);
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame');

      runInInjectionContext(serverInjector, () => {
        const pres = injectYjsAwareness<{ name: string; x?: number }>(awareness, {
          name: 'SSR User',
          x: 0,
        });

        pres.patchLocalState({ x: 10 });
        pres.patchLocalState({ x: 20 });
        pres.flush();
        expect(pres.localState()).toEqual({ name: 'SSR User', x: 20 });
      });

      serverInjector.destroy();
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(rafSpy).not.toHaveBeenCalled();
    });

    it('should cancel pending setTimeout and requestAnimationFrame handles on DestroyRef so no delayed updates fire', () => {
      vi.useFakeTimers();
      const rafCallbacks = new Map<number, FrameRequestCallback>();
      let nextRafId = 1;
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      });
      const cancelRafSpy = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
        rafCallbacks.delete(id);
      });

      const remoteDoc = new Y.Doc();
      const remoteAwareness = new Awareness(remoteDoc);
      const localInjector = createEnvironmentInjector([]);

      let pres!: ReturnType<typeof injectYjsAwareness<{ name: string; x?: number }>>;
      runInInjectionContext(localInjector, () => {
        pres = injectYjsAwareness<{ name: string; x?: number }>(
          awareness,
          { name: 'Local', x: 0 },
          { throttleMs: 100, batching: 'animationFrame' },
        );
      });

      const setLocalStateSpy = vi.spyOn(awareness, 'setLocalState');

      // Queue both an outbound throttle timer and an inbound animation frame
      pres.patchLocalState({ x: 1 });
      pres.patchLocalState({ x: 2 });

      remoteAwareness.setLocalState({ name: 'Remote', x: 5 });
      applyAwarenessUpdate(
        awareness,
        encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
        'remote',
      );

      expect(setLocalStateSpy).toHaveBeenCalledTimes(1);
      expect(rafCallbacks.size).toBe(1);

      // Destroy injector before timer or rAF fires
      localInjector.destroy();

      expect(cancelRafSpy).toHaveBeenCalledTimes(1);
      expect(rafCallbacks.size).toBe(0);
      expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
      expect(setLocalStateSpy).toHaveBeenLastCalledWith(null);

      // Advancing timers must not fire any delayed outbound or inbound update
      vi.advanceTimersByTime(500);
      expect(setLocalStateSpy).toHaveBeenCalledTimes(2);
      expect(pres.remoteUsers()).toHaveLength(0);

      // Post-destroy mutations and flush must be no-ops
      pres.setLocalState({ name: 'After Destroy', x: 9 });
      pres.patchLocalState({ x: 10 });
      pres.flush();
      expect(setLocalStateSpy).toHaveBeenCalledTimes(2);

      remoteAwareness.destroy();
      remoteDoc.destroy();
    });

    it('should debounce inbound updates with numeric batching, cancel pending debounce on flush, and handle batching: 0 synchronously', () => {
      vi.useFakeTimers();

      const remoteDoc = new Y.Doc();
      const remoteAwareness = new Awareness(remoteDoc);

      runInInjectionContext(injector, () => {
        const pres = injectYjsAwareness<{ name: string; step?: number }>(
          awareness,
          { name: 'Local' },
          { throttleMs: 0, batching: 50 },
        );

        // First remote update schedules a 50 ms debounce timer
        remoteAwareness.setLocalState({ name: 'Peer', step: 1 });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
          'remote',
        );
        vi.advanceTimersByTime(30);
        expect(pres.remoteUsers()).toHaveLength(0);

        // Second remote update resets the 50 ms debounce timer
        remoteAwareness.setLocalState({ name: 'Peer', step: 2 });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
          'remote',
        );
        vi.advanceTimersByTime(49);
        expect(pres.remoteUsers()).toHaveLength(0);

        vi.advanceTimersByTime(1);
        expect(pres.remoteUsers()).toHaveLength(1);
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer', step: 2 });

        // Queue another debounced update and flush immediately (canceling inboundTimeoutId)
        remoteAwareness.setLocalState({ name: 'Peer', step: 3 });
        applyAwarenessUpdate(
          awareness,
          encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
          'remote',
        );
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer', step: 2 });

        pres.flush();
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer', step: 3 });

        // Calling flush when nothing is pending is a safe no-op
        pres.flush();
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer', step: 3 });

        // Patching after setLocalState(null) initializes from an empty object
        pres.setLocalState(null);
        pres.patchLocalState({ name: 'Rejoined', step: 4 });
        expect(pres.localState()).toEqual({ name: 'Rejoined', step: 4 });
      });

      // batching: 0 should flush synchronously
      const docSync = new Y.Doc();
      const awarenessSync = new Awareness(docSync);
      const syncInjector = createEnvironmentInjector([]);
      runInInjectionContext(syncInjector, () => {
        const syncPres = injectYjsAwareness<{ name: string; step?: number }>(
          awarenessSync,
          { name: 'Local' },
          { throttleMs: 0, batching: 0 },
        );
        remoteAwareness.setLocalState({ name: 'Sync Peer', step: 10 });
        applyAwarenessUpdate(
          awarenessSync,
          encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
          'remote',
        );
        expect(syncPres.remoteUsers()).toHaveLength(1);
        expect(syncPres.remoteUsers()[0].state).toEqual({ name: 'Sync Peer', step: 10 });
      });

      syncInjector.destroy();
      awarenessSync.destroy();
      docSync.destroy();
      remoteAwareness.destroy();
      remoteDoc.destroy();
    });

    it('should ignore stale queued microtask after flush()', async () => {
      const remoteDoc = new Y.Doc();
      const remoteAwareness = new Awareness(remoteDoc);

      try {
        await runInInjectionContext(injector, async () => {
          const pres = injectYjsAwareness<{ name: string; step?: number }>(
            awareness,
            { name: 'Local' },
            { throttleMs: 0, batching: 'microtask' },
          );

          remoteAwareness.setLocalState({ name: 'Peer', step: 1 });
          applyAwarenessUpdate(
            awareness,
            encodeAwarenessUpdate(remoteAwareness, [remoteAwareness.clientID]),
            'remote',
          );

          // Flush synchronously before the microtask executes
          pres.flush();
          expect(pres.remoteUsers()).toHaveLength(1);
          expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer', step: 1 });

          // Let the previously scheduled (now stale) microtask drain
          await Promise.resolve();
          expect(pres.remoteUsers()).toHaveLength(1);
        });
      } finally {
        remoteAwareness.destroy();
        remoteDoc.destroy();
      }
    });
  });

  describe('reactive room switching and nullish transitions', () => {
    afterEach(() => {
      vi.useRealTimers();
      TestBed.resetTestingModule();
    });

    it('should switch rooms via injectYjsWebsocket providerSignal getter, clearing room A and announcing in room B', () => {
      TestBed.configureTestingModule({
        providers: [YjsDocService],
      });

      const roomName = signal<string | null>('room-a');
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const activeDoc = signal<Y.Doc | null>(docA);

      const remoteDocA = new Y.Doc();
      const remoteAwarenessA = new Awareness(remoteDocA);
      remoteAwarenessA.setLocalState({ name: 'Peer in A' });

      const remoteDocB = new Y.Doc();
      const remoteAwarenessB = new Awareness(remoteDocB);
      remoteAwarenessB.setLocalState({ name: 'Peer in B' });

      try {
        const { ws, pres } = TestBed.runInInjectionContext(() => {
          const wsRef = injectYjsWebsocket('ws://localhost:1234', roomName, activeDoc, {
            connect: false,
          });
          const presRef = injectYjsAwareness<{ name: string; cursor?: { x: number; y: number } }>(
            () => wsRef.providerSignal()?.awareness,
            { name: 'Local User' },
            { throttleMs: 0, batching: 'none' },
          );
          return { ws: wsRef, pres: presRef };
        });

        const awarenessA = ws.providerSignal()!.awareness;
        applyAwarenessUpdate(
          awarenessA,
          encodeAwarenessUpdate(remoteAwarenessA, [remoteAwarenessA.clientID]),
          'remote',
        );

        expect(pres.localState()).toEqual({ name: 'Local User' });
        expect(pres.remoteUsers()).toHaveLength(1);
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer in A' });
        expect(awarenessA.getLocalState()).toEqual({ name: 'Local User' });

        // Update local state before switching rooms
        pres.patchLocalState({ cursor: { x: 42, y: 10 } });
        expect(pres.localState()).toEqual({ name: 'Local User', cursor: { x: 42, y: 10 } });

        const offASpy = vi.spyOn(awarenessA, 'off');
        const setLocalStateASpy = vi.spyOn(awarenessA, 'setLocalState');

        // Switch to room B
        roomName.set('room-b');
        activeDoc.set(docB);
        TestBed.flushEffects();

        const awarenessB = ws.providerSignal()!.awareness;
        expect(awarenessB).not.toBe(awarenessA);
        expect(offASpy).toHaveBeenCalledWith('change', expect.any(Function));
        expect(setLocalStateASpy).toHaveBeenCalledWith(null);
        expect(awarenessA.getLocalState()).toBeNull();

        // Room A peers are removed and latest local state is re-announced in Room B
        expect(pres.remoteUsers()).toHaveLength(0);
        expect(awarenessB.getLocalState()).toEqual({
          name: 'Local User',
          cursor: { x: 42, y: 10 },
        });
        expect(pres.users()).toHaveLength(1);
        expect(pres.users()[0].clientID).toBe(awarenessB.clientID);

        // Remote peer in Room B appears
        applyAwarenessUpdate(
          awarenessB,
          encodeAwarenessUpdate(remoteAwarenessB, [remoteAwarenessB.clientID]),
          'remote',
        );
        expect(pres.remoteUsers()).toHaveLength(1);
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer in B' });

        // Further updates on old awarenessA do not affect pres
        applyAwarenessUpdate(
          awarenessA,
          encodeAwarenessUpdate(remoteAwarenessA, [remoteAwarenessA.clientID]),
          'remote',
        );
        expect(pres.remoteUsers()).toHaveLength(1);
        expect(pres.remoteUsers()[0].state).toEqual({ name: 'Peer in B' });
      } finally {
        remoteAwarenessA.destroy();
        remoteDocA.destroy();
        remoteAwarenessB.destroy();
        remoteDocB.destroy();
        docA.destroy();
        docB.destroy();
      }
    });

    it('should preserve previous awareness local state on switch when clearOnDestroy is false', () => {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const awarenessA = new Awareness(docA);
      const awarenessB = new Awareness(docB);
      const activeAwareness = signal<Awareness | null>(awarenessA);

      try {
        const pres = TestBed.runInInjectionContext(() =>
          injectYjsAwareness<{ name: string }>(
            activeAwareness,
            { name: 'Persistent' },
            { clearOnDestroy: false, throttleMs: 0, batching: 'none' },
          ),
        );

        expect(awarenessA.getLocalState()).toEqual({ name: 'Persistent' });
        const setLocalASpy = vi.spyOn(awarenessA, 'setLocalState');

        activeAwareness.set(awarenessB);
        TestBed.flushEffects();

        expect(setLocalASpy).not.toHaveBeenCalledWith(null);
        expect(awarenessA.getLocalState()).toEqual({ name: 'Persistent' });
        expect(awarenessB.getLocalState()).toEqual({ name: 'Persistent' });
        expect(pres.users()).toHaveLength(1);
      } finally {
        awarenessA.destroy();
        awarenessB.destroy();
        docA.destroy();
        docB.destroy();
      }
    });

    it('should cancel pending outbound and inbound timers when switching rooms', () => {
      vi.useFakeTimers();

      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const awarenessA = new Awareness(docA);
      const awarenessB = new Awareness(docB);
      const remoteDocA = new Y.Doc();
      const remoteAwarenessA = new Awareness(remoteDocA);
      const activeAwareness = signal<Awareness | null>(awarenessA);

      try {
        const pres = TestBed.runInInjectionContext(() =>
          injectYjsAwareness<{ name: string; x?: number }>(
            activeAwareness,
            { name: 'User', x: 0 },
            { throttleMs: 100, batching: 50 },
          ),
        );

        const setLocalASpy = vi.spyOn(awarenessA, 'setLocalState');

        // Trigger leading + queued trailing outbound update on awarenessA
        pres.patchLocalState({ x: 1 });
        pres.patchLocalState({ x: 2 });
        expect(setLocalASpy).toHaveBeenCalledTimes(1);

        // Trigger queued inbound timer on awarenessA
        remoteAwarenessA.setLocalState({ name: 'Peer A' });
        applyAwarenessUpdate(
          awarenessA,
          encodeAwarenessUpdate(remoteAwarenessA, [remoteAwarenessA.clientID]),
          'remote',
        );

        setLocalASpy.mockClear();

        // Switch to awarenessB before timers fire
        activeAwareness.set(awarenessB);
        TestBed.flushEffects();

        // Only clearOnDestroy (null) should have been called on awarenessA
        expect(setLocalASpy).toHaveBeenCalledTimes(1);
        expect(setLocalASpy).toHaveBeenCalledWith(null);
        // awarenessB immediately gets the latest local state (x: 2)
        expect(awarenessB.getLocalState()).toEqual({ name: 'User', x: 2 });

        setLocalASpy.mockClear();

        // Advance timers past both outbound (100ms) and inbound (50ms) windows
        vi.advanceTimersByTime(200);

        // No stale outbound writes to awarenessA and no stale peers from awarenessA
        expect(setLocalASpy).not.toHaveBeenCalled();
        expect(pres.remoteUsers()).toHaveLength(0);
      } finally {
        remoteAwarenessA.destroy();
        remoteDocA.destroy();
        awarenessA.destroy();
        awarenessB.destroy();
        docA.destroy();
        docB.destroy();
      }
    });

    it('should handle nullish transitions (null -> awarenessA -> null -> awarenessB) cleanly', () => {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const awarenessA = new Awareness(docA);
      const awarenessB = new Awareness(docB);
      const activeAwareness = signal<Awareness | null | undefined>(null);

      try {
        const pres = TestBed.runInInjectionContext(() =>
          injectYjsAwareness<{ name: string; color?: string }>(
            activeAwareness,
            { name: 'Alice' },
            { throttleMs: 0, batching: 'none' },
          ),
        );

        // Initially inert when signal is null
        expect(pres.localState()).toEqual({ name: 'Alice' });
        expect(pres.users()).toEqual([]);
        expect(pres.remoteUsers()).toEqual([]);

        // Patching while null updates localState and will be announced once bound
        pres.patchLocalState({ color: '#00ff00' });
        expect(pres.localState()).toEqual({ name: 'Alice', color: '#00ff00' });
        expect(() => pres.flush()).not.toThrow();

        // Transition null -> awarenessA
        activeAwareness.set(awarenessA);
        TestBed.flushEffects();
        expect(awarenessA.getLocalState()).toEqual({ name: 'Alice', color: '#00ff00' });
        expect(pres.users()).toHaveLength(1);

        // Transition awarenessA -> undefined
        activeAwareness.set(undefined);
        TestBed.flushEffects();
        expect(awarenessA.getLocalState()).toBeNull();
        expect(pres.users()).toEqual([]);
        expect(pres.remoteUsers()).toEqual([]);
        expect(pres.localState()).toEqual({ name: 'Alice', color: '#00ff00' });

        // Transition undefined -> awarenessB
        activeAwareness.set(awarenessB);
        TestBed.flushEffects();
        expect(awarenessB.getLocalState()).toEqual({ name: 'Alice', color: '#00ff00' });
        expect(pres.users()).toHaveLength(1);
        expect(pres.users()[0].clientID).toBe(awarenessB.clientID);
      } finally {
        awarenessA.destroy();
        awarenessB.destroy();
        docA.destroy();
        docB.destroy();
      }
    });

    it('should remain inert on SSR when given a reactive awareness getter', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const getter = vi.fn(() => awareness);

      const pres = TestBed.runInInjectionContext(() =>
        injectYjsAwareness<{ name: string }>(getter, { name: 'SSR Reactive' }),
      );

      TestBed.flushEffects();

      expect(getter).not.toHaveBeenCalled();
      expect(pres.localState()).toEqual({ name: 'SSR Reactive' });
      expect(pres.users()).toEqual([]);
      expect(pres.remoteUsers()).toEqual([]);
    });
  });
});
