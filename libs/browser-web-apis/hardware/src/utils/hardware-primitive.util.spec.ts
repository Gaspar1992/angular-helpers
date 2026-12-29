import { signal } from '@angular/core';
import { Observable, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  createHardwareActionRunner,
  createHardwareLifecycle,
  normalizeHardwareError,
  runSafeTeardown,
  tapHardwareStream,
} from './hardware-primitive.util';

describe('normalizeHardwareError', () => {
  it('returns an existing Error instance unchanged (preserving identity)', () => {
    const original = new Error('hardware failure');
    expect(normalizeHardwareError(original)).toBe(original);
  });

  it('wraps non-Error values with new Error(String(err))', () => {
    expect(normalizeHardwareError('boom')).toEqual(new Error('boom'));
    expect(normalizeHardwareError(404)).toEqual(new Error('404'));
    expect(normalizeHardwareError(null)).toEqual(new Error('null'));
    expect(normalizeHardwareError(undefined)).toEqual(new Error('undefined'));
  });
});

describe('runSafeTeardown', () => {
  it('swallows synchronous throws and asynchronous rejections without throwing', async () => {
    expect(() =>
      runSafeTeardown(() => {
        throw new Error('sync teardown failure');
      }),
    ).not.toThrow();

    expect(() =>
      runSafeTeardown(() => Promise.reject(new Error('async teardown failure'))),
    ).not.toThrow();

    await new Promise((r) => setTimeout(r, 0));
  });
});

describe('createHardwareLifecycle', () => {
  it('completes all concurrent scoped subscriptions on stopStreams and allows resubscription', () => {
    const lifecycle = createHardwareLifecycle();
    const source$ = new Subject<string>();
    const teardownSpy = vi.fn();
    const tracked$ = new Observable<string>((subscriber) => {
      const sub = source$.subscribe(subscriber);
      return () => {
        teardownSpy();
        sub.unsubscribe();
      };
    });

    const receivedA: string[] = [];
    const receivedB: string[] = [];
    let completedA = false;
    let completedB = false;

    const scoped$ = lifecycle.scopeStream(tracked$);
    scoped$.subscribe({
      next: (v) => receivedA.push(v),
      complete: () => {
        completedA = true;
      },
    });
    scoped$.subscribe({
      next: (v) => receivedB.push(v),
      complete: () => {
        completedB = true;
      },
    });

    source$.next('first');
    expect(receivedA).toEqual(['first']);
    expect(receivedB).toEqual(['first']);

    lifecycle.stopStreams();
    expect(completedA).toBe(true);
    expect(completedB).toBe(true);
    expect(teardownSpy).toHaveBeenCalledTimes(2);
    expect(lifecycle.isDisposed()).toBe(false);

    // Resubscribing after stopStreams (before dispose) still works
    const receivedC: string[] = [];
    scoped$.subscribe((v) => receivedC.push(v));
    source$.next('second');
    expect(receivedC).toEqual(['second']);

    lifecycle.dispose();
    expect(lifecycle.isDisposed()).toBe(true);
    expect(teardownSpy).toHaveBeenCalledTimes(3);
  });

  it('completes immediately without subscribing to source when already disposed', () => {
    const lifecycle = createHardwareLifecycle();
    const subscribeSpy = vi.fn();
    const source$ = new Observable<string>(() => {
      subscribeSpy();
    });

    const scoped$ = lifecycle.scopeStream(source$);
    const onDispose = vi.fn(() => Promise.reject(new Error('teardown failed')));
    lifecycle.dispose(onDispose);

    // Second dispose is a no-op
    lifecycle.dispose(onDispose);
    expect(onDispose).toHaveBeenCalledTimes(1);

    let completed = false;
    scoped$.subscribe({
      complete: () => {
        completed = true;
      },
    });

    expect(completed).toBe(true);
    expect(subscribeSpy).not.toHaveBeenCalled();
  });
});

