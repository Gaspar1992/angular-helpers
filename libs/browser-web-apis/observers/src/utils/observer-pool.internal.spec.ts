import type { Subscription } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import {
  createPooledObserverEntriesStream,
  dispatchPooledObserverEntries,
  type PoolableObserver,
  type PooledObserverEntry,
} from './observer-pool.internal';

interface MockEntry {
  readonly target?: Element | null;
  readonly value: number;
}

interface MockObserver extends PoolableObserver {
  readonly observe: ReturnType<typeof vi.fn>;
  readonly unobserve: ReturnType<typeof vi.fn>;
  readonly disconnect: ReturnType<typeof vi.fn>;
  readonly trigger: (entries: MockEntry[]) => void;
}

function createMockObserver(onEntries: (entries: MockEntry[]) => void): MockObserver {
  return {
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
    trigger: onEntries,
  };
}

describe('observer-pool.internal', () => {
  describe('dispatchPooledObserverEntries', () => {
    it('does nothing when the entries batch is empty', () => {
      const el = document.createElement('div');
      const subscriber = vi.fn();
      const targets = new Map([[el, new Set([subscriber])]]);

      dispatchPooledObserverEntries({ targets }, []);

      expect(subscriber).not.toHaveBeenCalled();
    });

    it('groups entries by target and routes them to matching subscribers only', () => {
      const elA = document.createElement('div');
      const elB = document.createElement('div');
      const elUnknown = document.createElement('div');

      const subA1 = vi.fn();
      const subA2 = vi.fn();
      const subB = vi.fn();

      const targets = new Map([
        [elA, new Set([subA1, subA2])],
        [elB, new Set([subB])],
      ]);

      const entryA1: MockEntry = { target: elA, value: 1 };
      const entryB1: MockEntry = { target: elB, value: 2 };
      const entryA2: MockEntry = { target: elA, value: 3 };
      const entryUnknown: MockEntry = { target: elUnknown, value: 4 };

      dispatchPooledObserverEntries({ targets }, [entryA1, entryB1, entryA2, entryUnknown]);

      expect(subA1).toHaveBeenCalledTimes(1);
      expect(subA1).toHaveBeenCalledWith([entryA1, entryA2]);
      expect(subA2).toHaveBeenCalledTimes(1);
      expect(subA2).toHaveBeenCalledWith([entryA1, entryA2]);
      expect(subB).toHaveBeenCalledTimes(1);
      expect(subB).toHaveBeenCalledWith([entryB1]);
    });

    it('fans out over a snapshot of subscribers so mutating the set during dispatch does not skip siblings', () => {
      const el = document.createElement('div');
      const subscribers = new Set<(entries: MockEntry[]) => void>();
      const receivedBySecond: MockEntry[][] = [];

      const second = (entries: MockEntry[]): void => {
        receivedBySecond.push(entries);
      };
      const first = (): void => {
        subscribers.delete(first);
        subscribers.delete(second);
      };

      subscribers.add(first);
      subscribers.add(second);

      const targets = new Map([[el, subscribers]]);
      const entry: MockEntry = { target: el, value: 42 };

      dispatchPooledObserverEntries({ targets }, [entry]);

      expect(receivedBySecond).toEqual([[entry]]);
    });

    it('delivers untargeted entries as a fallback when exactly one target is observed', () => {
      const el = document.createElement('div');
      const sub1 = vi.fn();
      const sub2 = vi.fn();
      const targets = new Map([[el, new Set([sub1, sub2])]]);

      const untargetedEntries: MockEntry[] = [{ value: 10 }, { target: null, value: 20 }];
      dispatchPooledObserverEntries({ targets }, untargetedEntries);

      expect(sub1).toHaveBeenCalledTimes(1);
      expect(sub1).toHaveBeenCalledWith(untargetedEntries);
      expect(sub2).toHaveBeenCalledTimes(1);
      expect(sub2).toHaveBeenCalledWith(untargetedEntries);
    });

    it('ignores untargeted entries when more than one target is observed', () => {
      const elA = document.createElement('div');
      const elB = document.createElement('div');
      const subA = vi.fn();
      const subB = vi.fn();
      const targets = new Map([
        [elA, new Set([subA])],
        [elB, new Set([subB])],
      ]);

      dispatchPooledObserverEntries({ targets }, [{ value: 99 }]);

      expect(subA).not.toHaveBeenCalled();
      expect(subB).not.toHaveBeenCalled();
    });
  });

  describe('createPooledObserverEntriesStream', () => {
    it('lazily creates one observer per pool key, shares it across targets and subscribers, and cleans up on last unsubscribe', () => {
      const pool = new Map<string, PooledObserverEntry<MockObserver, MockEntry>>();
      const createdObservers: MockObserver[] = [];

      const createStream = (element: Element) =>
        createPooledObserverEntriesStream<MockObserver, MockEntry>({
          element,
          getPoolEntry: () => pool.get('key'),
          setPoolEntry: (entry) => pool.set('key', entry),
          deletePoolEntry: (entry) => {
            if (pool.get('key') === entry) {
              pool.delete('key');
            }
          },
          createObserver: (onEntries) => {
            const obs = createMockObserver(onEntries);
            createdObservers.push(obs);
            return obs;
          },
          observe: (obs, el) => obs.observe(el),
        });

      const elA = document.createElement('div');
      const elB = document.createElement('div');
      const receivedA1: MockEntry[][] = [];
      const receivedA2: MockEntry[][] = [];
      const receivedB: MockEntry[][] = [];

      const streamA = createStream(elA);
      // Lazy creation: no observer before subscription
      expect(createdObservers).toHaveLength(0);

      const subA1 = streamA.subscribe((entries) => receivedA1.push(entries));
      const subA2 = streamA.subscribe((entries) => receivedA2.push(entries));
      const subB = createStream(elB).subscribe((entries) => receivedB.push(entries));

      expect(createdObservers).toHaveLength(1);
      const obs = createdObservers[0];
      // elA is observed only once despite two subscribers
      expect(obs.observe).toHaveBeenCalledTimes(2);
      expect(obs.observe).toHaveBeenNthCalledWith(1, elA);
      expect(obs.observe).toHaveBeenNthCalledWith(2, elB);

      obs.trigger([
        { target: elA, value: 1 },
        { target: elB, value: 2 },
      ]);
      expect(receivedA1).toEqual([[{ target: elA, value: 1 }]]);
      expect(receivedA2).toEqual([[{ target: elA, value: 1 }]]);
      expect(receivedB).toEqual([[{ target: elB, value: 2 }]]);

      // Unsubscribing one of two subscribers on elA does not unobserve or disconnect
      subA1.unsubscribe();
      expect(obs.unobserve).not.toHaveBeenCalled();
      expect(obs.disconnect).not.toHaveBeenCalled();

      // Unsubscribing the second subscriber on elA unobserves elA, keeps observer alive for elB
      subA2.unsubscribe();
      expect(obs.unobserve).toHaveBeenCalledTimes(1);
      expect(obs.unobserve).toHaveBeenCalledWith(elA);
      expect(obs.disconnect).not.toHaveBeenCalled();
      expect(pool.has('key')).toBe(true);

      // Unsubscribing the last subscriber unobserves elB, disconnects, and removes from pool
      subB.unsubscribe();
      expect(obs.unobserve).toHaveBeenCalledTimes(2);
      expect(obs.unobserve).toHaveBeenNthCalledWith(2, elB);
      expect(obs.disconnect).toHaveBeenCalledTimes(1);
      expect(pool.has('key')).toBe(false);
    });

    it('rolls back target, disconnects observer, and deletes pool entry when observe throws on a new pool', () => {
      const pool = new Map<string, PooledObserverEntry<MockObserver, MockEntry>>();
      const callOrder: string[] = [];
      let createdObserver: MockObserver | undefined;
      const observeError = new Error('observe failed');

      const el = document.createElement('div');
      const stream$ = createPooledObserverEntriesStream<MockObserver, MockEntry>({
        element: el,
        getPoolEntry: () => pool.get('key'),
        setPoolEntry: (entry) => pool.set('key', entry),
        deletePoolEntry: (entry) => {
          callOrder.push('deletePoolEntry');
          if (pool.get('key') === entry) {
            pool.delete('key');
          }
        },
        createObserver: (onEntries) => {
          const obs = createMockObserver(onEntries);
          obs.disconnect.mockImplementation(() => callOrder.push('disconnect'));
          createdObserver = obs;
          return obs;
        },
        observe: () => {
          throw observeError;
        },
      });

      const onError = vi.fn();
      stream$.subscribe({ error: onError });

      expect(onError).toHaveBeenCalledWith(observeError);
      expect(createdObserver?.disconnect).toHaveBeenCalledTimes(1);
      expect(callOrder).toEqual(['disconnect', 'deletePoolEntry']);
      expect(pool.has('key')).toBe(false);
    });

    it('rolls back only the failed target when observe throws on an existing pool', () => {
      const pool = new Map<string, PooledObserverEntry<MockObserver, MockEntry>>();
      const elGood = document.createElement('div');
      const elBad = document.createElement('div');
      const observeError = new Error('bad target');
      let createdObserver: MockObserver | undefined;

      const createStream = (element: Element) =>
        createPooledObserverEntriesStream<MockObserver, MockEntry>({
          element,
          getPoolEntry: () => pool.get('key'),
          setPoolEntry: (entry) => pool.set('key', entry),
          deletePoolEntry: (entry) => {
            if (pool.get('key') === entry) {
              pool.delete('key');
            }
          },
          createObserver: (onEntries) => {
            createdObserver = createMockObserver(onEntries);
            return createdObserver;
          },
          observe: (obs, target) => {
            obs.observe(target);
            if (target === elBad) {
              throw observeError;
            }
          },
        });

      const receivedGood: MockEntry[][] = [];
      const subGood = createStream(elGood).subscribe((entries) => receivedGood.push(entries));

      const onError = vi.fn();
      createStream(elBad).subscribe({ error: onError });

      expect(onError).toHaveBeenCalledWith(observeError);
      expect(createdObserver?.disconnect).not.toHaveBeenCalled();

      const activeEntry = pool.get('key');
      expect(activeEntry).toBeDefined();
      expect(activeEntry?.totalSubscribers).toBe(1);
      expect(activeEntry?.targets.has(elGood)).toBe(true);
      expect(activeEntry?.targets.has(elBad)).toBe(false);

      // Existing subscriber continues receiving events and cleans up properly
      createdObserver?.trigger([{ target: elGood, value: 7 }]);
      expect(receivedGood).toEqual([[{ target: elGood, value: 7 }]]);

      subGood.unsubscribe();
      expect(createdObserver?.unobserve).toHaveBeenCalledTimes(1);
      expect(createdObserver?.unobserve).toHaveBeenCalledWith(elGood);
      expect(createdObserver?.disconnect).toHaveBeenCalledTimes(1);
      expect(pool.has('key')).toBe(false);
    });

    it('performs idempotent teardown even when unsubscribe is called repeatedly or re-entrantly', () => {
      const pool = new Map<string, PooledObserverEntry<MockObserver, MockEntry>>();
      const el = document.createElement('div');
      const deletePoolEntry = vi.fn((entry: PooledObserverEntry<MockObserver, MockEntry>) => {
        if (pool.get('key') === entry) {
          pool.delete('key');
        }
      });

      const teardownRef: { sub?: Subscription } = {};
      let createdObserver: MockObserver | undefined;

      const stream$ = createPooledObserverEntriesStream<MockObserver, MockEntry>({
        element: el,
        getPoolEntry: () => pool.get('key'),
        setPoolEntry: (entry) => pool.set('key', entry),
        deletePoolEntry,
        createObserver: (onEntries) => {
          const obs = createMockObserver(onEntries);
          obs.unobserve.mockImplementation(() => {
            // Re-entrant unsubscribe during teardown must be ignored by `tornDown` guard
            teardownRef.sub?.unsubscribe();
          });
          createdObserver = obs;
          return obs;
        },
        observe: (obs, target) => obs.observe(target),
      });

      teardownRef.sub = stream$.subscribe();
      teardownRef.sub.unsubscribe();
      teardownRef.sub.unsubscribe();

      expect(createdObserver?.unobserve).toHaveBeenCalledTimes(1);
      expect(createdObserver?.disconnect).toHaveBeenCalledTimes(1);
      expect(deletePoolEntry).toHaveBeenCalledTimes(1);
      expect(pool.has('key')).toBe(false);
    });
  });
});
