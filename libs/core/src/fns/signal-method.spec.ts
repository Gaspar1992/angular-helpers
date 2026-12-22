import {
  createEnvironmentInjector,
  EnvironmentInjector,
  PLATFORM_ID,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { signalMethod } from './signal-method';

describe('signalMethod', () => {
  it('should throw when called outside an injection context without an injector', () => {
    expect(() => signalMethod<number>(() => {})).toThrow();
  });

  it('should run synchronously for plain values and reactively for Signal inputs', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const seen: number[] = [];
      const log = signalMethod<number>((val) => seen.push(val));

      // Plain value runs synchronously
      const plainRef = log(1);
      expect(seen).toEqual([1]);
      plainRef.destroy();

      // Signal input runs reactively on change
      const count = signal(10);
      const sigRef = log(count);
      TestBed.flushEffects();
      expect(seen).toEqual([1, 10]);

      count.set(20);
      TestBed.flushEffects();
      expect(seen).toEqual([1, 10, 20]);

      // Destroying individual ref stops tracking that signal
      sigRef.destroy();
      // Calling destroy a second time is safe
      sigRef.destroy();

      count.set(30);
      TestBed.flushEffects();
      expect(seen).toEqual([1, 10, 20]);
    });
  });

  it('should run callback untracked so internal signal reads do not re-trigger the effect', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const source = signal('a');
      const unrelated = signal(0);
      const calls: string[] = [];

      const runner = signalMethod<string>((val) => {
        calls.push(`${val}:${unrelated()}`);
      });

      runner(source);
      TestBed.flushEffects();
      expect(calls).toEqual(['a:0']);

      // Updating unrelated signal should NOT re-run the effect
      unrelated.set(1);
      TestBed.flushEffects();
      expect(calls).toEqual(['a:0']);

      source.set('b');
      TestBed.flushEffects();
      expect(calls).toEqual(['a:0', 'b:1']);
    });
  });

  it('should support void input methods', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    TestBed.runInInjectionContext(() => {
      const spy = vi.fn();
      const trigger = signalMethod<void>(() => spy());

      trigger();
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });

  it('should support custom injector option at creation and call time', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const callInjector = createEnvironmentInjector([], parentInjector);
    const seen: string[] = [];

    const runner = signalMethod<string>((v) => seen.push(v), { injector: parentInjector });
    const src = signal('hello');
    runner(src, { injector: callInjector });
    TestBed.flushEffects();
    expect(seen).toEqual(['hello']);

    callInjector.destroy();
    src.set('after-call-destroy');
    TestBed.flushEffects();
    expect(seen).toEqual(['hello']);
  });

  it('should clean up all effects automatically on DestroyRef and ignore calls after destroy', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    const seen: number[] = [];

    let runner!: ReturnType<typeof signalMethod<number>>;
    runInInjectionContext(childInjector, () => {
      runner = signalMethod<number>((v) => seen.push(v));
    });

    const sig1 = signal(1);
    const sig2 = signal(2);
    runner(sig1);
    runner(sig2);
    TestBed.flushEffects();
    expect(seen).toEqual([1, 2]);

    childInjector.destroy();

    sig1.set(10);
    sig2.set(20);
    TestBed.flushEffects();
    expect(seen).toEqual([1, 2]);

    // Subsequent calls after destroy should be no-ops
    const postDestroyRef = runner(99);
    postDestroyRef.destroy();
    expect(seen).toEqual([1, 2]);
  });

  it('should be a safe no-op in SSR context', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    TestBed.runInInjectionContext(() => {
      const spy = vi.fn();
      const runner = signalMethod<string>(spy);

      const ref1 = runner('plain');
      const src = signal('reactive');
      const ref2 = runner(src);
      TestBed.flushEffects();

      src.set('updated');
      TestBed.flushEffects();

      ref1.destroy();
      ref2.destroy();
      runner.destroy();

      expect(spy).not.toHaveBeenCalled();
    });
  });
});
