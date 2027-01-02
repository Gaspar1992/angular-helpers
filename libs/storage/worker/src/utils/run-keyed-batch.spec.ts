import { describe, expect, it, vi } from 'vitest';
import { ɵrunKeyedBatch } from './run-keyed-batch';

function createDeferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: unknown) => void;
} {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('ɵrunKeyedBatch', () => {
  it('returns immediately for empty input without calling getKey or task', async () => {
    const getKey = vi.fn((item: string) => item);
    const task = vi.fn(async () => {});

    await ɵrunKeyedBatch([], getKey, task);

    expect(getKey).not.toHaveBeenCalled();
    expect(task).not.toHaveBeenCalled();
  });

  it('executes distinct keys concurrently', async () => {
    const gateA = createDeferred();
    const gateB = createDeferred();
    const started: string[] = [];
    const finished: string[] = [];

    const batchPromise = ɵrunKeyedBatch(
      ['a', 'b'] as const,
      (key) => key,
      async (key) => {
        started.push(key);
        if (key === 'a') {
          await gateA.promise;
        } else {
          await gateB.promise;
        }
        finished.push(key);
      },
    );

    expect(started).toEqual(['a', 'b']);
    expect(finished).toEqual([]);

    gateB.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(finished).toEqual(['b']);

    gateA.resolve();
    await batchPromise;
    expect(finished).toEqual(['b', 'a']);
  });

  it('preserves strict sequential execution order for items sharing the same key', async () => {
    const firstGate = createDeferred();
    const secondGate = createDeferred();
    const events: string[] = [];

    const items = [
      { key: 'same', seq: 1 },
      { key: 'same', seq: 2 },
      { key: 'other', seq: 1 },
      { key: 'same', seq: 3 },
    ];

    const batchPromise = ɵrunKeyedBatch(
      items,
      (item) => item.key,
      async (item) => {
        events.push(`start:${item.key}:${item.seq}`);
        if (item.key === 'same' && item.seq === 1) {
          await firstGate.promise;
        } else if (item.key === 'same' && item.seq === 2) {
          await secondGate.promise;
        }
        events.push(`end:${item.key}:${item.seq}`);
      },
    );

    expect(events).toEqual(['start:same:1', 'start:other:1', 'end:other:1']);

    firstGate.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual([
      'start:same:1',
      'start:other:1',
      'end:other:1',
      'end:same:1',
      'start:same:2',
    ]);

    secondGate.resolve();
    await batchPromise;
    expect(events).toEqual([
      'start:same:1',
      'start:other:1',
      'end:other:1',
      'end:same:1',
      'start:same:2',
      'end:same:2',
      'start:same:3',
      'end:same:3',
    ]);
  });

  it('propagates task errors and stops remaining items in the failing key bucket', async () => {
    const executed: string[] = [];
    const expectedError = new Error('write failed');

    const items = [
      { key: 'a', id: 'a1' },
      { key: 'a', id: 'a2' },
      { key: 'b', id: 'b1' },
    ];

    await expect(
      ɵrunKeyedBatch(
        items,
        (item) => item.key,
        async (item) => {
          executed.push(item.id);
          if (item.id === 'a1') {
            throw expectedError;
          }
        },
      ),
    ).rejects.toThrow(expectedError);

    expect(executed).toContain('a1');
    expect(executed).toContain('b1');
    expect(executed).not.toContain('a2');
  });
});
