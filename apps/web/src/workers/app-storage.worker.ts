/// <reference lib="webworker" />
import { attachStorageWorker } from '@angular-helpers/storage/worker';

attachStorageWorker({
  resolveOptions: (options) => ({
    ...options,
    storageType: 'indexeddb',
    serializer: options?.serializer ?? (options?.useToon ? 'toon' : 'json'),
    ...(options?.encrypt !== undefined ? { encrypt: options.encrypt } : {}),
    ...(options?.passphrase !== undefined ? { passphrase: options.passphrase } : {}),
  }),
});
