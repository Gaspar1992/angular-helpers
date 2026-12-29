import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { patchState, signalState, watchState, type WatchStateRef } from './index';

describe('watchState', () => {
  it('throws when called outside an injection context without an injector option', () => {
    const state = signalState({ count: 0 });
    expect(() => watchState(state, () => {})).toThrow();
  });

  it('invokes callback on initial flush and on every subsequent state change', () => {
    TestBed.configureTestingModule({});

    const state = signalState({ count: 0, label: 'a' });
    const snapshots: Array<{ count: number; label: string }> = [];

    const ref = TestBed.runInInjectionContext(() =>
      watchState(state, (snapshot) => {
        expectTypeOf(snapshot).toEqualTypeOf<{ count: number; label: string }>();
        snapshots.push(snapshot);
      }),
    );

    expectTypeOf(ref).toEqualTypeOf<WatchStateRef>();

    TestBed.tick();
    expect(snapshots).toEqual([{ count: 0, label: 'a' }]);

    patchState(state, { count: 1 });
    TestBed.tick();
    expect(snapshots).toEqual([
      { count: 0, label: 'a' },
      { count: 1, label: 'a' },
    ]);

    // No-op patch does not re-trigger the watcher
    patchState(state, { count: 1 });
    TestBed.tick();
    expect(snapshots).toHaveLength(2);
  });

  it('runs callback untracked so unrelated signal reads do not re-trigger the watcher', () => {
    TestBed.configureTestingModule({});

    const state = signalState({ count: 0 });
    const unrelated = signal('alpha');
    const seen: string[] = [];

    TestBed.runInInjectionContext(() => {
      watchState(state, (snapshot) => {
        seen.push(`${snapshot.count}:${unrelated()}`);
      });
    });

    TestBed.tick();
    expect(seen).toEqual(['0:alpha']);

    unrelated.set('beta');
    TestBed.tick();
    expect(seen).toEqual(['0:alpha']);

    patchState(state, { count: 1 });
    TestBed.tick();
    expect(seen).toEqual(['0:alpha', '1:beta']);
  });

  it('stops watching when destroy() is called manually and is idempotent', () => {
    TestBed.configureTestingModule({});

    const state = signalState({ count: 0 });
    const listener = vi.fn();

    const ref = TestBed.runInInjectionContext(() => watchState(state, listener));

    TestBed.tick();
    expect(listener).toHaveBeenCalledTimes(1);

    ref.destroy();
    ref.destroy(); // idempotent

    patchState(state, { count: 1 });
    TestBed.tick();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('supports explicit injector option and cleans up automatically on injector destroy', () => {
    TestBed.configureTestingModule({});
    const parent = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parent);

    const state = signalState({ count: 0 });
    const listener = vi.fn();

    watchState(state, listener, { injector: childInjector });

    TestBed.tick();
    expect(listener).toHaveBeenCalledTimes(1);

    patchState(state, { count: 1 });
    TestBed.tick();
    expect(listener).toHaveBeenCalledTimes(2);

    childInjector.destroy();

    patchState(state, { count: 2 });
    TestBed.tick();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('works safely under SSR platform without accessing browser globals', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const state = signalState({ count: 0 });
    const listener = vi.fn();

    const ref = TestBed.runInInjectionContext(() => watchState(state, listener));
    TestBed.tick();
    expect(listener).toHaveBeenCalledWith({ count: 0 });

    ref.destroy();
  });
});