describe('createHardwareActionRunner', () => {
  it('clears prior errors and returns action result on success', async () => {
    const errorSignal = signal<Error | null>(new Error('stale error'));
    const runner = createHardwareActionRunner({
      isSupported: () => true,
      isDisposed: () => false,
      errorSignal,
      unsupportedMessage: 'API not supported',
    });

    const result = await runner.run(async () => 'ok', null);

    expect(result).toBe('ok');
    expect(errorSignal()).toBeNull();
  });

  it('sets unsupported error when unsupported, and leaves errorSignal unchanged when disposed', async () => {
    const errorSignal = signal<Error | null>(null);
    let supported = false;
    let disposed = false;
    const action = vi.fn(async () => true);

    const runner = createHardwareActionRunner({
      isSupported: () => supported,
      isDisposed: () => disposed,
      errorSignal,
      unsupportedMessage: 'Hardware API is not supported',
    });

    expect(await runner.run(action, false)).toBe(false);
    expect(errorSignal()?.message).toBe('Hardware API is not supported');
    expect(action).not.toHaveBeenCalled();

    supported = true;
    disposed = true;
    const existingError = new Error('existing error');
    errorSignal.set(existingError);

    expect(await runner.run(action, null)).toBeNull();
    expect(errorSignal()).toBe(existingError);
    expect(action).not.toHaveBeenCalled();

    errorSignal.set(null);
    expect(await runner.run(action, false)).toBe(false);
    expect(errorSignal()).toBeNull();
  });

  it('normalizes thrown Error (preserving identity) and non-Error values into errorSignal', async () => {
    const errorSignal = signal<Error | null>(null);
    const runner = createHardwareActionRunner({
      isSupported: () => true,
      isDisposed: () => false,
      errorSignal,
      unsupportedMessage: 'API not supported',
    });

    const thrownError = new Error('transfer failed');
    const firstResult = await runner.run(async () => {
      throw thrownError;
    }, false);
    expect(firstResult).toBe(false);
    expect(errorSignal()).toBe(thrownError);

    const secondResult = await runner.run(async () => {
      throw 'string failure';
    }, null);
    expect(secondResult).toBeNull();
    expect(errorSignal()).toBeInstanceOf(Error);
    expect(errorSignal()?.message).toBe('string failure');
  });

  it('checks missing resource before unsupported guard, and skips errorSignal when disposed in runWithResource', async () => {
    const errorSignal = signal<Error | null>(null);
    let disposed = false;
    const action = vi.fn(async (_resource: { id: string }) => true);
    const runner = createHardwareActionRunner({
      isSupported: () => false,
      isDisposed: () => disposed,
      errorSignal,
      unsupportedMessage: 'API not supported',
    });

    expect(await runner.runWithResource(null, 'No device available', action, false)).toBe(false);
    expect(errorSignal()?.message).toBe('No device available');
    expect(action).not.toHaveBeenCalled();

    errorSignal.set(null);
    expect(await runner.runWithResource(undefined, 'No port available', action, null)).toBeNull();
    expect(errorSignal()?.message).toBe('No port available');
    expect(action).not.toHaveBeenCalled();

    disposed = true;
    errorSignal.set(null);
    expect(await runner.runWithResource(null, 'No device available', action, false)).toBe(false);
    expect(errorSignal()).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });

  it('enforces support/disposal guards and passes resource to action when present', async () => {
    const errorSignal = signal<Error | null>(new Error('previous error'));
    let supported = false;
    const runner = createHardwareActionRunner({
      isSupported: () => supported,
      isDisposed: () => false,
      errorSignal,
      unsupportedMessage: 'API not supported',
    });

    const device = { id: 'dev-1' };
    const action = vi.fn(async (dev: { id: string }) => dev.id);

    expect(await runner.runWithResource(device, 'No device', action, null)).toBeNull();
    expect(errorSignal()?.message).toBe('API not supported');
    expect(action).not.toHaveBeenCalled();

    supported = true;
    const result = await runner.runWithResource(device, 'No device', action, null);
    expect(result).toBe('dev-1');
    expect(action).toHaveBeenCalledWith(device);
    expect(errorSignal()).toBeNull();
  });

  it('runs onDisposed rollback and skips onSuccess when disposed mid-flight', async () => {
    const errorSignal = signal<Error | null>(null);
    let disposed = false;
    const runner = createHardwareActionRunner({
      isSupported: () => true,
      isDisposed: () => disposed,
      errorSignal,
      unsupportedMessage: 'API not supported',
    });

    let resolveAction!: (value: string) => void;
    const onSuccess = vi.fn();
    const onDisposed = vi.fn(() => Promise.reject(new Error('rollback failed')));

    const pending = runner.run(
      () =>
        new Promise<string>((resolve) => {
          resolveAction = resolve;
        }),
      null,
      { onSuccess, onDisposed },
    );

    disposed = true;
    resolveAction('acquired-handle');

    expect(await pending).toBeNull();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onDisposed).toHaveBeenCalledWith('acquired-handle');
    expect(errorSignal()).toBeNull();
  });

  it('skips errorSignal update when action rejects after disposal', async () => {
    const errorSignal = signal<Error | null>(null);
    let disposed = false;
    const runner = createHardwareActionRunner({
      isSupported: () => true,
      isDisposed: () => disposed,
      errorSignal,
      unsupportedMessage: 'API not supported',
    });

    let rejectAction!: (err: Error) => void;
    const pending = runner.run(
      () =>
        new Promise<string>((_resolve, reject) => {
          rejectAction = reject;
        }),
      null,
    );

    disposed = true;
    rejectAction(new Error('late rejection'));

    expect(await pending).toBeNull();
    expect(errorSignal()).toBeNull();
  });
});

