import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAbortErrorFromReason,
  createAbortErrorFromSignal,
  isAbortError,
  sleepWithAbort,
} from './abort-utils';

describe('abort-utils', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('isAbortError', () => {
    it('returns true for DOMException with name AbortError', () => {
      expect(isAbortError(new DOMException('Aborted', 'AbortError'))).toBe(true);
    });

    it('returns false for DOMException with a different name', () => {
      expect(isAbortError(new DOMException('Timed out', 'TimeoutError'))).toBe(false);
    });

    it('returns true for a plain Error with name AbortError', () => {
      const error = new Error('Cancelled');
      error.name = 'AbortError';
      expect(isAbortError(error)).toBe(true);
    });

    it('returns false for a plain Error without name AbortError', () => {
      expect(isAbortError(new Error('Boom'))).toBe(false);
    });

    it('returns true for structural objects with name AbortError', () => {
      expect(isAbortError({ name: 'AbortError' })).toBe(true);
    });

    it('returns false for null, undefined, primitives, and unrelated objects', () => {
      expect(isAbortError(null)).toBe(false);
      expect(isAbortError(undefined)).toBe(false);
      expect(isAbortError('AbortError')).toBe(false);
      expect(isAbortError(42)).toBe(false);
      expect(isAbortError({})).toBe(false);
      expect(isAbortError({ name: 'OtherError' })).toBe(false);
    });

    it('falls back to structural check when DOMException is undefined', () => {
      vi.stubGlobal('DOMException', undefined);
      const error = new Error('Aborted');
      error.name = 'AbortError';
      expect(isAbortError(error)).toBe(true);
      expect(isAbortError({ name: 'AbortError' })).toBe(true);
      expect(isAbortError(new Error('Other'))).toBe(false);
    });
  });

  describe('createAbortErrorFromReason', () => {
    it('returns the exact Error instance when reason is an Error', () => {
      const original = new TypeError('Custom abort error');
      expect(createAbortErrorFromReason(original)).toBe(original);
    });

    it('returns the exact DOMException when reason is a DOMException (Error subclass)', () => {
      const domError = new DOMException('Request cancelled', 'AbortError');
      const result = createAbortErrorFromReason(domError);
      expect(result).toBe(domError);
    });

    it('creates an AbortError with the given non-empty string message', () => {
      const result = createAbortErrorFromReason('User cancelled');
      expect(result).toBeInstanceOf(Error);
      expect(result.name).toBe('AbortError');
      expect(result.message).toBe('User cancelled');
    });

    it('uses the default message for empty string, undefined, null, and non-string reasons', () => {
      for (const reason of ['', undefined, null, 123, { code: 'ABORT' }]) {
        const result = createAbortErrorFromReason(reason);
        expect(result).toBeInstanceOf(Error);
        expect(result.name).toBe('AbortError');
        expect(result.message).toBe('The operation was aborted.');
      }
    });
  });

  describe('createAbortErrorFromSignal', () => {
    it('returns signal.reason verbatim when defined (including Error, string, null, and objects)', () => {
      const customError = new Error('Custom reason');
      const customObj = { code: 'CANCELLED' };

      for (const reason of [customError, 'string reason', null, '', customObj]) {
        const controller = new AbortController();
        controller.abort(reason);
        expect(createAbortErrorFromSignal(controller.signal)).toBe(reason);
      }
    });

    it('returns a DOMException AbortError when signal is undefined or has undefined reason', () => {
      const fromUndefined = createAbortErrorFromSignal(undefined);
      expect(fromUndefined).toBeInstanceOf(DOMException);
      expect((fromUndefined as DOMException).name).toBe('AbortError');
      expect((fromUndefined as DOMException).message).toBe('The operation was aborted.');

      const signalWithUndefinedReason = {
        aborted: true,
        reason: undefined,
      } as unknown as AbortSignal;
      const fromSignal = createAbortErrorFromSignal(signalWithUndefinedReason);
      expect(fromSignal).toBeInstanceOf(DOMException);
      expect((fromSignal as DOMException).name).toBe('AbortError');
    });

    it('falls back to Error with name AbortError when DOMException is unavailable', () => {
      vi.stubGlobal('DOMException', undefined);
      const result = createAbortErrorFromSignal(undefined);
      expect(result).toBeInstanceOf(Error);
      expect((result as Error).name).toBe('AbortError');
      expect((result as Error).message).toBe('The operation was aborted.');
    });
  });

  describe('sleepWithAbort', () => {
    it('resolves immediately when delayMs <= 0 and signal is not aborted', async () => {
      const controller = new AbortController();
      await expect(sleepWithAbort(0, controller.signal)).resolves.toBeUndefined();
      await expect(sleepWithAbort(-10, controller.signal)).resolves.toBeUndefined();
    });

    it('rejects immediately when signal is pre-aborted even if delayMs <= 0', async () => {
      const controller = new AbortController();
      controller.abort('already aborted');
      await expect(sleepWithAbort(0, controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
        message: 'already aborted',
      });
    });

    it('resolves after delayMs and removes the abort listener', async () => {
      vi.useFakeTimers();
      const controller = new AbortController();
      const addSpy = vi.spyOn(controller.signal, 'addEventListener');
      const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');

      const promise = sleepWithAbort(100, controller.signal);
      expect(addSpy).toHaveBeenCalledTimes(1);
      expect(addSpy).toHaveBeenCalledWith('abort', expect.any(Function), { once: true });

      vi.advanceTimersByTime(100);
      await expect(promise).resolves.toBeUndefined();
      expect(removeSpy).toHaveBeenCalledTimes(1);
    });

    it('rejects immediately on mid-sleep abort and clears the pending timer', async () => {
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
      const controller = new AbortController();

      const promise = sleepWithAbort(5000, controller.signal);
      const abortReason = new Error('Stopped early');
      controller.abort(abortReason);

      await expect(promise).rejects.toBe(abortReason);
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('works without an AbortSignal', async () => {
      vi.useFakeTimers();
      const promise = sleepWithAbort(50);
      vi.advanceTimersByTime(50);
      await expect(promise).resolves.toBeUndefined();
    });
  });
});
