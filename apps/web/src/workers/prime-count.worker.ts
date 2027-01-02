/// <reference lib="webworker" />
import { countPrimesUpTo, type PrimeCountRequest, type PrimeCountResult } from './prime-count';

interface PrimeCountWorkerTask {
  readonly id?: string;
  readonly type?: string;
  readonly data?: Partial<PrimeCountRequest>;
}

self.addEventListener('message', (event: MessageEvent) => {
  const task = event.data as PrimeCountWorkerTask | undefined;
  if (!task?.id) {
    return;
  }

  if (task.type === 'prime-count') {
    const limit = Number(task.data?.n ?? 0);
    const result: PrimeCountResult = {
      primes: countPrimesUpTo(limit),
      mode: 'worker',
    };

    self.postMessage({
      id: task.id,
      data: result,
    });
    return;
  }

  self.postMessage({
    id: task.id,
    error: `Unknown task type: ${String(task.type)}`,
  });
});
