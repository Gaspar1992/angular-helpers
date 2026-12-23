import { bench, describe } from 'vitest';
import { decrypt, encrypt } from '@angular-helpers/storage/worker';
import { InMemoryStorageTransport } from './in-memory.transport';

const passphrase = 'benchmark-secret-passphrase';
const cryptoStrategies = { crypto: { encrypt, decrypt } };

const largePayload = Array.from({ length: 420 }, (_, index) => ({
  id: index,
  name: `Record Item #${index}`,
  description:
    'In-memory storage transport benchmark payload entry used to measure serialization and listener fan-out latency.',
  tags: ['storage', 'memory', 'benchmark', `group-${index % 10}`],
  active: index % 2 === 0,
  updatedAt: '2026-01-01T00:00:00.000Z',
}));

const encryptedPayload = {
  token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
  user: { id: 42, roles: ['admin', 'editor'] },
};

interface BenchTarget {
  transport: InMemoryStorageTransport;
  writeAndAwaitListeners: (data: unknown, options?: { encrypt?: boolean }) => Promise<void>;
}

function createBenchTarget(key: string, listenerCount: number): BenchTarget {
  const transport = new InMemoryStorageTransport(passphrase, undefined, cryptoStrategies);
  let remaining = 0;
  let resolveBatch: (() => void) | null = null;

  for (let i = 0; i < listenerCount; i++) {
    transport.onChange(key, () => {
      remaining -= 1;
      if (remaining === 0 && resolveBatch) {
        const done = resolveBatch;
        resolveBatch = null;
        done();
      }
    });
  }

  return {
    transport,
    async writeAndAwaitListeners(data: unknown, options?: { encrypt?: boolean }): Promise<void> {
      if (listenerCount === 0) {
        await transport.write(key, data, options);
        return;
      }

      const notified = new Promise<void>((resolve) => {
        remaining = listenerCount;
        resolveBatch = resolve;
      });
      await transport.write(key, data, options);
      await notified;
    },
  };
}

const unencryptedK0 = createBenchTarget('unenc-k0', 0);
const unencryptedK1 = createBenchTarget('unenc-k1', 1);
const unencryptedK10 = createBenchTarget('unenc-k10', 10);

const encryptedK0 = createBenchTarget('enc-k0', 0);
const encryptedK1 = createBenchTarget('enc-k1', 1);
const encryptedK5 = createBenchTarget('enc-k5', 5);

describe('InMemoryStorageTransport write fan-out benchmarks', () => {
  bench('write unencrypted (~111KB) with K=0 listeners', async () => {
    await unencryptedK0.writeAndAwaitListeners(largePayload);
  });

  bench('write unencrypted (~111KB) with K=1 listener', async () => {
    await unencryptedK1.writeAndAwaitListeners(largePayload);
  });

  bench('write unencrypted (~111KB) with K=10 listeners', async () => {
    await unencryptedK10.writeAndAwaitListeners(largePayload);
  });

  bench(
    'write encrypted with K=0 listeners',
    async () => {
      await encryptedK0.writeAndAwaitListeners(encryptedPayload, { encrypt: true });
    },
    { iterations: 3, warmupIterations: 1, time: 0 },
  );

  bench(
    'write encrypted with K=1 listener',
    async () => {
      await encryptedK1.writeAndAwaitListeners(encryptedPayload, { encrypt: true });
    },
    { iterations: 3, warmupIterations: 1, time: 0 },
  );

  bench(
    'write encrypted with K=5 listeners',
    async () => {
      await encryptedK5.writeAndAwaitListeners(encryptedPayload, { encrypt: true });
    },
    { iterations: 3, warmupIterations: 1, time: 0 },
  );
});
