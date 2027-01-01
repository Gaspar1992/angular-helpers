import { makeStateKey, PLATFORM_ID, TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { bench, describe } from 'vitest';
import { transferStateSignal, ɵwriteTransferState } from './transfer-state-signal';

interface BenchRecord {
  readonly id: number;
  readonly name: string;
  readonly payload: string;
}

const ITEMS_100KB: readonly BenchRecord[] = Array.from({ length: 500 }, (_, i) => ({
  id: i,
  name: `record-${i}`,
  payload: 'x'.repeat(160),
}));

const SINGLE_KEY = makeStateKey<readonly BenchRecord[]>('bench:single-100kb');
const EQUAL_KEY = makeStateKey<{ version: number; items: readonly BenchRecord[] }>(
  'bench:equal-noop',
);

function createServerTestBed(): TransferState {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
  });
  return TestBed.inject(TransferState);
}

describe('TransferState SSR serialization benchmarks', () => {
  bench(
    'ɵwriteTransferState + TransferState.toJson() (100KB payload, prod-mode validate: false)',
    () => {
      const ts = new TransferState();
      ɵwriteTransferState(ts, 'bench:single-100kb', ITEMS_100KB, { validate: false });
      if (!ts.hasKey(SINGLE_KEY)) {
        throw new Error('Expected key to be written to TransferState');
      }
      const json = ts.toJson();
      if (json.length < 100_000) {
        throw new Error('Expected ~100KB serialized TransferState');
      }
    },
    { iterations: 20, warmupIterations: 5 },
  );

  bench(
    'transferStateSignal: 50 updates rejected by custom equal + TransferState.toJson() (100KB)',
    () => {
      const ts = createServerTestBed();
      const sig = TestBed.runInInjectionContext(() =>
        transferStateSignal(
          'bench:equal-noop',
          { version: 1, items: ITEMS_100KB },
          { equal: (a, b) => a.version === b.version },
        ),
      );

      for (let i = 0; i < 50; i++) {
        sig.set({ version: 1, items: ITEMS_100KB });
      }

      if (!ts.hasKey(EQUAL_KEY)) {
        throw new Error('Expected key to be written to TransferState');
      }
      const json = ts.toJson();
      if (json.length < 100_000) {
        throw new Error('Expected ~100KB serialized TransferState');
      }
    },
    { iterations: 10, warmupIterations: 2 },
  );
});
