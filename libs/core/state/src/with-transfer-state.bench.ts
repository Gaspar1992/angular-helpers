import { makeStateKey, PLATFORM_ID, TransferState } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { bench, describe } from 'vitest';
import { patchState } from './patch-state';
import { signalState } from './signal-state';
import { withTransferState } from './with-transfer-state';

interface BenchItem {
  readonly id: number;
  readonly name: string;
  readonly payload: string;
}

const ITEMS_100KB: readonly BenchItem[] = Array.from({ length: 500 }, (_, i) => ({
  id: i,
  name: `record-${i}`,
  payload: 'x'.repeat(160),
}));

const STATE_KEY = makeStateKey<{ items: readonly BenchItem[] }>(
  'bench:with-transfer-state-50-unrelated',
);

function createServerTestBed(): TransferState {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
  });
  return TestBed.inject(TransferState);
}

describe('withTransferState SSR serialization benchmarks', () => {
  bench(
    'withTransferState: setup + 50 unrelated patchState mutations + TransferState.toJson() (100KB)',
    () => {
      const ts = createServerTestBed();
      const state = signalState({
        items: ITEMS_100KB,
        ephemeralCounter: 0,
      });

      const ref = TestBed.runInInjectionContext(() =>
        withTransferState(state, {
          key: 'bench:with-transfer-state-50-unrelated',
          select: (s) => ({ items: s.items }),
        }),
      );

      TestBed.tick();

      for (let i = 1; i <= 50; i++) {
        patchState(state, { ephemeralCounter: i });
        TestBed.tick();
      }

      if (!ts.hasKey(STATE_KEY)) {
        throw new Error('Expected key to be written to TransferState');
      }
      const json = ts.toJson();
      ref.destroy();

      if (json.length < 100_000) {
        throw new Error('Expected ~100KB serialized TransferState');
      }
    },
    { iterations: 10, warmupIterations: 2 },
  );
});
