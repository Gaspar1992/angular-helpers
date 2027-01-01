/// <reference lib="webworker" />
import {
  attachStorageWorker,
  decrypt,
  deserializeData,
  encrypt,
  serializeData,
} from '@angular-helpers/storage/worker';

attachStorageWorker({
  crypto: { encrypt, decrypt },
  serializers: [
    {
      name: 'toon',
      serialize: <T>(data: T) => serializeData(data, true),
      deserialize: <T>(text: string) => deserializeData<T>(text, true),
    },
  ],
  resolveOptions: (options) => ({
    ...options,
    storageType: 'indexeddb',
    serializer: options?.serializer ?? (options?.useToon ? 'toon' : 'json'),
    ...(options?.encrypt !== undefined ? { encrypt: options.encrypt } : {}),
    ...(options?.passphrase !== undefined ? { passphrase: options.passphrase } : {}),
  }),
});
