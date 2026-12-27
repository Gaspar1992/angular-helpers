import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
} from '@angular/core';
import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate } from 'y-protocols/awareness';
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
});
