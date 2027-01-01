import {
  computed,
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { explicitEffect, type ExplicitEffectValues } from './explicit-effect';

describe('explicitEffect', () => {
  it('should throw when called outside an injection context without an injector', () => {
    const count = signal(0);
    expect(() => explicitEffect([count], () => {})).toThrow(/explicitEffect/);
  });

  it('should track a typed tuple of signals and getters', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const count = signal(1);
      const label = signal('items');
      const doubled = computed(() => count() * 2);
      const seen: Array<[number, string, number, boolean]> = [];

      explicitEffect([count, label, doubled, () => count() > 2], ([c, l, d, gt2]) => {
        // Compile-time check that ExplicitEffectValues produces the expected tuple
        const tuple: ExplicitEffectValues<
          [typeof count, typeof label, typeof doubled, () => boolean]
        > = [c, l, d, gt2];
        seen.push(tuple);
      });

      TestBed.tick();
      expect(seen).toEqual([[1, 'items', 2, false]]);

      count.set(3);
      TestBed.tick();
      expect(seen).toEqual([
        [1, 'items', 2, false],
        [3, 'items', 6, true],
      ]);

      label.set('widgets');
      TestBed.tick();
      expect(seen).toEqual([
        [1, 'items', 2, false],
        [3, 'items', 6, true],
        [3, 'widgets', 6, true],
      ]);
    });
  });

  it('should run callback inside untracked() so untracked signal reads do not re-trigger the effect', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const tracked = signal('a');
      const untrackedSig = signal(0);
      const calls: string[] = [];

      explicitEffect([tracked], ([val]) => {
        calls.push(`${val}:${untrackedSig()}`);
      });

      TestBed.tick();
      expect(calls).toEqual(['a:0']);

      // Updating untrackedSig must NOT re-run the effect
      untrackedSig.set(1);
      TestBed.tick();
      expect(calls).toEqual(['a:0']);

      // Updating tracked re-runs and sees the latest untrackedSig value
      tracked.set('b');
      TestBed.tick();
      expect(calls).toEqual(['a:0', 'b:1']);
    });
  });

  it('should invoke onCleanup before subsequent re-runs and on destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal(1);
      const events: string[] = [];

      const ref = explicitEffect([source], ([val], onCleanup) => {
        events.push(`run:${val}`);
        onCleanup(() => events.push(`cleanup:${val}`));
      });

      TestBed.tick();
      expect(events).toEqual(['run:1']);

      source.set(2);
      TestBed.tick();
      expect(events).toEqual(['run:1', 'cleanup:1', 'run:2']);

      ref.destroy();
      expect(events).toEqual(['run:1', 'cleanup:1', 'run:2', 'cleanup:2']);

      source.set(3);
      TestBed.tick();
      expect(events).toEqual(['run:1', 'cleanup:1', 'run:2', 'cleanup:2']);
    });
  });

  it('should skip the initial callback execution when defer is true while still tracking dependencies', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const count = signal(0);
      const seen: number[] = [];

      explicitEffect([count], ([val]) => seen.push(val), { defer: true });

      TestBed.tick();
      expect(seen).toEqual([]);

      count.set(1);
      TestBed.tick();
      expect(seen).toEqual([1]);

      count.set(2);
      TestBed.tick();
      expect(seen).toEqual([1, 2]);
    });
  });

  it('should keep defer active if a dependency getter throws on the initial run', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const ready = signal(false);
      const value = signal('first');
      const seen: string[] = [];

      explicitEffect(
        [
          () => {
            if (!ready()) {
              throw new Error('not ready');
            }
            return value();
          },
        ],
        ([v]) => seen.push(v),
        { defer: true },
      );

      // Initial run throws while reading deps — defer must stay active
      expect(() => TestBed.tick()).toThrow('not ready');
      expect(seen).toEqual([]);

      // First successful read is still deferred
      ready.set(true);
      TestBed.tick();
      expect(seen).toEqual([]);

      // Subsequent change executes the callback
      value.set('second');
      TestBed.tick();
      expect(seen).toEqual(['second']);
    });
  });

  it('should handle empty dependency tuples without error', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const immediateSpy = vi.fn();
      const deferredSpy = vi.fn();

      explicitEffect([], (values) => immediateSpy(values));
      explicitEffect([], (values) => deferredSpy(values), { defer: true });

      TestBed.tick();
      expect(immediateSpy).toHaveBeenCalledTimes(1);
      expect(immediateSpy).toHaveBeenCalledWith([]);
      expect(deferredSpy).not.toHaveBeenCalled();
    });
  });

  it('should support explicit injector outside an injection context and clean up on injector destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const count = signal(1);
    const seen: number[] = [];
    const cleanupSpy = vi.fn();

    explicitEffect(
      [count],
      ([val], onCleanup) => {
        seen.push(val);
        onCleanup(cleanupSpy);
      },
      { injector: childInjector },
    );

    TestBed.tick();
    expect(seen).toEqual([1]);

    childInjector.destroy();
    expect(cleanupSpy).toHaveBeenCalledTimes(1);

    count.set(2);
    TestBed.tick();
    expect(seen).toEqual([1]);
  });

  it('should forward manualCleanup so the effect survives injector teardown until destroyed manually', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const count = signal(1);
    const seen: number[] = [];

    const ref = runInInjectionContext(childInjector, () =>
      explicitEffect([count], ([val]) => seen.push(val), { manualCleanup: true }),
    );

    TestBed.tick();
    expect(seen).toEqual([1]);

    childInjector.destroy();
    count.set(2);
    TestBed.tick();
    expect(seen).toEqual([1, 2]);

    ref.destroy();
    count.set(3);
    TestBed.tick();
    expect(seen).toEqual([1, 2]);
  });

  it('should execute on server platforms by default', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const count = signal(10);
      const seen: number[] = [];

      explicitEffect([count], ([val]) => seen.push(val));

      TestBed.tick();
      expect(seen).toEqual([10]);

      count.set(20);
      TestBed.tick();
      expect(seen).toEqual([10, 20]);
    });
  });

  it('should skip execution and return an idempotent no-op EffectRef on server when browserOnly is true', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const count = signal(1);
      const spy = vi.fn();

      const ref = explicitEffect([count], spy, { browserOnly: true });

      TestBed.tick();
      count.set(2);
      TestBed.tick();

      expect(spy).not.toHaveBeenCalled();
      expect(() => ref.destroy()).not.toThrow();
      expect(() => ref.destroy()).not.toThrow();
    });
  });
});
