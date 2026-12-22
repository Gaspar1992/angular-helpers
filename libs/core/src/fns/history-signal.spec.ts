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

      TestBed.flushEffects();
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
      TestBed.flushEffects();
      expect(history.value()).toBe('b');
      expect(source()).toBe('b');
      expect(history.canUndo()).toBe(true);
      expect(history.undoSize()).toBe(1);

      // Direct update
      history.update((v) => `${v}c`);
      TestBed.flushEffects();
      expect(history.value()).toBe('bc');
      expect(history.undoSize()).toBe(2);

      // External write to source signal
      source.set('d');
      TestBed.flushEffects();
      expect(history.value()).toBe('d');
      expect(history.undoSize()).toBe(3);

      // Undo twice
      history.undo();
      TestBed.flushEffects();
      expect(history.value()).toBe('bc');
      expect(history.canRedo()).toBe(true);
      expect(history.redoSize()).toBe(1);

      history.undo();
      TestBed.flushEffects();
      expect(history.value()).toBe('b');
      expect(history.redoSize()).toBe(2);

      // Redo once
      history.redo();
      TestBed.flushEffects();
      expect(history.value()).toBe('bc');
      expect(history.redoSize()).toBe(1);

      // New mutation clears redo stack
      history.set('e');
      TestBed.flushEffects();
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
    TestBed.flushEffects();
    expect(history.undoSize()).toBe(1);

    childInjector.destroy();

    source.set(3);
    TestBed.flushEffects();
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
});
