import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import * as Y from 'yjs';
import { injectYjsUndoManager } from './yjs-undo';

describe('injectYjsUndoManager', () => {
  let doc: Y.Doc;
  let yMap: Y.Map<string>;
  let injector: EnvironmentInjector;

  beforeEach(() => {
    doc = new Y.Doc();
    yMap = doc.getMap('test-map');
    injector = createEnvironmentInjector([]);
  });

  afterEach(() => {
    if (!injector.destroyed) {
      injector.destroy();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('should initialize with canUndo and canRedo set to false', () => {
    runInInjectionContext(injector, () => {
      const undoRef = injectYjsUndoManager(yMap);

      expect(undoRef.canUndo()).toBe(false);
      expect(undoRef.canRedo()).toBe(false);
      expect(undoRef.isPaused()).toBe(false);
      expect(undoRef.undoManagerSignal()).toBe(undoRef.undoManager);
    });
  });

  it('should update canUndo when changes are recorded and perform undo/redo operations', () => {
    runInInjectionContext(injector, () => {
      const undoRef = injectYjsUndoManager(yMap);

      // Perform a change
      yMap.set('title', 'Initial Title');
      expect(undoRef.canUndo()).toBe(true);
      expect(undoRef.canRedo()).toBe(false);
      expect(yMap.get('title')).toBe('Initial Title');

      // Perform undo
      undoRef.undo();
      expect(yMap.get('title')).toBeUndefined();
      expect(undoRef.canUndo()).toBe(false);
      expect(undoRef.canRedo()).toBe(true);

      // Perform redo
      undoRef.redo();
      expect(yMap.get('title')).toBe('Initial Title');
      expect(undoRef.canUndo()).toBe(true);
      expect(undoRef.canRedo()).toBe(false);
    });
  });

  it('should clear stack when clear() is called', () => {
    runInInjectionContext(injector, () => {
      const undoRef = injectYjsUndoManager(yMap);

      yMap.set('key', 'value');
      expect(undoRef.canUndo()).toBe(true);

      undoRef.clear();
      expect(undoRef.canUndo()).toBe(false);
      expect(undoRef.canRedo()).toBe(false);
    });
  });

  it('should support ignoredOrigins and stopCapturing', () => {
    runInInjectionContext(injector, () => {
      const undoRef = injectYjsUndoManager(yMap, {
        ignoredOrigins: new Set(['yjs-signal']),
      });

      expect(undoRef.undoManager.trackedOrigins.has('yjs-signal')).toBe(false);

      const stopSpy = vi.spyOn(undoRef.undoManager, 'stopCapturing');
      undoRef.stopCapturing();
      expect(stopSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('should clean up listeners and destroy UndoManager on injector destroy', () => {
    let undoRefInstance: any;

    runInInjectionContext(injector, () => {
      undoRefInstance = injectYjsUndoManager(yMap);
    });

    const offSpy = vi.spyOn(undoRefInstance.undoManager, 'off');
    const destroySpy = vi.spyOn(undoRefInstance.undoManager, 'destroy');

    injector.destroy();

    expect(offSpy).toHaveBeenCalledWith('stack-item-added', expect.any(Function));
    expect(offSpy).toHaveBeenCalledWith('stack-item-popped', expect.any(Function));
    expect(offSpy).toHaveBeenCalledWith('stack-cleared', expect.any(Function));
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  describe('pausable undo history batching', () => {
    it('should collapse multiple mutations across ticks between pause() and resume() into one undo entry', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const board = doc.getMap<number>('board');
        const undoRef = injectYjsUndoManager(board, { captureTimeout: 100 });

        // Pre-pause edit
        board.set('x', 0);
        vi.advanceTimersByTime(200);
        expect(undoRef.undoManager.undoStack).toHaveLength(1);

        // Start drag batch
        undoRef.pause();
        expect(undoRef.isPaused()).toBe(true);

        // Idempotent pause call
        undoRef.pause();
        expect(undoRef.isPaused()).toBe(true);

        // Simulate drag updates across multiple ticks well beyond captureTimeout
        board.set('x', 10);
        vi.advanceTimersByTime(500);
        board.set('x', 20);
        vi.advanceTimersByTime(500);
        board.set('x', 30);
        vi.advanceTimersByTime(500);
        board.set('x', 40);

        undoRef.resume();
        expect(undoRef.isPaused()).toBe(false);

        // Idempotent resume call
        undoRef.resume();
        expect(undoRef.isPaused()).toBe(false);

        // Pre-pause edit + single batched drag entry = 2 stack items
        expect(undoRef.undoManager.undoStack).toHaveLength(2);
        expect(board.get('x')).toBe(40);

        // One undo reverts the entire drag back to pre-pause state (x: 0)
        undoRef.undo();
        expect(board.get('x')).toBe(0);
        expect(undoRef.canUndo()).toBe(true);
        expect(undoRef.canRedo()).toBe(true);

        // One redo reapplies the entire drag (x: 40)
        undoRef.redo();
        expect(board.get('x')).toBe(40);

        // Post-resume edit within captureTimeout creates a new stack entry instead of merging into paused batch
        board.set('x', 50);
        expect(undoRef.undoManager.undoStack).toHaveLength(3);
        undoRef.undo();
        expect(board.get('x')).toBe(40);
      });
    });

    it('should keep paused batch separate from a pre-pause edit made immediately before pause()', () => {
      vi.useFakeTimers();

      runInInjectionContext(injector, () => {
        const board = doc.getMap<number>('board');
        const undoRef = injectYjsUndoManager(board, { captureTimeout: 500 });

        board.set('x', 1);
        // Immediately pause without waiting for captureTimeout
        undoRef.pause();
        board.set('x', 2);
        vi.advanceTimersByTime(1000);
        board.set('x', 3);
        undoRef.resume();

        expect(undoRef.undoManager.undoStack).toHaveLength(2);
        undoRef.undo();
        expect(board.get('x')).toBe(1);
      });
    });
  });

  describe('reactive room switching, nullish transitions, and SSR', () => {
    it('should switch rooms via reactive getter, destroying old UndoManager and syncing new room state', () => {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const activeDoc = signal<Y.Doc>(docA);

      try {
        const undoRef = TestBed.runInInjectionContext(() =>
          injectYjsUndoManager(() => activeDoc().getMap<string>('board')),
        );

        const managerA = undoRef.undoManager!;
        expect(managerA).not.toBeNull();
        expect(undoRef.undoManagerSignal()).toBe(managerA);

        // Initial flush with unchanged scope should not recreate manager
        TestBed.flushEffects();
        expect(undoRef.undoManager).toBe(managerA);

        // Record edits in room A and pause
        docA.getMap<string>('board').set('item', 'A1');
        expect(undoRef.canUndo()).toBe(true);
        undoRef.pause();
        expect(undoRef.isPaused()).toBe(true);

        const offSpy = vi.spyOn(managerA, 'off');
        const destroySpy = vi.spyOn(managerA, 'destroy');

        // Switch to room B
        activeDoc.set(docB);
        TestBed.flushEffects();

        expect(offSpy).toHaveBeenCalledWith('stack-item-added', expect.any(Function));
        expect(offSpy).toHaveBeenCalledWith('stack-item-popped', expect.any(Function));
        expect(offSpy).toHaveBeenCalledWith('stack-cleared', expect.any(Function));
        expect(destroySpy).toHaveBeenCalledTimes(1);

        const managerB = undoRef.undoManager!;
        expect(managerB).not.toBeNull();
        expect(managerB).not.toBe(managerA);
        expect(undoRef.undoManagerSignal()).toBe(managerB);
        expect(undoRef.canUndo()).toBe(false);
        expect(undoRef.canRedo()).toBe(false);
        expect(undoRef.isPaused()).toBe(false);

        // Mutating room B updates canUndo and undo only affects room B
        docB.getMap<string>('board').set('item', 'B1');
        expect(undoRef.canUndo()).toBe(true);
        undoRef.undo();
        expect(docB.getMap<string>('board').get('item')).toBeUndefined();
        expect(docA.getMap<string>('board').get('item')).toBe('A1');
      } finally {
        docA.destroy();
        docB.destroy();
      }
    });

    it('should not spuriously recreate UndoManager when array scope getter returns equivalent elements', () => {
      const docA = new Y.Doc();
      const mapA = docA.getMap<string>('m');
      const arrA = docA.getArray<string>('a');

      try {
        const undoRef = TestBed.runInInjectionContext(() =>
          injectYjsUndoManager(() => [mapA, arrA]),
        );

        const initialManager = undoRef.undoManager!;
        TestBed.flushEffects();
        expect(undoRef.undoManager).toBe(initialManager);
      } finally {
        docA.destroy();
      }
    });

    it('should handle nullish and empty array scope transitions safely', () => {
      const docA = new Y.Doc();
      const mapA = docA.getMap<string>('board');
      const scope = signal<Y.AbstractType<any> | Array<Y.AbstractType<any>> | null | undefined>(
        null,
      );

      try {
        const undoRef = TestBed.runInInjectionContext(() => injectYjsUndoManager(scope));

        expect(undoRef.undoManager).toBeNull();
        expect(undoRef.undoManagerSignal()).toBeNull();
        expect(undoRef.canUndo()).toBe(false);
        expect(undoRef.canRedo()).toBe(false);
        expect(undoRef.isPaused()).toBe(false);

        // Calling methods while null is a safe no-op
        expect(() => {
          undoRef.undo();
          undoRef.redo();
          undoRef.clear();
          undoRef.stopCapturing();
          undoRef.pause();
          undoRef.resume();
        }).not.toThrow();

        // Bind to mapA
        scope.set(mapA);
        TestBed.flushEffects();
        expect(undoRef.undoManager).not.toBeNull();
        mapA.set('k', 'v');
        expect(undoRef.canUndo()).toBe(true);

        // Transition to empty array -> detaches and resets
        const managerA = undoRef.undoManager!;
        const destroySpy = vi.spyOn(managerA, 'destroy');
        scope.set([]);
        TestBed.flushEffects();
        expect(destroySpy).toHaveBeenCalledTimes(1);
        expect(undoRef.undoManager).toBeNull();
        expect(undoRef.undoManagerSignal()).toBeNull();
        expect(undoRef.canUndo()).toBe(false);
        expect(undoRef.canRedo()).toBe(false);
      } finally {
        docA.destroy();
      }
    });

    it('should return an inert ref on SSR without invoking reactive getter or creating UndoManager', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const getter = vi.fn(() => yMap);

      const undoRef = TestBed.runInInjectionContext(() => injectYjsUndoManager(getter));
      TestBed.flushEffects();

      expect(getter).not.toHaveBeenCalled();
      expect(undoRef.undoManager).toBeNull();
      expect(undoRef.undoManagerSignal()).toBeNull();
      expect(undoRef.canUndo()).toBe(false);
      expect(undoRef.canRedo()).toBe(false);
      expect(undoRef.isPaused()).toBe(false);

      expect(() => {
        undoRef.undo();
        undoRef.redo();
        undoRef.clear();
        undoRef.stopCapturing();
        undoRef.pause();
        undoRef.resume();
      }).not.toThrow();
    });
  });
});
