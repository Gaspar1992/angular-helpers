import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { historySignal } from './history-signal';

describe('historySignal', () => {
  it('should throw when called outside an injection context without an injector', () => {
    const source = signal(0);
    expect(() => historySignal(source)).toThrow();
  });

  it('should track undo and redo history via set, update, and external source writes', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal('a');
      const history = historySignal(source);

      TestBed.tick();
      expect(history.value()).toBe('a');
      expect(history.canUndo()).toBe(false);
      expect(history.canRedo()).toBe(false);
      expect(history.undoSize()).toBe(0);
      expect(history.redoSize()).toBe(0);

      // No-op when undo/redo called on empty stacks
      history.undo();
      history.redo();
      expect(history.value()).toBe('a');

      // Direct set
      history.set('b');
      TestBed.tick();
      expect(history.value()).toBe('b');
      expect(source()).toBe('b');
      expect(history.canUndo()).toBe(true);
      expect(history.undoSize()).toBe(1);

      // Direct update
      history.update((v) => `${v}c`);
      TestBed.tick();
      expect(history.value()).toBe('bc');
      expect(history.undoSize()).toBe(2);

      // External write to source signal
      source.set('d');
      TestBed.tick();
      expect(history.value()).toBe('d');
      expect(history.undoSize()).toBe(3);

      // Undo twice
      history.undo();
      TestBed.tick();
      expect(history.value()).toBe('bc');
      expect(history.canRedo()).toBe(true);
      expect(history.redoSize()).toBe(1);

      history.undo();
      TestBed.tick();
      expect(history.value()).toBe('b');
      expect(history.redoSize()).toBe(2);

      // Redo once
      history.redo();
      TestBed.tick();
      expect(history.value()).toBe('bc');
      expect(history.redoSize()).toBe(1);

      // New mutation clears redo stack
      history.set('e');
      TestBed.tick();
      expect(history.value()).toBe('e');
      expect(history.canRedo()).toBe(false);
      expect(history.redoSize()).toBe(0);

      // Clear empties both stacks without changing current value
      history.clear();
      expect(history.value()).toBe('e');
      expect(history.canUndo()).toBe(false);
      expect(history.canRedo()).toBe(false);
    });
  });

  it('should enforce maxSize bounds on undo and redo stacks', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal(0);
      const history = historySignal(source, { maxSize: 2 });

      history.set(1);
      history.set(2);
      history.set(3);
      history.set(4);

      expect(history.undoSize()).toBe(2);

      history.undo();
      expect(history.value()).toBe(3);
      history.undo();
      expect(history.value()).toBe(2);
      expect(history.canUndo()).toBe(false);
      expect(history.redoSize()).toBe(2);

      // maxSize: 0 disables history retention
      const zeroSource = signal('x');
      const zeroHistory = historySignal(zeroSource, { maxSize: 0 });
      zeroHistory.set('y');
      expect(zeroHistory.value()).toBe('y');
      expect(zeroHistory.canUndo()).toBe(false);
      expect(zeroHistory.undoSize()).toBe(0);
    });
  });

  it('should respect custom equal comparator and ignore redundant updates', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal({ id: 1, label: 'first' });
      const history = historySignal(source, {
        equal: (a, b) => a.id === b.id,
      });

      history.set({ id: 1, label: 'same-id' });
      expect(history.canUndo()).toBe(false);
      expect(history.value().label).toBe('first');

      history.set({ id: 2, label: 'second' });
      expect(history.canUndo()).toBe(true);
      expect(history.value().id).toBe(2);
    });
  });

  it('should support custom injector and stop tracking external writes after destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const source = signal(1);

    const history = historySignal(source, { injector: childInjector });
    source.set(2);
    TestBed.tick();
    expect(history.undoSize()).toBe(1);

    childInjector.destroy();

    source.set(3);
    TestBed.tick();
    expect(history.undoSize()).toBe(1);
  });

  it('should work safely in SSR without scheduling effects', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const source = signal('ssr-init');

    let history!: ReturnType<typeof historySignal<string>>;
    runInInjectionContext(childInjector, () => {
      history = historySignal(source);
    });

    history.set('ssr-next');
    expect(history.value()).toBe('ssr-next');
    expect(history.canUndo()).toBe(true);

    history.undo();
    expect(history.value()).toBe('ssr-init');
    expect(history.canRedo()).toBe(true);

    history.redo();
    expect(history.value()).toBe('ssr-next');

    childInjector.destroy();
  });

  it('should support pause, resume(false), resume(true), and idempotent calls', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal('a');
      const history = historySignal(source);

      TestBed.tick();
      expect(history.isTracking()).toBe(true);

      // Idempotent resume when already tracking
      history.resume();
      history.resume(true);
      expect(history.isTracking()).toBe(true);
      expect(history.undoSize()).toBe(0);

      // Pause tracking (idempotent)
      history.pause();
      history.pause();
      expect(history.isTracking()).toBe(false);

      // Direct set, update, and external source writes update value without recording
      history.set('b');
      history.update((v) => `${v}c`);
      source.set('d');
      TestBed.tick();
      expect(history.value()).toBe('d');
      expect(history.undoSize()).toBe(0);
      expect(history.canUndo()).toBe(false);

      // resume(false) syncs baseline so subsequent effect tick does not record paused writes
      history.resume();
      expect(history.isTracking()).toBe(true);
      TestBed.tick();
      expect(history.undoSize()).toBe(0);

      // Normal tracking works again after resume
      history.set('e');
      TestBed.tick();
      expect(history.undoSize()).toBe(1);

      // Pause, mutate, and resume(true) commits accumulated changes as a single entry
      history.pause();
      history.set('f');
      source.set('g');
      TestBed.tick();
      expect(history.undoSize()).toBe(1);

      history.resume(true);
      expect(history.isTracking()).toBe(true);
      expect(history.undoSize()).toBe(2);
      TestBed.tick();
      // Effect tick must not double-record
      expect(history.undoSize()).toBe(2);

      history.undo();
      expect(history.value()).toBe('e');
    });
  });

  it('should support manual commit while paused and ignore no-op commits', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal(0);
      const history = historySignal(source);

      TestBed.tick();

      // No-op commit when nothing changed
      history.commit();
      expect(history.undoSize()).toBe(0);

      history.pause();
      history.set(1);
      history.set(2);
      expect(history.undoSize()).toBe(0);

      history.commit();
      expect(history.isTracking()).toBe(false);
      expect(history.undoSize()).toBe(1);

      // Calling commit again without changes is a no-op
      history.commit();
      expect(history.undoSize()).toBe(1);

      // Changing and reverting back to last tracked value is also a no-op
      source.set(3);
      source.set(2);
      history.commit();
      expect(history.undoSize()).toBe(1);

      history.undo();
      expect(history.value()).toBe(0);
    });
  });

  it('should support batch with normal, canceled, nested, throwing, and paused scenarios', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal(0);
      const history = historySignal(source);
      TestBed.tick();

      // Normal batch collapses multiple writes into one undo entry
      let trackingInsideBatch = true;
      history.batch(() => {
        trackingInsideBatch = history.isTracking();
        history.set(1);
        history.update((v) => v + 1);
        source.set(3);
      });
      TestBed.tick();

      expect(trackingInsideBatch).toBe(false);
      expect(history.isTracking()).toBe(true);
      expect(history.value()).toBe(3);
      expect(history.undoSize()).toBe(1);

      history.undo();
      expect(history.value()).toBe(0);
      history.redo();
      expect(history.value()).toBe(3);

      // Canceled batch skips commit and syncs baseline so effect does not record later
      history.batch((cancel) => {
        history.set(4);
        source.set(5);
        cancel();
      });
      TestBed.tick();

      expect(history.isTracking()).toBe(true);
      expect(history.value()).toBe(5);
      expect(history.undoSize()).toBe(1);

      // Nested batch commits once on outer exit
      history.batch(() => {
        history.set(6);
        history.batch(() => {
          history.set(7);
          source.set(8);
        });
        // Inner exit must not commit or resume early
        expect(history.isTracking()).toBe(false);
        expect(history.undoSize()).toBe(1);
        history.set(9);
      });
      TestBed.tick();

      expect(history.isTracking()).toBe(true);
      expect(history.value()).toBe(9);
      expect(history.undoSize()).toBe(2);

      // Nested batch canceled from inner callback cancels outer commit
      history.batch(() => {
        history.set(10);
        history.batch((cancel) => {
          history.set(11);
          cancel();
        });
      });
      TestBed.tick();

      expect(history.isTracking()).toBe(true);
      expect(history.value()).toBe(11);
      expect(history.undoSize()).toBe(2);

      // Throwing callback rethrows, does not commit, and restores tracking
      expect(() =>
        history.batch(() => {
          history.set(12);
          throw new Error('batch failure');
        }),
      ).toThrow('batch failure');
      TestBed.tick();

      expect(history.isTracking()).toBe(true);
      expect(history.value()).toBe(12);
      expect(history.undoSize()).toBe(2);

      // Batch called while already paused keeps isTracking() false on exit
      history.pause();
      history.batch(() => {
        history.set(13);
        history.set(14);
      });
      expect(history.isTracking()).toBe(false);
      expect(history.value()).toBe(14);
      expect(history.undoSize()).toBe(3);

      history.batch((cancel) => {
        history.set(15);
        cancel();
      });
      expect(history.isTracking()).toBe(false);
      expect(history.undoSize()).toBe(3);
    });
  });

  it('should deep clone snapshots when clone: true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const initial = { user: { name: 'Alice' }, tags: ['a'] };
      const source = signal(initial);
      const history = historySignal(source, { clone: true });

      TestBed.tick();
      // Initial tick with clone: true must not record a spurious entry
      expect(history.undoSize()).toBe(0);

      // Mutating the original object in place must not corrupt the initial snapshot
      initial.user.name = 'Mutated';
      initial.tags.push('dirty');

      const next = { user: { name: 'Bob' }, tags: ['b'] };
      history.set(next);
      TestBed.tick();
      expect(history.undoSize()).toBe(1);

      history.undo();
      TestBed.tick();
      expect(history.undoSize()).toBe(0);
      expect(history.redoSize()).toBe(1);
      expect(history.value()).toEqual({ user: { name: 'Alice' }, tags: ['a'] });

      // Mutating `next` after it was pushed to redoStack must not corrupt redoStack
      next.user.name = 'Bob-Mutated-After-Undo';

      const restoredAfterUndo = history.value();
      history.redo();
      TestBed.tick();
      expect(history.undoSize()).toBe(1);
      expect(history.value()).toEqual({ user: { name: 'Bob' }, tags: ['b'] });
      expect(history.value()).not.toBe(next);

      // Mutating the old restored reference after redo must not corrupt undoStack
      restoredAfterUndo.user.name = 'Corrupted-After-Redo';

      history.undo();
      TestBed.tick();
      expect(history.value()).toEqual({ user: { name: 'Alice' }, tags: ['a'] });
      expect(history.value()).not.toBe(restoredAfterUndo);
    });
  });

  it('should support a custom clone function for non-structuredClone values', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      interface ItemWithFn {
        count: number;
        fn: () => number;
      }

      const fn = () => 42;
      let cloneCalls = 0;
      const source = signal<ItemWithFn>({ count: 1, fn });
      const history = historySignal(source, {
        clone: (value) => {
          cloneCalls += 1;
          return { count: value.count, fn: value.fn };
        },
      });

      TestBed.tick();
      expect(cloneCalls).toBeGreaterThan(0);

      const firstRef = source();
      history.set({ count: 2, fn });
      TestBed.tick();
      expect(history.undoSize()).toBe(1);

      history.undo();
      TestBed.tick();
      expect(history.value().count).toBe(1);
      expect(history.value().fn()).toBe(42);
      expect(history.value()).not.toBe(firstRef);
    });
  });

  it('should support pause, resume, commit, batch, and clone safely in SSR', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const source = signal({ count: 0 });

    let history!: ReturnType<typeof historySignal<{ count: number }>>;
    runInInjectionContext(childInjector, () => {
      history = historySignal(source, { clone: true });
    });

    expect(history.isTracking()).toBe(true);

    history.pause();
    expect(history.isTracking()).toBe(false);
    history.set({ count: 1 });
    history.set({ count: 2 });
    expect(history.undoSize()).toBe(0);

    history.resume(true);
    expect(history.isTracking()).toBe(true);
    expect(history.undoSize()).toBe(1);

    history.batch(() => {
      history.set({ count: 3 });
      history.set({ count: 4 });
    });
    expect(history.undoSize()).toBe(2);
    expect(history.value()).toEqual({ count: 4 });

    history.undo();
    expect(history.value()).toEqual({ count: 2 });

    history.undo();
    expect(history.value()).toEqual({ count: 0 });

    childInjector.destroy();
  });
});