describe('tapHardwareStream', () => {
  it('updates valueSignal on next and normalizes errors into errorSignal while not disposed', () => {
    const valueSignal = signal<string | null>(null);
    const errorSignal = signal<Error | null>(null);
    const subject = new Subject<string>();
    const received: string[] = [];

    tapHardwareStream(subject, {
      isDisposed: () => false,
      valueSignal,
      errorSignal,
    }).subscribe({
      next: (val) => received.push(val),
      error: () => {},
    });

    subject.next('chunk-1');
    expect(received).toEqual(['chunk-1']);
    expect(valueSignal()).toBe('chunk-1');
    expect(errorSignal()).toBeNull();

    const streamError = new Error('stream broken');
    subject.error(streamError);
    expect(errorSignal()).toBe(streamError);
  });

  it('coerces non-Error stream errors into Error instances', () => {
    const valueSignal = signal<string | null>(null);
    const errorSignal = signal<Error | null>(null);

    tapHardwareStream(
      throwError(() => 'raw stream failure'),
      {
        isDisposed: () => false,
        valueSignal,
        errorSignal,
      },
    ).subscribe({ error: () => {} });

    expect(errorSignal()).toBeInstanceOf(Error);
    expect(errorSignal()?.message).toBe('raw stream failure');
  });

  it('suppresses valueSignal and errorSignal updates after disposal', () => {
    const valueSignal = signal<string | null>(null);
    const errorSignal = signal<Error | null>(null);
    let disposed = false;
    const subject = new Subject<string>();
    const received: string[] = [];
    let observedError: unknown = null;

    tapHardwareStream(subject, {
      isDisposed: () => disposed,
      valueSignal,
      errorSignal,
    }).subscribe({
      next: (val) => received.push(val),
      error: (err) => {
        observedError = err;
      },
    });

    subject.next('before-dispose');
    expect(valueSignal()).toBe('before-dispose');

    disposed = true;
    subject.next('after-dispose');
    expect(received).toEqual(['before-dispose', 'after-dispose']);
    expect(valueSignal()).toBe('before-dispose');

    const streamError = new Error('post-dispose error');
    subject.error(streamError);
    expect(observedError).toBe(streamError);
    expect(errorSignal()).toBeNull();
  });
});
