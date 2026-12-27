import { type Provider } from '@angular/core';
import { STORAGE_WORKER_FACTORY } from '@angular-helpers/storage';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';

export function storageWorkerFactory(): Worker | undefined {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return undefined;
  }
  const workerUrl =
    typeof document !== 'undefined'
      ? new URL('assets/workers/storage.worker.js', document.baseURI)
      : new URL('assets/workers/storage.worker.js', 'https://example.com');
  return new Worker(workerUrl, {
    type: 'module',
  });
}

export function provideStorageWorkerDemo(): Provider[] {
  return [
    { provide: STORAGE_WORKER_FACTORY, useValue: storageWorkerFactory },
    {
      provide: WorkerStorageTransport,
      useFactory: () => new WorkerStorageTransport(),
    },
  ];
}
