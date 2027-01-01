import type {
  StorageCryptoStrategy,
  StorageSerializerStrategy,
} from './interfaces/storage-options.types';
import { decrypt, encrypt } from './utils/crypto.utils';
import { deserializeData, serializeData } from './utils/serialization.utils';

export type StorageWorkerFeatureKind = 'crypto' | 'toon' | 'serializer';

export interface StorageWorkerFeature<
  Kind extends StorageWorkerFeatureKind = StorageWorkerFeatureKind,
> {
  readonly kind: Kind;
  readonly crypto?: StorageCryptoStrategy;
  readonly serializers?: readonly StorageSerializerStrategy[];
}

/**
 * Registers AES-GCM WebCrypto encryption/decryption support for the storage Web Worker.
 * Pass a custom `StorageCryptoStrategy` to override the built-in WebCrypto implementation.
 */
export function withWorkerCrypto(
  strategy: StorageCryptoStrategy = { encrypt, decrypt },
): StorageWorkerFeature<'crypto'> {
  return {
    kind: 'crypto',
    crypto: strategy,
  };
}

/**
 * Registers TOON serialization support (`serializer: 'toon'`) for the storage Web Worker.
 */
export function withWorkerToon(): StorageWorkerFeature<'toon'> {
  const toonStrategy: StorageSerializerStrategy = {
    name: 'toon',
    serialize: <T>(data: T) => serializeData(data, true),
    deserialize: <T>(text: string) => deserializeData<T>(text, true),
  };

  return {
    kind: 'toon',
    serializers: [toonStrategy],
  };
}

/**
 * Registers a custom `StorageSerializerStrategy` for the storage Web Worker.
 */
export function withWorkerSerializer(
  strategy: StorageSerializerStrategy,
): StorageWorkerFeature<'serializer'> {
  return {
    kind: 'serializer',
    serializers: [strategy],
  };
}
