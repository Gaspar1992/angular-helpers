import {
  createEnvironmentInjector,
  EnvironmentInjector,
  isSignal,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import { getSnapshot, yjsSignal } from './yjs-signal';

describe('yjsSignal', () => {
  let doc: Y.Doc;
  let injector: EnvironmentInjector;

  beforeEach(() => {
    doc = new Y.Doc();
    injector = createEnvironmentInjector([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getSnapshot helper', () => {
    it('should extract JSON snapshot from Y.Doc and shared types', () => {
      const d = new Y.Doc();
      const map = d.getMap('map');
      map.set('a', 1);
      const arr = d.getArray('arr');
      arr.push(['x', 'y']);

      expect(getSnapshot(d)).toEqual({ map: { a: 1 }, arr: ['x', 'y'] });
      expect(getSnapshot(map)).toEqual({ a: 1 });
      expect(getSnapshot(arr)).toEqual(['x', 'y']);
    });
  });

  describe('Y.Map synchronization', () => {
    it('should synchronize Y.Map bidirectionally with Angular Signal', () => {
      const yMap = doc.getMap<string>('profile');
      yMap.set('name', 'Alice');

      const profileSig = yjsSignal<Record<string, string>>(yMap);
      expect(profileSig()).toEqual({ name: 'Alice' });

      // Local signal update via set
      profileSig.set({ name: 'Bob', role: 'Dev' });
      expect(yMap.get('name')).toBe('Bob');
      expect(yMap.get('role')).toBe('Dev');

      // Local signal update via update()
      profileSig.update((curr) => ({ ...curr, role: 'Lead Dev' }));
      expect(yMap.get('role')).toBe('Lead Dev');
      expect(profileSig().role).toBe('Lead Dev');

      // Readonly signal
      const readonlySig = profileSig.asReadonly();
      expect(readonlySig()).toEqual({ name: 'Bob', role: 'Lead Dev' });

      // External Yjs update simulation
      yMap.set('name', 'Charlie');
      expect(profileSig()).toEqual({ name: 'Charlie', role: 'Lead Dev' });

      // Key deletion when setting object with fewer keys
      profileSig.set({ name: 'Charlie' });
      expect(yMap.has('role')).toBe(false);
    });

    it('should seed initial object value when Y.Map is empty', () => {
      const yMap = doc.getMap<any>('settings');
      const sig = yjsSignal<Record<string, any>>(yMap, {
        initialValue: { theme: 'dark', fontSize: 14 },
      });

      expect(sig()).toEqual({ theme: 'dark', fontSize: 14 });
      expect(yMap.get('theme')).toBe('dark');
      expect(yMap.get('fontSize')).toBe(14);
    });

    it('should synchronize a single property when key option is provided', () => {
      const yMap = doc.getMap<string>('settings');

      const titleSig = yjsSignal<string | undefined>(yMap, {
        key: 'title',
        initialValue: 'Default Title',
      });

      expect(titleSig()).toBe('Default Title');
      expect(yMap.get('title')).toBe('Default Title');

      // Update signal
      titleSig.set('Collaborative Doc');
      expect(yMap.get('title')).toBe('Collaborative Doc');

      // Set undefined should delete the key
      titleSig.set(undefined);
      expect(yMap.has('title')).toBe(false);
      expect(titleSig()).toBeUndefined();

      // Setting same value is handled cleanly
      titleSig.set('Same Title');
      titleSig.set('Same Title');
      expect(yMap.get('title')).toBe('Same Title');

      // External Yjs update on target key
      yMap.set('title', 'Remote Changed Title');
      expect(titleSig()).toBe('Remote Changed Title');

      // Unrelated key update does not trigger scheduleRemoteUpdate for this signal
      yMap.set('theme', 'dark');
      expect(titleSig()).toBe('Remote Changed Title');
    });

    it('should read existing key from Y.Map on initialization', () => {
      const yMap = doc.getMap<string>('prepopulated');
      yMap.set('author', 'Linus');

      const authorSig = yjsSignal<string>(yMap, {
        key: 'author',
        initialValue: 'Fallback',
      });

      expect(authorSig()).toBe('Linus');
    });

    it('should handle detached type without doc when setting values', () => {
      const mockMap = Object.create(Y.Map.prototype);
      mockMap.doc = null;
      mockMap.set = vi.fn();
      mockMap.delete = vi.fn();
      mockMap.has = vi.fn(() => false);
      mockMap.get = vi.fn();
      mockMap.observe = vi.fn();
      mockMap.unobserve = vi.fn();
      mockMap.toJSON = vi.fn(() => ({}));

      const singleKeySig = yjsSignal<string | undefined>(mockMap, {
        key: 'testKey',
      });

      singleKeySig.set('mockValue');
      expect(mockMap.set).toHaveBeenCalledWith('testKey', 'mockValue');
      expect(singleKeySig()).toBe('mockValue');

      singleKeySig.set(undefined);
      expect(mockMap.delete).toHaveBeenCalledWith('testKey');
      expect(singleKeySig()).toBeUndefined();
    });
  });

  describe('Y.Array synchronization', () => {
    it('should synchronize Y.Array bidirectionally and handle complex reconciliation', () => {
      const yArray = doc.getArray<number>('numbers');
      yArray.insert(0, [10, 20]);

      const numbersSig = yjsSignal<number[]>(yArray);
      expect(numbersSig()).toEqual([10, 20]);

      // Local signal update
      numbersSig.set([10, 20, 30]);
      expect(yArray.toArray()).toEqual([10, 20, 30]);

      // Replace with empty array
      numbersSig.set([]);
      expect(yArray.toArray()).toEqual([]);

      // Insert into empty array
      numbersSig.set([1, 2, 3]);
      expect(yArray.toArray()).toEqual([1, 2, 3]);

      // Replace array with prefix and suffix matches
      numbersSig.set([1, 99, 3]);
      expect(yArray.toArray()).toEqual([1, 99, 3]);

      // External Yjs update
      yArray.push([40]);
      expect(numbersSig()).toEqual([1, 99, 3, 40]);
    });

    it('should seed initial array when Y.Array is empty', () => {
      const yArray = doc.getArray<string>('tags');
      const sig = yjsSignal<string[]>(yArray, { initialValue: ['alpha', 'beta'] });

      expect(sig()).toEqual(['alpha', 'beta']);
      expect(yArray.toArray()).toEqual(['alpha', 'beta']);
    });

    it('should perform minimal splice operations when appending or editing plain objects in Y.Array', () => {
      interface TodoItem {
        id: number;
        title: string;
        meta: { tags: string[]; priority: number };
      }

      const yArray = doc.getArray<TodoItem>('todos');
      yArray.insert(0, [
        { id: 1, title: 'First', meta: { tags: ['a'], priority: 1 } },
        { id: 2, title: 'Second', meta: { tags: ['b'], priority: 2 } },
        { id: 3, title: 'Third', meta: { tags: ['c'], priority: 3 } },
      ]);

      const todosSig = yjsSignal<TodoItem[]>(yArray);
      const deleteSpy = vi.spyOn(yArray, 'delete');
      const insertSpy = vi.spyOn(yArray, 'insert');

      // Append a new object with fresh clones of existing prefix items
      todosSig.update((items) => [
        ...items.map((item) => ({ ...item, meta: { ...item.meta, tags: [...item.meta.tags] } })),
        { id: 4, title: 'Fourth', meta: { tags: ['d'], priority: 4 } },
      ]);

      expect(deleteSpy).not.toHaveBeenCalled();
      expect(insertSpy).toHaveBeenCalledTimes(1);
      expect(insertSpy).toHaveBeenCalledWith(3, [
        { id: 4, title: 'Fourth', meta: { tags: ['d'], priority: 4 } },
      ]);

      deleteSpy.mockClear();
      insertSpy.mockClear();

      // Edit only the middle object; prefix (index 0) and suffix (indices 2, 3) should not be deleted
      todosSig.update((items) =>
        items.map((item) =>
          item.id === 2
            ? { ...item, title: 'Second (edited)' }
            : { ...item, meta: { ...item.meta, tags: [...item.meta.tags] } },
        ),
      );

      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(deleteSpy).toHaveBeenCalledWith(1, 1);
      expect(insertSpy).toHaveBeenCalledTimes(1);
      expect(insertSpy).toHaveBeenCalledWith(1, [
        { id: 2, title: 'Second (edited)', meta: { tags: ['b'], priority: 2 } },
      ]);

      deleteSpy.mockClear();
      insertSpy.mockClear();

      // Identical structural snapshot produces zero Y.Array mutations
      todosSig.set(todosSig().map((item) => structuredClone(item)));
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it('should handle structural equality edge cases (NaN, Uint8Array, nested arrays, key mismatches)', () => {
      const yArray = doc.getArray<any>('edge-cases');
      const bytesA = new Uint8Array([1, 2, 3]);
      yArray.insert(0, [Number.NaN, bytesA, [1, [2, 3]], { a: 1, b: null }]);

      const sig = yjsSignal<any[]>(yArray);
      const deleteSpy = vi.spyOn(yArray, 'delete');
      const insertSpy = vi.spyOn(yArray, 'insert');

      // Structurally identical values produce zero mutations
      sig.set([Number.NaN, new Uint8Array([1, 2, 3]), [1, [2, 3]], { a: 1, b: null }]);
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(insertSpy).not.toHaveBeenCalled();

      // Changing a single byte in Uint8Array only splices index 1
      sig.set([Number.NaN, new Uint8Array([1, 9, 3]), [1, [2, 3]], { a: 1, b: null }]);
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(deleteSpy).toHaveBeenCalledWith(1, 1);
      expect(insertSpy).toHaveBeenCalledTimes(1);

      deleteSpy.mockClear();
      insertSpy.mockClear();

      // Changing object key set only splices index 3
      sig.set([Number.NaN, new Uint8Array([1, 9, 3]), [1, [2, 3]], { a: 1, c: null }]);
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(deleteSpy).toHaveBeenCalledWith(3, 1);
      expect(insertSpy).toHaveBeenCalledTimes(1);
    });

    it('should compare existing Y.AbstractType elements via toJSON() against plain objects', () => {
      const yArray = doc.getArray<any>('mixed-items');
      const itemA = new Y.Map<any>();
      itemA.set('id', 1);
      itemA.set('label', 'Alpha');
      const itemB = new Y.Map<any>();
      itemB.set('id', 2);
      itemB.set('label', 'Beta');
      yArray.insert(0, [itemA, itemB]);

      const sig = yjsSignal<Array<{ id: number; label: string }>>(yArray);
      const deleteSpy = vi.spyOn(yArray, 'delete');

      // Append a plain object while keeping existing Y.Map snapshots unchanged
      sig.update((items) => [...items, { id: 3, label: 'Gamma' }]);

      expect(deleteSpy).not.toHaveBeenCalled();
      expect(yArray.get(0)).toBe(itemA);
      expect(yArray.get(1)).toBe(itemB);
      expect(yArray.get(2)).toEqual({ id: 3, label: 'Gamma' });
    });

    it('should support custom equal comparator in YjsSignalOptions for Y.Array reconciliation', () => {
      interface RecordItem {
        id: string;
        updatedAt: number;
        draftNote?: string;
      }

      const yArray = doc.getArray<RecordItem>('records');
      yArray.insert(0, [
        { id: 'r1', updatedAt: 100, draftNote: 'v1' },
        { id: 'r2', updatedAt: 200, draftNote: 'v1' },
      ]);

      const equal = vi.fn(
        (a: RecordItem, b: RecordItem) => a.id === b.id && a.updatedAt === b.updatedAt,
      );
      const sig = yjsSignal<RecordItem[]>(yArray, { equal });
      const deleteSpy = vi.spyOn(yArray, 'delete');
      const insertSpy = vi.spyOn(yArray, 'insert');

      // Same id & updatedAt: custom comparator considers items equal -> no Y.Array splice
      sig.set([
        { id: 'r1', updatedAt: 100, draftNote: 'ignored-change' },
        { id: 'r2', updatedAt: 200, draftNote: 'ignored-change' },
      ]);

      expect(equal).toHaveBeenCalled();
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(insertSpy).not.toHaveBeenCalled();

      // Updating updatedAt on second item splices only index 1
      sig.set([
        { id: 'r1', updatedAt: 100, draftNote: 'v1' },
        { id: 'r2', updatedAt: 201, draftNote: 'v2' },
      ]);

      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(deleteSpy).toHaveBeenCalledWith(1, 1);
      expect(insertSpy).toHaveBeenCalledTimes(1);
      expect(insertSpy).toHaveBeenCalledWith(1, [{ id: 'r2', updatedAt: 201, draftNote: 'v2' }]);
    });

    it('should preserve concurrent object-array appends across two synced Y.Doc peers', () => {
      interface Card {
        id: string;
        text: string;
      }

      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const arrA = docA.getArray<Card>('cards');
      const arrB = docB.getArray<Card>('cards');

      arrA.insert(0, [
        { id: '1', text: 'Initial 1' },
        { id: '2', text: 'Initial 2' },
      ]);
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

      const sigA = yjsSignal<Card[]>(arrA);
      const sigB = yjsSignal<Card[]>(arrB);

      // Concurrent appends while offline
      sigA.update((items) => [...items, { id: '3', text: 'From Peer A' }]);
      sigB.update((items) => [...items, { id: '4', text: 'From Peer B' }]);

      // Bidirectional sync
      const updateFromA = Y.encodeStateAsUpdate(docA);
      const updateFromB = Y.encodeStateAsUpdate(docB);
      Y.applyUpdate(docA, updateFromB);
      Y.applyUpdate(docB, updateFromA);

      expect(sigA()).toEqual(sigB());
      expect(sigA()).toHaveLength(4);
      expect(sigA().map((c) => c.id)).toEqual(expect.arrayContaining(['1', '2', '3', '4']));

      docA.destroy();
      docB.destroy();
    });

    it('should preserve concurrent edits to distinct objects in a Y.Array across two peers', () => {
      interface Task {
        id: string;
        title: string;
        done: boolean;
      }

      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const arrA = docA.getArray<Task>('tasks');
      const arrB = docB.getArray<Task>('tasks');

      arrA.insert(0, [
        { id: 't1', title: 'Task 1', done: false },
        { id: 't2', title: 'Task 2', done: false },
        { id: 't3', title: 'Task 3', done: false },
      ]);
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

      const sigA = yjsSignal<Task[]>(arrA);
      const sigB = yjsSignal<Task[]>(arrB);

      // Peer A edits first task while Peer B concurrently edits third task
      sigA.update((tasks) =>
        tasks.map((task) => (task.id === 't1' ? { ...task, done: true } : { ...task })),
      );
      sigB.update((tasks) =>
        tasks.map((task) =>
          task.id === 't3' ? { ...task, title: 'Task 3 (updated)' } : { ...task },
        ),
      );

      // Bidirectional sync
      const updateFromA = Y.encodeStateAsUpdate(docA);
      const updateFromB = Y.encodeStateAsUpdate(docB);
      Y.applyUpdate(docA, updateFromB);
      Y.applyUpdate(docB, updateFromA);

      const expected: Task[] = [
        { id: 't1', title: 'Task 1', done: true },
        { id: 't2', title: 'Task 2', done: false },
        { id: 't3', title: 'Task 3 (updated)', done: false },
      ];
      expect(sigA()).toEqual(expected);
      expect(sigB()).toEqual(expected);

      docA.destroy();
      docB.destroy();
    });
  });

  describe('Y.Text synchronization', () => {
    it('should synchronize Y.Text bidirectionally and reconcile strings', () => {
      const yText = doc.getText('content');
      yText.insert(0, 'Hello');

      const textSig = yjsSignal<string>(yText);
      expect(textSig()).toBe('Hello');

      // Update with append
      textSig.set('Hello World');
      expect(yText.toString()).toBe('Hello World');

      // Update with identical content (no-op)
      textSig.set('Hello World');
      expect(yText.toString()).toBe('Hello World');

      // Clear text
      textSig.set('');
      expect(yText.toString()).toBe('');

      // Insert from empty
      textSig.set('Fresh start');
      expect(yText.toString()).toBe('Fresh start');

      // Change middle of string (common prefix and suffix)
      textSig.set('Fresh great start');
      expect(yText.toString()).toBe('Fresh great start');

      // Delete part of text (deleteCount > 0)
      textSig.set('Fresh start');
      expect(yText.toString()).toBe('Fresh start');

      // External edit
      yText.insert(11, '!');
      expect(textSig()).toBe('Fresh start!');
    });

    it('should seed initial string when Y.Text is empty', () => {
      const yText = doc.getText('note');
      const noteSig = yjsSignal<string>(yText, { initialValue: 'Initial Note Content' });

      expect(noteSig()).toBe('Initial Note Content');
      expect(yText.toString()).toBe('Initial Note Content');
    });
  });

  describe('Nested CRDT preservation', () => {
    it('should preserve nested Y.Map, Y.Array, and Y.Text instances during reconciliation', () => {
      const rootMap = doc.getMap('nestedRoot');
      const childMap = new Y.Map();
      const childArray = new Y.Array();
      const childText = new Y.Text();

      childMap.set('role', 'admin');
      childArray.push(['tag1']);
      childText.insert(0, 'bio description');

      rootMap.set('user', childMap);
      rootMap.set('tags', childArray);
      rootMap.set('bio', childText);

      const sig = yjsSignal<any>(rootMap);

      expect(sig()).toEqual({
        user: { role: 'admin' },
        tags: ['tag1'],
        bio: 'bio description',
      });

      // Update nested structures via root signal
      sig.set({
        user: { role: 'superadmin', active: true },
        tags: ['tag1', 'tag2'],
        bio: 'updated bio description',
      });

      // Assert nested instances are retained
      expect(rootMap.get('user')).toBe(childMap);
      expect(rootMap.get('tags')).toBe(childArray);
      expect(rootMap.get('bio')).toBe(childText);
      expect(childMap.get('role')).toBe('superadmin');
      expect(childMap.get('active')).toBe(true);
      expect(childArray.toArray()).toEqual(['tag1', 'tag2']);
      expect(childText.toString()).toBe('updated bio description');
    });
  });

  describe('Batching modes', () => {
    it('should batch rapid updates with microtask mode', async () => {
      const yArray = doc.getArray<number>('microtask-arr');
      const sig = yjsSignal<number[]>(yArray, { batching: 'microtask' });

      for (let i = 1; i <= 5; i++) {
        yArray.push([i]);
      }

      // Not updated immediately in microtask mode
      expect(sig()).toEqual([]);

      await Promise.resolve();
      expect(sig()).toEqual([1, 2, 3, 4, 5]);
    });

    it('should batch updates with animationFrame mode', async () => {
      vi.useFakeTimers();
      const rafCallbacks: FrameRequestCallback[] = [];
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      });

      const yArray = doc.getArray<number>('raf-arr');
      const sig = yjsSignal<number[]>(yArray, { batching: 'animationFrame' });

      yArray.push([10]);
      yArray.push([20]);

      expect(sig()).toEqual([]);
      expect(rafCallbacks.length).toBe(1);

      // Trigger animationFrame callback
      rafCallbacks[0](0);
      expect(sig()).toEqual([10, 20]);

      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('should debounce rapid updates when batching is a number (ms)', () => {
      vi.useFakeTimers();
      const yArray = doc.getArray<number>('debounce-arr');
      const sig = yjsSignal<number[]>(yArray, { batching: 100 });

      yArray.push([1]);
      vi.advanceTimersByTime(50);
      expect(sig()).toEqual([]);

      // Second push resets debounce timer
      yArray.push([2]);
      vi.advanceTimersByTime(50);
      expect(sig()).toEqual([]);

      vi.advanceTimersByTime(50);
      expect(sig()).toEqual([1, 2]);

      vi.useRealTimers();
    });
  });

  describe('Undo/Redo integration and DestroyRef cleanup', () => {
    it('should work seamlessly with Y.UndoManager', () => {
      const yMap = doc.getMap<string>('undoMap');
      const undoManager = new Y.UndoManager(yMap, {
        trackedOrigins: new Set(['yjs-signal']),
      });

      const sig = yjsSignal<Record<string, string>>(yMap);

      sig.set({ name: 'First' });
      undoManager.stopCapturing();

      sig.set({ name: 'Second' });
      expect(sig()).toEqual({ name: 'Second' });

      undoManager.undo();
      expect(sig()).toEqual({ name: 'First' });

      undoManager.redo();
      expect(sig()).toEqual({ name: 'Second' });
    });

    it('should clean up observer when DestroyRef is provided or injected', () => {
      const yMap = doc.getMap<string>('destroyMap');
      let sig: any;

      runInInjectionContext(injector, () => {
        sig = yjsSignal<Record<string, string>>(yMap);
      });

      sig.set({ title: 'Before Destroy' });
      expect(sig()).toEqual({ title: 'Before Destroy' });

      // Destroy the injector
      injector.destroy();

      // External update after destroy should no longer update the signal
      yMap.set('title', 'After Destroy');
      expect(sig()).toEqual({ title: 'Before Destroy' });
    });

    it('should cancel pending debounce timeout on destroy', () => {
      vi.useFakeTimers();
      const yArray = doc.getArray<number>('destroy-debounce');
      let sig: any;

      runInInjectionContext(injector, () => {
        sig = yjsSignal<number[]>(yArray, { batching: 200 });
      });

      yArray.push([1]);
      injector.destroy();

      vi.advanceTimersByTime(300);
      // Since it was destroyed before timer fired, signal remains unchanged
      expect(sig()).toEqual([]);

      vi.useRealTimers();
    });

    it('should allow creating signal outside injection context without explicit destroyRef', () => {
      const yMap = doc.getMap<string>('noDiMap');
      const sig = yjsSignal<Record<string, string>>(yMap);
      sig.set({ key: 'val' });
      expect(sig()).toEqual({ key: 'val' });
    });
  });

  describe('Recursive Y.Array CRDT reconciliation & structural equality', () => {
    interface TaskItem {
      id: string;
      title: string;
      done: boolean;
      score: number;
    }

    function create500ItemArray(targetDoc: Y.Doc): {
      yArray: Y.Array<Y.Map<any>>;
      originalMaps: Y.Map<any>[];
    } {
      const yArray = targetDoc.getArray<Y.Map<any>>('tasks');
      const originalMaps: Y.Map<any>[] = [];
      targetDoc.transact(() => {
        for (let i = 0; i < 500; i++) {
          const item = new Y.Map<any>();
          item.set('id', `task-${i}`);
          item.set('title', `Task #${i}`);
          item.set('done', false);
          item.set('score', i);
          originalMaps.push(item);
        }
        yArray.insert(0, originalMaps);
      });
      return { yArray, originalMaps };
    }

    it('should preserve all 500 nested Y.Map instances on sig.set and sig.update', () => {
      const { yArray, originalMaps } = create500ItemArray(doc);
      const sig = yjsSignal<TaskItem[]>(yArray);

      // Update one field via sig.update
      sig.update((items) =>
        items.map((item, idx) => (idx === 250 ? { ...item, title: 'Updated #250' } : item)),
      );

      for (let i = 0; i < 500; i++) {
        expect(yArray.get(i)).toBeInstanceOf(Y.Map);
        expect(yArray.get(i)).toBe(originalMaps[i]);
      }
      expect(yArray.get(250).get('title')).toBe('Updated #250');

      // Update via sig.set with structurally cloned array
      const cloned = sig().map((item, idx) =>
        idx === 499 ? { ...item, done: true } : { ...item },
      );
      sig.set(cloned);

      for (let i = 0; i < 500; i++) {
        expect(yArray.get(i)).toBeInstanceOf(Y.Map);
        expect(yArray.get(i)).toBe(originalMaps[i]);
      }
      expect(yArray.get(499).get('done')).toBe(true);
    });

    it('should emit < 2,000 bytes and keep state growth < 1.1x with gc: false and Y.UndoManager over 50 updates', () => {
      const noGcDoc = new Y.Doc({ gc: false });
      const { yArray, originalMaps } = create500ItemArray(noGcDoc);
      const undoManager = new Y.UndoManager(yArray, {
        trackedOrigins: new Set(['yjs-signal']),
      });

      const sig = yjsSignal<TaskItem[]>(yArray);
      const initialStateBytes = Y.encodeStateAsUpdate(noGcDoc).byteLength;

      let totalEmittedBytes = 0;
      let deletedArrayItems = 0;
      noGcDoc.on('update', (update: Uint8Array) => {
        totalEmittedBytes += update.byteLength;
      });
      yArray.observe((event) => {
        for (const op of event.changes.delta) {
          if (op.delete) {
            deletedArrayItems += op.delete;
          }
        }
      });

      for (let i = 0; i < 50; i++) {
        sig.update((items) =>
          items.map((item, idx) => (idx === i ? { ...item, score: item.score + 1 } : item)),
        );
        undoManager.stopCapturing();
      }

      const finalStateBytes = Y.encodeStateAsUpdate(noGcDoc).byteLength;

      expect(deletedArrayItems).toBe(0);
      expect(totalEmittedBytes).toBeLessThan(2000);
      expect(finalStateBytes / initialStateBytes).toBeLessThan(1.1);
      for (let i = 0; i < 500; i++) {
        expect(yArray.get(i)).toBe(originalMaps[i]);
      }
    });

    it('should preserve nested Y.Array and Y.Text items inside Y.Array during reconciliation', () => {
      const yArray = doc.getArray<any>('mixed');
      const nestedArr = new Y.Array<string>();
      nestedArr.push(['a', 'b']);
      const nestedText = new Y.Text('hello');
      const nestedMap = new Y.Map<any>();
      nestedMap.set('k', 1);

      yArray.insert(0, [nestedMap, nestedArr, nestedText, 'plain']);
      const sig = yjsSignal<any[]>(yArray);

      sig.set([{ k: 2 }, ['a', 'b', 'c'], 'hello world', 'plain-updated']);

      expect(yArray.get(0)).toBe(nestedMap);
      expect(yArray.get(1)).toBe(nestedArr);
      expect(yArray.get(2)).toBe(nestedText);
      expect(nestedMap.get('k')).toBe(2);
      expect(nestedArr.toArray()).toEqual(['a', 'b', 'c']);
      expect(nestedText.toString()).toBe('hello world');
      expect(yArray.get(3)).toBe('plain-updated');
    });

    it('should compare plain objects and arrays structurally without triggering delete/insert cycles', () => {
      const yArray = doc.getArray<any>('plainObjects');
      yArray.insert(0, [
        { id: 1, tags: ['a', 'b'] },
        { id: 2, tags: ['c'] },
        { id: 3, tags: ['d'] },
      ]);

      const sig = yjsSignal<Array<{ id: number; tags: string[] }>>(yArray);

      let spliceEvents = 0;
      yArray.observe(() => {
        spliceEvents++;
      });

      // Set structurally identical clones -> zero mutations
      sig.set([
        { id: 1, tags: ['a', 'b'] },
        { id: 2, tags: ['c'] },
        { id: 3, tags: ['d'] },
      ]);
      expect(spliceEvents).toBe(0);

      // Modify only middle item -> only 1 event, prefix/suffix untouched
      let deletedCount = 0;
      yArray.observe((event) => {
        for (const op of event.changes.delta) {
          if (op.delete) deletedCount += op.delete;
        }
      });

      sig.set([
        { id: 1, tags: ['a', 'b'] },
        { id: 2, tags: ['c', 'x'] },
        { id: 3, tags: ['d'] },
      ]);
      expect(deletedCount).toBe(1);
      expect(yArray.toArray()).toEqual([
        { id: 1, tags: ['a', 'b'] },
        { id: 2, tags: ['c', 'x'] },
        { id: 3, tags: ['d'] },
      ]);
    });

    it('should handle mixed equal, reconcilable, and replaced items plus tail delete/insert', () => {
      const yArray = doc.getArray<any>('mixedPositional');
      const m0 = new Y.Map<any>();
      m0.set('v', 1);
      const m2 = new Y.Map<any>();
      m2.set('v', 3);
      yArray.insert(0, [m0, 'mid', m2, 'tail']);

      const sig = yjsSignal<any[]>(yArray);
      // Update m0, keep 'mid', update m2, delete 'tail'
      sig.set([{ v: 10 }, 'mid', { v: 30 }]);
      expect(yArray.get(0)).toBe(m0);
      expect(yArray.get(2)).toBe(m2);
      expect(yArray.length).toBe(3);

      // Update m0 and append new tail
      sig.set([{ v: 11 }, 'mid-changed', { v: 30 }, 'new-tail']);
      expect(yArray.get(0)).toBe(m0);
      expect(yArray.get(2)).toBe(m2);
      expect(yArray.toJSON()).toEqual([{ v: 11 }, 'mid-changed', { v: 30 }, 'new-tail']);
    });
  });

  describe('trackBy reconciliation', () => {
    interface RecordItem {
      id: string;
      label: string;
    }

    function createTrackedArray(targetDoc: Y.Doc): {
      yArray: Y.Array<Y.Map<any>>;
      maps: Map<string, Y.Map<any>>;
    } {
      const yArray = targetDoc.getArray<Y.Map<any>>('tracked');
      const maps = new Map<string, Y.Map<any>>();
      targetDoc.transact(() => {
        for (const id of ['a', 'b', 'c', 'd']) {
          const m = new Y.Map<any>();
          m.set('id', id);
          m.set('label', `Label ${id}`);
          maps.set(id, m);
          yArray.push([m]);
        }
      });
      return { yArray, maps };
    }

    it('should preserve nested Y.Map identity when inserting at index 0', () => {
      const { yArray, maps } = createTrackedArray(doc);
      const sig = yjsSignal<RecordItem[]>(yArray, {
        trackBy: (item) => item.id,
      });

      sig.update((items) => [
        { id: 'new-0', label: 'Prepended' },
        ...items.map((it) => (it.id === 'b' ? { ...it, label: 'Updated b' } : it)),
      ]);

      expect(yArray.length).toBe(5);
      expect(yArray.get(1)).toBe(maps.get('a'));
      expect(yArray.get(2)).toBe(maps.get('b'));
      expect(yArray.get(3)).toBe(maps.get('c'));
      expect(yArray.get(4)).toBe(maps.get('d'));
      expect(maps.get('b')!.get('label')).toBe('Updated b');
    });

    it('should preserve nested Y.Map identity when deleting from the middle', () => {
      const { yArray, maps } = createTrackedArray(doc);
      const sig = yjsSignal<RecordItem[]>(yArray, {
        trackBy: (item) => item.id,
      });

      sig.update((items) => items.filter((it) => it.id !== 'b' && it.id !== 'c'));

      expect(yArray.length).toBe(2);
      expect(yArray.get(0)).toBe(maps.get('a'));
      expect(yArray.get(1)).toBe(maps.get('d'));
    });

    it('should preserve LIS Y.Map identities and CRDT structure when reordering items', () => {
      const { yArray, maps } = createTrackedArray(doc);
      const sig = yjsSignal<RecordItem[]>(yArray, {
        trackBy: (item) => item.id,
      });

      // Move 'd' to the front: LIS is ['a', 'b', 'c']
      sig.set([
        { id: 'd', label: 'Moved d' },
        { id: 'a', label: 'Label a' },
        { id: 'b', label: 'Updated b' },
        { id: 'c', label: 'Label c' },
      ]);

      expect(yArray.length).toBe(4);
      expect(yArray.get(0)).toBeInstanceOf(Y.Map);
      expect(yArray.get(0).get('id')).toBe('d');
      expect(yArray.get(0).get('label')).toBe('Moved d');
      expect(yArray.get(1)).toBe(maps.get('a'));
      expect(yArray.get(2)).toBe(maps.get('b'));
      expect(yArray.get(3)).toBe(maps.get('c'));
      expect(maps.get('b')!.get('label')).toBe('Updated b');
    });

    it('should handle duplicate keys, undefined keys, and plain objects with trackBy', () => {
      const yArray = doc.getArray<any>('trackedPlain');
      yArray.insert(0, [{ id: 'dup', v: 1 }, { id: 'dup', v: 2 }, { v: 3 }]);

      const sig = yjsSignal<any[]>(yArray, {
        trackBy: (item) => item?.id,
      });

      sig.set([
        { id: 'dup', v: 1 },
        { id: 'dup', v: 20 },
        { id: 'new', v: 4 },
      ]);

      expect(yArray.toJSON()).toEqual([
        { id: 'dup', v: 1 },
        { id: 'dup', v: 20 },
        { id: 'new', v: 4 },
      ]);
    });
  });

  describe('Incremental Y.YEvent delta patching & structural sharing', () => {
    it('should patch nested Y.Map inside Y.Array synchronously without calling yType.toJSON() and preserve sibling references', () => {
      const yArray = doc.getArray<Y.Map<any>>('items');
      doc.transact(() => {
        for (let i = 0; i < 20; i++) {
          const m = new Y.Map<any>();
          m.set('id', i);
          m.set('title', `Item ${i}`);
          yArray.push([m]);
        }
      });

      const sig = yjsSignal<Array<{ id: number; title: string }>>(yArray);
      const before = sig();
      const beforeItem0 = before[0];
      const beforeItem5 = before[5];
      const beforeItem19 = before[19];

      const toJsonSpy = vi.spyOn(yArray, 'toJSON');

      // Remote single-field update
      doc.transact(() => {
        yArray.get(5).set('title', 'Remote Item 5');
      }, 'remote-peer');

      const after = sig();
      expect(toJsonSpy).not.toHaveBeenCalled();
      expect(after).not.toBe(before);
      expect(after[5]).not.toBe(beforeItem5);
      expect(after[5].title).toBe('Remote Item 5');
      // Previous snapshot is not mutated in place
      expect(beforeItem5.title).toBe('Item 5');
      // Unchanged siblings preserve strict === identity
      expect(after[0]).toBe(beforeItem0);
      expect(after[19]).toBe(beforeItem19);
    });

    it('should incrementally patch Y.MapEvent add, update, and delete on nested maps', () => {
      const rootMap = doc.getMap<any>('root');
      const left = new Y.Map<any>();
      left.set('a', 1);
      left.set('b', 2);
      const right = new Y.Map<any>();
      right.set('x', 10);
      rootMap.set('left', left);
      rootMap.set('right', right);

      const sig = yjsSignal<Record<string, any>>(rootMap);
      const before = sig();
      const toJsonSpy = vi.spyOn(rootMap, 'toJSON');

      doc.transact(() => {
        left.set('a', 100);
        left.set('c', 3);
        left.delete('b');
      }, 'remote-peer');

      const after = sig();
      expect(toJsonSpy).not.toHaveBeenCalled();
      expect(after).not.toBe(before);
      expect(after['left']).toEqual({ a: 100, c: 3 });
      expect(after['right']).toBe(before['right']);
      expect(before['left']).toEqual({ a: 1, b: 2 });
    });

    it('should incrementally patch Y.ArrayEvent insert, delete, and retain with structural sharing', () => {
      const yArray = doc.getArray<Y.Map<any>>('list');
      doc.transact(() => {
        for (const id of ['a', 'b', 'c']) {
          const m = new Y.Map<any>();
          m.set('id', id);
          yArray.push([m]);
        }
      });

      const sig = yjsSignal<Array<{ id: string }>>(yArray);
      const before = sig();
      const toJsonSpy = vi.spyOn(yArray, 'toJSON');

      doc.transact(() => {
        const inserted = new Y.Map<any>();
        inserted.set('id', 'x');
        yArray.delete(1, 1);
        yArray.insert(1, [inserted]);
      }, 'remote-peer');

      const after = sig();
      expect(toJsonSpy).not.toHaveBeenCalled();
      expect(after).toEqual([{ id: 'a' }, { id: 'x' }, { id: 'c' }]);
      expect(after[0]).toBe(before[0]);
      expect(after[2]).toBe(before[2]);
    });

    it('should incrementally patch Y.TextEvent on root and nested Y.Text without calling toJSON()', () => {
      const rootMap = doc.getMap<any>('doc');
      const bio = new Y.Text('Hello World');
      const meta = new Y.Map<any>();
      meta.set('author', 'Alice');
      rootMap.set('bio', bio);
      rootMap.set('meta', meta);

      const sig = yjsSignal<{ bio: string; meta: { author: string } }>(rootMap);
      const before = sig();
      const toJsonSpy = vi.spyOn(rootMap, 'toJSON');

      doc.transact(() => {
        bio.delete(5, 6);
        bio.insert(5, ' Angular');
      }, 'remote-peer');

      const after = sig();
      expect(toJsonSpy).not.toHaveBeenCalled();
      expect(after.bio).toBe('Hello Angular');
      expect(after.meta).toBe(before.meta);
    });

    it('should queue and apply batched events in order and fall back to getSnapshot when queue overflows', async () => {
      const yArray = doc.getArray<Y.Map<any>>('batched');
      doc.transact(() => {
        for (let i = 0; i < 5; i++) {
          const m = new Y.Map<any>();
          m.set('count', 0);
          yArray.push([m]);
        }
      });

      const sig = yjsSignal<Array<{ count: number }>>(yArray, { batching: 'microtask' });
      const before = sig();
      const toJsonSpy = vi.spyOn(yArray, 'toJSON');

      // 3 queued remote transactions -> incremental patch, no toJSON()
      doc.transact(() => yArray.get(0).set('count', 1), 'remote');
      doc.transact(() => yArray.get(0).set('count', 2), 'remote');
      doc.transact(() => yArray.get(2).set('count', 9), 'remote');

      expect(sig()).toBe(before);
      await Promise.resolve();

      const afterSmallBatch = sig();
      expect(toJsonSpy).not.toHaveBeenCalled();
      expect(afterSmallBatch[0].count).toBe(2);
      expect(afterSmallBatch[2].count).toBe(9);
      expect(afterSmallBatch[4]).toBe(before[4]);

      // Overflow queue (> 64 events) -> falls back to getSnapshot(yType)
      for (let i = 0; i < 70; i++) {
        doc.transact(() => yArray.get(1).set('count', i + 1), 'remote');
      }
      await Promise.resolve();

      expect(toJsonSpy).toHaveBeenCalledTimes(1);
      expect(sig()[1].count).toBe(70);
    });

    it('should discard stale queued patches when a local sig.set occurs before batch flush', async () => {
      const yMap = doc.getMap<any>('race');
      yMap.set('a', 1);
      const sig = yjsSignal<Record<string, number>>(yMap, { batching: 'microtask' });

      doc.transact(() => yMap.set('a', 2), 'remote');
      // Local write overrides before microtask flushes
      sig.set({ a: 99 });

      await Promise.resolve();
      expect(sig()).toEqual({ a: 99 });
      expect(yMap.get('a')).toBe(99);
    });

    it('should fall back to getSnapshot for unsupported Y.XmlFragment events', () => {
      const rootMap = doc.getMap<any>('xmlContainer');
      const xml = new Y.XmlFragment();
      rootMap.set('xml', xml);

      const sig = yjsSignal<Record<string, any>>(rootMap);
      const toJsonSpy = vi.spyOn(rootMap, 'toJSON');

      doc.transact(() => {
        const el = new Y.XmlElement('p');
        el.insert(0, [new Y.XmlText('hi')]);
        xml.insert(0, [el]);
      }, 'remote-peer');

      expect(toJsonSpy).toHaveBeenCalledTimes(1);
      expect(sig()['xml']).toContain('<p>hi</p>');
    });

    it('should fall back to getSnapshot on multi-event transactions with array splice and child mutation', () => {
      const yArray = doc.getArray<Y.Map<any>>('multiEvent');
      const m0 = new Y.Map<any>();
      m0.set('v', 'first');
      const m1 = new Y.Map<any>();
      m1.set('v', 'second');
      yArray.insert(0, [m0, m1]);

      const sig = yjsSignal<Array<{ v: string }>>(yArray);
      const toJsonSpy = vi.spyOn(yArray, 'toJSON');

      doc.transact(() => {
        const prepended = new Y.Map<any>();
        prepended.set('v', 'zero');
        yArray.insert(0, [prepended]);
        m0.set('v', 'first-edited');
      }, 'remote-peer');

      expect(toJsonSpy).toHaveBeenCalledTimes(1);
      expect(sig()).toEqual([{ v: 'zero' }, { v: 'first-edited' }, { v: 'second' }]);
    });

    it('should fall back to getSnapshot when Y.Text receives a non-string embed delta', () => {
      const yText = doc.getText('embedText');
      yText.insert(0, 'abc');
      const textSig = yjsSignal<string>(yText);
      const textToJsonSpy = vi.spyOn(yText, 'toJSON');

      doc.transact(() => {
        yText.insertEmbed(1, { image: 'pic.png' });
      }, 'remote-peer');

      expect(textToJsonSpy).toHaveBeenCalledTimes(1);
      expect(textSig()).toBe(yText.toJSON());
    });

    it('should patch multi-event transactions on disjoint branches without falling back to toJSON()', () => {
      const rootMap = doc.getMap<any>('disjoint');
      const items = new Y.Array<number>();
      items.push([1, 2]);
      const meta = new Y.Map<any>();
      meta.set('title', 'v1');
      rootMap.set('items', items);
      rootMap.set('meta', meta);

      const sig = yjsSignal<{ items: number[]; meta: { title: string } }>(rootMap);
      const toJsonSpy = vi.spyOn(rootMap, 'toJSON');

      doc.transact(() => {
        items.push([3]);
        meta.set('title', 'v2');
      }, 'remote-peer');

      expect(toJsonSpy).not.toHaveBeenCalled();
      expect(sig()).toEqual({ items: [1, 2, 3], meta: { title: 'v2' } });
    });

    it('should preserve Y.Array and Y.Text CRDT types when reordered with trackBy', () => {
      const yArray = doc.getArray<any>('reorderedCrdts');
      const arrA = new Y.Array<string>();
      arrA.push(['a1']);
      const txtB = new Y.Text('b-text');
      const mapC = new Y.Map<any>();
      mapC.set('id', 'c');
      yArray.insert(0, [arrA, txtB, mapC]);

      const sig = yjsSignal<any[]>(yArray, {
        trackBy: (item) =>
          Array.isArray(item) ? item[0] : typeof item === 'string' ? item : item.id,
      });

      // Reverse order [2, 1, 0]: LIS picks index 0 (arrA); mapC and txtB are cloned as Y.Map / Y.Text
      sig.set([{ id: 'c' }, 'b-text', ['a1', 'a2']]);

      expect(yArray.get(0)).toBeInstanceOf(Y.Map);
      expect(yArray.get(0).get('id')).toBe('c');
      expect(yArray.get(1)).toBeInstanceOf(Y.Text);
      expect(yArray.get(1).toString()).toBe('b-text');
      expect(yArray.get(2)).toBe(arrA);
      expect(yArray.get(2).toArray()).toEqual(['a1', 'a2']);

      // Move arrA to index 0: LIS is [0, 1] (mapC, txtB); arrA is cloned as Y.Array
      const currentMapC = yArray.get(0);
      const currentTxtB = yArray.get(1);
      sig.set([['a1', 'a2', 'a3'], { id: 'c' }, 'b-text']);

      expect(yArray.get(0)).toBeInstanceOf(Y.Array);
      expect(yArray.get(0).toArray()).toEqual(['a1', 'a2', 'a3']);
      expect(yArray.get(1)).toBe(currentMapC);
      expect(yArray.get(2)).toBe(currentTxtB);
    });

    it('should fall back to getSnapshot when snapshot shape does not match incoming patch path', () => {
      const rootMap = doc.getMap<any>('shapeMismatch');
      const nestedArr = new Y.Array<Y.Map<any>>();
      const item0 = new Y.Map<any>();
      item0.set('k', 'v1');
      nestedArr.push([item0]);
      rootMap.set('list', nestedArr);

      const sig = yjsSignal<any>(rootMap);
      const toJsonSpy = vi.spyOn(rootMap, 'toJSON');

      // Detach-style signal mismatch: overwrite signal with incompatible shape via local update on a
      // nested text/array/map while Yjs still has the original structure, then trigger remote event
      const yArr = doc.getArray<any>('arrMismatch');
      yArr.push(['hello']);
      const arrSig = yjsSignal<any>(yArr, { batching: 0 });
      const arrToJsonSpy = vi.spyOn(yArr, 'toJSON');
      // Setting non-array clears yArr; next remote push works cleanly
      arrSig.set('not-an-array');
      doc.transact(() => yArr.push(['recovered']), 'remote-peer');
      expect(arrToJsonSpy).toHaveBeenCalled();
      expect(arrSig()).toEqual(['recovered']);

      // Setting non-object on Y.Map signal triggers map leaf fallback on remote update
      const yMapMismatch = doc.getMap<any>('mapMismatch');
      yMapMismatch.set('a', 1);
      const mapSig = yjsSignal<any>(yMapMismatch);
      const mapToJsonSpy = vi.spyOn(yMapMismatch, 'toJSON');
      mapSig.set('not-an-object');
      doc.transact(() => yMapMismatch.set('b', 2), 'remote-peer');
      expect(mapToJsonSpy).toHaveBeenCalled();
      expect(mapSig()).toEqual({ b: 2 });

      // Setting non-string on Y.Text signal triggers text leaf fallback on remote update
      const yTextMismatch = doc.getText('textMismatch');
      yTextMismatch.insert(0, 'hi');
      const textMismatchSig = yjsSignal<any>(yTextMismatch);
      const textMismatchSpy = vi.spyOn(yTextMismatch, 'toJSON');
      textMismatchSig.set(123);
      doc.transact(() => yTextMismatch.insert(0, '!'), 'remote-peer');
      expect(textMismatchSpy).toHaveBeenCalled();
      expect(textMismatchSig()).toBe('!123');

      // Verify nested Y.Text mid-string edit preserves trailing text (cursor < node.length)
      const yText = doc.getText('midEdit');
      yText.insert(0, 'abcdef');
      const textSig = yjsSignal<string>(yText);
      doc.transact(() => {
        yText.delete(1, 2);
        yText.insert(1, 'XY');
      }, 'remote-peer');
      expect(textSig()).toBe('aXYdef');
      expect(sig()).toEqual({ list: [{ k: 'v1' }] });
      expect(toJsonSpy).not.toHaveBeenCalled();
    });
  });

  describe('reactive room switching, nullish transitions, and SSR', () => {
    afterEach(() => {
      vi.useRealTimers();
      TestBed.resetTestingModule();
    });

    it('should switch Y.Map single-key binding across rooms and route subsequent writes only to room B', () => {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      docA.getMap<string>('settings').set('title', 'Room A Title');
      docB.getMap<string>('settings').set('title', 'Room B Title');

      const activeDoc = signal<Y.Doc>(docA);

      try {
        const titleSig = TestBed.runInInjectionContext(() =>
          yjsSignal<string>(() => activeDoc().getMap<string>('settings'), { key: 'title' }),
        );

        expect(isSignal(titleSig)).toBe(true);
        expect(titleSig()).toBe('Room A Title');

        const mapA = docA.getMap<string>('settings');
        const mapB = docB.getMap<string>('settings');
        const unobserveASpy = vi.spyOn(mapA, 'unobserve');

        // Initial flush with same map should not unobserve
        TestBed.flushEffects();
        expect(unobserveASpy).not.toHaveBeenCalled();

        // Switch to room B
        activeDoc.set(docB);
        TestBed.flushEffects();

        expect(unobserveASpy).toHaveBeenCalledTimes(1);
        expect(titleSig()).toBe('Room B Title');

        // Subsequent .set() and .update() write ONLY to room B
        titleSig.set('Updated B');
        expect(mapB.get('title')).toBe('Updated B');
        expect(mapA.get('title')).toBe('Room A Title');

        titleSig.update((prev) => `${prev}!`);
        expect(mapB.get('title')).toBe('Updated B!');
        expect(mapA.get('title')).toBe('Room A Title');

        // Remote changes on room A no longer affect titleSig
        mapA.set('title', 'Stale Room A Change');
        expect(titleSig()).toBe('Updated B!');

        // Remote changes on room B update titleSig
        mapB.set('title', 'Remote Room B Change');
        expect(titleSig()).toBe('Remote Room B Change');
      } finally {
        docA.destroy();
        docB.destroy();
      }
    });

    it('should switch deep-observed Y.Array and Y.Text bindings across rooms', () => {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      docA.getArray<string>('items').push(['a1']);
      docB.getArray<string>('items').push(['b1', 'b2']);
      docA.getText('notes').insert(0, 'Note A');
      docB.getText('notes').insert(0, 'Note B');

      const activeDoc = signal<Y.Doc>(docA);

      try {
        const { itemsSig, notesSig } = TestBed.runInInjectionContext(() => ({
          itemsSig: yjsSignal<string[]>(() => activeDoc().getArray<string>('items')),
          notesSig: yjsSignal<string>(() => activeDoc().getText('notes')),
        }));

        expect(itemsSig()).toEqual(['a1']);
        expect(notesSig()).toBe('Note A');

        const unobserveArrSpy = vi.spyOn(docA.getArray('items'), 'unobserveDeep');
        const unobserveTextSpy = vi.spyOn(docA.getText('notes'), 'unobserveDeep');

        activeDoc.set(docB);
        TestBed.flushEffects();

        expect(unobserveArrSpy).toHaveBeenCalledTimes(1);
        expect(unobserveTextSpy).toHaveBeenCalledTimes(1);
        expect(itemsSig()).toEqual(['b1', 'b2']);
        expect(notesSig()).toBe('Note B');

        itemsSig.set(['b3']);
        notesSig.set('Note B edited');
        expect(docB.getArray<string>('items').toArray()).toEqual(['b3']);
        expect(docA.getArray<string>('items').toArray()).toEqual(['a1']);
        expect(docB.getText('notes').toString()).toBe('Note B edited');
        expect(docA.getText('notes').toString()).toBe('Note A');
      } finally {
        docA.destroy();
        docB.destroy();
      }
    });

    it('should cancel pending debounce timers and queued microtask patches on room switch', async () => {
      vi.useFakeTimers();

      const docA = new Y.Doc();
      const docB = new Y.Doc();
      docA.getMap<number>('counters').set('count', 1);
      docB.getMap<number>('counters').set('count', 100);

      const activeDoc = signal<Y.Doc>(docA);

      try {
        const debouncedSig = TestBed.runInInjectionContext(() =>
          yjsSignal<Record<string, number>>(() => activeDoc().getMap<number>('counters'), {
            batching: 50,
          }),
        );
        const microtaskSig = TestBed.runInInjectionContext(() =>
          yjsSignal<Record<string, number>>(() => activeDoc().getMap<number>('counters'), {
            batching: 'microtask',
          }),
        );

        expect(debouncedSig()).toEqual({ count: 1 });
        expect(microtaskSig()).toEqual({ count: 1 });

        // Queue remote updates on room A
        docA.getMap<number>('counters').set('count', 2);

        // Switch to room B before debounce timer or microtask fires
        activeDoc.set(docB);
        TestBed.flushEffects();

        expect(debouncedSig()).toEqual({ count: 100 });
        expect(microtaskSig()).toEqual({ count: 100 });

        // Advance timers and flush microtasks — stale room A patches must NOT overwrite room B
        vi.advanceTimersByTime(100);
        await Promise.resolve();

        expect(debouncedSig()).toEqual({ count: 100 });
        expect(microtaskSig()).toEqual({ count: 100 });
      } finally {
        docA.destroy();
        docB.destroy();
      }
    });

    it('should handle nullish reactive inputs gracefully', () => {
      const docA = new Y.Doc();
      docA.getMap<string>('settings').set('title', 'Active Room');
      const target = signal<Y.Map<string> | null | undefined>(null);

      try {
        const titleSig = TestBed.runInInjectionContext(() =>
          yjsSignal<string>(target, { key: 'title', initialValue: 'Fallback' }),
        );

        expect(titleSig()).toBe('Fallback');
        // Setting while null updates local signal without throwing
        expect(() => titleSig.set('Offline Edit')).not.toThrow();
        expect(titleSig()).toBe('Offline Edit');

        // Bind to active room
        target.set(docA.getMap<string>('settings'));
        TestBed.flushEffects();
        expect(titleSig()).toBe('Active Room');

        // Detach back to undefined
        target.set(undefined);
        TestBed.flushEffects();
        expect(titleSig()).toBe('Fallback');

        // Remote mutation on room A does not affect detached signal
        docA.getMap<string>('settings').set('title', 'Ignored');
        expect(titleSig()).toBe('Fallback');
      } finally {
        docA.destroy();
      }
    });

    it('should fail fast when reactive input is used outside an injection context without options.injector', () => {
      const target = signal<Y.Map<string> | null>(doc.getMap<string>('settings'));

      expect(() => yjsSignal<Record<string, string>>(target)).toThrow(
        /injection context|options\.injector/i,
      );
    });

    it('should accept explicit options.injector when reactive input is used outside an injection context', () => {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      docA.getMap<string>('settings').set('title', 'A');
      docB.getMap<string>('settings').set('title', 'B');
      const activeDoc = signal<Y.Doc>(docA);

      try {
        const titleSig = yjsSignal<string>(() => activeDoc().getMap<string>('settings'), {
          key: 'title',
          injector: TestBed.inject(EnvironmentInjector),
        });

        expect(titleSig()).toBe('A');

        activeDoc.set(docB);
        TestBed.flushEffects();
        expect(titleSig()).toBe('B');
      } finally {
        docA.destroy();
        docB.destroy();
      }
    });

    it('should return an inert WritableSignal on SSR without observing or invoking reactive getter', () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
      });

      const yMap = doc.getMap<string>('settings');
      const observeSpy = vi.spyOn(yMap, 'observe');
      const getter = vi.fn(() => yMap);

      const titleSig = TestBed.runInInjectionContext(() =>
        yjsSignal<string>(getter, { key: 'title', initialValue: 'SSR Default' }),
      );
      TestBed.flushEffects();

      expect(isSignal(titleSig)).toBe(true);
      expect(getter).not.toHaveBeenCalled();
      expect(observeSpy).not.toHaveBeenCalled();
      expect(titleSig()).toBe('SSR Default');

      titleSig.set('SSR Updated');
      expect(titleSig()).toBe('SSR Updated');
      expect(yMap.has('title')).toBe(false);
    });
  });
});
