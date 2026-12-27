import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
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
      const pres = injectYjsAwareness<{ name: string }>(awareness, { name: 'Local User' });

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
        const pres = injectYjsAwareness<{ name?: string }>(awareness, { name: 'Local Peer' });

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
        const pres = injectYjsAwareness<{ name?: string }>(awareness, { name: 'Local Peer' });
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
});
