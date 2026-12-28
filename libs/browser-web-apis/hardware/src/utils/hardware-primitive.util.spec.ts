import { signal } from '@angular/core';
import { Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  createHardwareActionRunner,
  normalizeHardwareError,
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

  it('sets unsupported error and returns fallback when unsupported or disposed', async () => {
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
    errorSignal.set(null);

    expect(await runner.run(action, null)).toBeNull();
    expect(errorSignal()?.message).toBe('Hardware API is not supported');
    expect(action).not.toHaveBeenCalled();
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

  it('checks missing resource before unsupported and disposed guards in runWithResource', async () => {
    const errorSignal = signal<Error | null>(null);
    const action = vi.fn(async (_resource: { id: string }) => true);
    const runner = createHardwareActionRunner({
      isSupported: () => false,
      isDisposed: () => true,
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
