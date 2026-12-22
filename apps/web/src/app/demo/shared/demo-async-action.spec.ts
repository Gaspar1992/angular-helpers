import { describe, expect, it } from 'vitest';
import { createAsyncAction, extractErrorMessage } from './demo-async-action';

describe('extractErrorMessage', () => {
  it('extracts message from Error instances, strings, and message-like objects', () => {
    expect(extractErrorMessage(new Error('Worker crashed'))).toBe('Worker crashed');
    expect(extractErrorMessage('Plain failure')).toBe('Plain failure');
    expect(extractErrorMessage({ message: 'Object failure' })).toBe('Object failure');
  });

  it('falls back for empty or unknown error values', () => {
    expect(extractErrorMessage(new Error('   '), 'Fallback')).toBe('Fallback');
    expect(extractErrorMessage('', 'Fallback')).toBe('Fallback');
    expect(extractErrorMessage({ message: '' }, 'Fallback')).toBe('Fallback');
    expect(extractErrorMessage(null)).toBe('An unexpected error occurred.');
    expect(extractErrorMessage(42, 'Numeric error')).toBe('Numeric error');
  });
});

describe('createAsyncAction', () => {
  it('transitions idle -> pending -> success and stores resolved value', async () => {
    const action = createAsyncAction<string>();
    expect(action.status()).toBe('idle');
    expect(action.isIdle()).toBe(true);
    expect(action.signal()).toBeNull();

    let resolveTask!: (value: string) => void;
    const promise = action.run(
      () =>
        new Promise<string>((resolve) => {
          resolveTask = resolve;
        }),
    );

    expect(action.status()).toBe('pending');
    expect(action.isPending()).toBe(true);
    expect(action.signal()).toBeInstanceOf(AbortSignal);

    resolveTask('done');
    const result = await promise;

    expect(result).toBe('done');
    expect(action.status()).toBe('success');
    expect(action.isSuccess()).toBe(true);
    expect(action.value()).toBe('done');
    expect(action.error()).toBeNull();
    expect(action.signal()).toBeNull();
  });

  it('catches rejections into error state without unhandled rejections', async () => {
    const action = createAsyncAction<void>({
      formatError: (err) => `Custom: ${extractErrorMessage(err)}`,
    });

    const result = await action.run(async () => {
      throw new Error('Boom');
    });

    expect(result).toBeUndefined();
    expect(action.status()).toBe('error');
    expect(action.isError()).toBe(true);
    expect(action.error()).toBe('Custom: Boom');
  });

  it('supports cancelling an in-flight run via AbortController', async () => {
    const action = createAsyncAction<string>();
    let capturedSignal: AbortSignal | null = null;
    let resolveTask!: (value: string) => void;

    const promise = action.run((signal) => {
      capturedSignal = signal;
      return new Promise<string>((resolve) => {
        resolveTask = resolve;
      });
    });

    expect(capturedSignal).not.toBeNull();
    expect(capturedSignal!.aborted).toBe(false);

    action.cancel();

    expect(capturedSignal!.aborted).toBe(true);
    expect(action.status()).toBe('cancelled');
    expect(action.isCancelled()).toBe(true);
    expect(action.error()).toBeNull();

    // Resolving after cancel must not overwrite cancelled state
    resolveTask('late');
    const result = await promise;
    expect(result).toBeUndefined();
    expect(action.status()).toBe('cancelled');

    // Calling cancel when not pending is a no-op
    action.cancel();
    expect(action.status()).toBe('cancelled');
  });

  it('treats AbortError rejections as cancelled', async () => {
    const action = createAsyncAction<void>();

    await action.run(async () => {
      throw new DOMException('Aborted', 'AbortError');
    });
    expect(action.status()).toBe('cancelled');
    expect(action.error()).toBeNull();

    const abortErr = new Error('Manual abort');
    abortErr.name = 'AbortError';
    await action.run(async () => {
      throw abortErr;
    });
    expect(action.status()).toBe('cancelled');
  });

  it('aborts previous run when run() is invoked again and ignores stale outcomes', async () => {
    const action = createAsyncAction<string>();
    let rejectFirst!: (reason?: unknown) => void;
    let firstSignal!: AbortSignal;

    const first = action.run((signal) => {
      firstSignal = signal;
      return new Promise<string>((_, reject) => {
        rejectFirst = reject;
      });
    });

    const second = action.run(async () => 'second-result');
    expect(firstSignal.aborted).toBe(true);

    rejectFirst(new Error('stale failure'));
    await first;
    const secondVal = await second;

    expect(secondVal).toBe('second-result');
    expect(action.status()).toBe('success');
    expect(action.value()).toBe('second-result');
    expect(action.error()).toBeNull();
  });

  it('resets state and aborts active controller on reset()', async () => {
    const action = createAsyncAction<string>();
    let capturedSignal!: AbortSignal;
    let resolveTask!: (v: string) => void;

    const p = action.run((signal) => {
      capturedSignal = signal;
      return new Promise<string>((resolve) => {
        resolveTask = resolve;
      });
    });

    action.reset();
    expect(capturedSignal.aborted).toBe(true);
    expect(action.status()).toBe('idle');
    expect(action.value()).toBeNull();
    expect(action.error()).toBeNull();

    resolveTask('ignored');
    await p;
    expect(action.status()).toBe('idle');
  });
});
