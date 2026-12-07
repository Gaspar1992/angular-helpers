import { bench, describe } from 'vitest';
import { EntityStore } from './entity-store';

interface BenchEntity {
  id: string;
  name: string;
  active: boolean;
}

const entities100: BenchEntity[] = Array.from({ length: 100 }, (_, idx) => ({
  id: `e-${idx}`,
  name: `Entity ${idx}`,
  active: idx % 2 === 0,
}));

const lookupStore = new EntityStore<string, BenchEntity>({ idKey: 'id' });
lookupStore.setMany(entities100);
const targetSignal = lookupStore.entitySignal('e-50');

describe('storage EntityStore benchmarks', () => {
  bench('EntityStore.setMany: 100 frozen entities', () => {
    const store = new EntityStore<string, BenchEntity>({ idKey: 'id' });
    store.setMany(entities100);
  });

  bench('EntityStore: O(1) entitySignal read + patch', () => {
    lookupStore.patch('e-50', { active: !targetSignal()?.active });
    targetSignal();
  });
});
