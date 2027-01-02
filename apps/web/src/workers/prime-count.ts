export type PrimeCountExecutionMode = 'worker' | 'fallback';

export interface PrimeCountRequest {
  readonly n: number;
}

export interface PrimeCountResult {
  readonly primes: number;
  readonly mode: PrimeCountExecutionMode;
}

export function countPrimesUpTo(limit: number): number {
  const max = Math.floor(limit);
  if (!Number.isFinite(max) || max < 2) {
    return 0;
  }

  let count = 0;
  for (let num = 2; num <= max; num++) {
    let isPrime = true;
    for (let div = 2; div * div <= num; div++) {
      if (num % div === 0) {
        isPrime = false;
        break;
      }
    }
    if (isPrime) {
      count++;
    }
  }
  return count;
}
