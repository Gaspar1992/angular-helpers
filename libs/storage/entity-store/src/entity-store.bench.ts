import { bench, describe } from 'vitest';
import { EntityStore } from './entity-store';

interface BenchEntity {
  id: string;
  name: string;
  active: boolean;
}

function createEntities(count: number): BenchEntity[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `e-${idx}`,
    name: `Entity ${idx}`,
    active: idx % 2 === 0,
  }));
}

const entities100 = createEntities(100);
const entities1000 = createEntities(1_000);
const entities10000 = createEntities(10_000);

const lookupStore = new EntityStore<string, BenchEntity>({ idKey: 'id' });
lookupStore.setMany(entities100);
const targetSignal = lookupStore.entitySignal('e-50');

const store1000 = new EntityStore<string, BenchEntity>({ idKey: 'id' });
store1000.setMany(entities1000);
const targetSignal1000 = store1000.entitySignal('e-500');

const store10000 = new EntityStore<string, BenchEntity>({ idKey: 'id' });
store10000.setMany(entities10000);
const targetSignal10000 = store10000.entitySignal('e-5000');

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

describe('EntityStore O(1) patch scaling', () => {
  bench('patch (N = 100)', () => {
    lookupStore.patch('e-50', { active: !targetSignal()?.active });
    targetSignal();
  });

  bench('patch (N = 1,000)', () => {
    store1000.patch('e-500', { active: !targetSignal1000()?.active });
    targetSignal1000();
  });

  bench('patch (N = 10,000)', () => {
    store10000.patch('e-5000', { active: !targetSignal10000()?.active });
    targetSignal10000();
  });
});
