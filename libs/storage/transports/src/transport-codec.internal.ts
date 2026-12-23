import { inject } from '@angular/core';
import type { StorageSignalOptions } from '@angular-helpers/storage/worker';
import {
  deserializeWithStrategies,
  findSerializer,
  missingCryptoError,
  missingToonError,
  serializeWithStrategies,
  STORAGE_CRYPTO,
  STORAGE_SERIALIZERS,
  type TransportStrategyOptions,
} from './storage.tokens';

export function resolveTransportStrategies(
  strategies?: TransportStrategyOptions,
): TransportStrategyOptions {
  if (strategies) {
    return {
      crypto: strategies.crypto,
      serializers: strategies.serializers,
    };
  }

  try {
    return {
      crypto: inject(STORAGE_CRYPTO, { optional: true }) ?? undefined,
      serializers: inject(STORAGE_SERIALIZERS, { optional: true }) ?? undefined,
    };
  } catch {
    // Instantiated outside an Angular injection context
    return {};
  }
}

export function assertTransportCapabilities(
  options: StorageSignalOptions | undefined,
  strategies: TransportStrategyOptions,
  context: string,
): void {
  if ((options?.encrypt ?? false) && !strategies.crypto) {
    throw missingCryptoError(context);
  }
  if (options?.serializer === 'toon' && !findSerializer(strategies.serializers, 'toon')) {
    throw missingToonError(context);
  }
}

export function encodeTransportPayload<T>(
  data: T,
  options: StorageSignalOptions | undefined,
  strategies: TransportStrategyOptions,
  fallbackPassphrase: string | undefined,
  context: string,
): Promise<string> {
  const serialized = serializeWithStrategies(
    data,
    options?.serializer,
    strategies.serializers,
    context,
  );

  if (!options?.encrypt) {
    return serialized;
  }

  return serialized.then((payload) => {
    if (!strategies.crypto) {
      throw missingCryptoError(context);
    }
    const passphrase = options.passphrase ?? fallbackPassphrase;
    if (!passphrase) {
      throw new Error('Encryption passphrase not provided');
    }
    return strategies.crypto.encrypt(payload, passphrase);
  });
}

export function decodeTransportPayload<T>(
  raw: string,
  options: StorageSignalOptions | undefined,
  strategies: TransportStrategyOptions,
  fallbackPassphrase: string | undefined,
  context: string,
): Promise<T> {
  if (!options?.encrypt) {
    return deserializeWithStrategies<T>(raw, options?.serializer, strategies.serializers, context);
  }

  if (!strategies.crypto) {
    return Promise.reject(missingCryptoError(context));
  }
  const passphrase = options.passphrase ?? fallbackPassphrase;
  if (!passphrase) {
    return Promise.reject(new Error('Encryption passphrase not provided'));
  }

  return strategies.crypto
    .decrypt(raw, passphrase)
    .then((plainText) =>
      deserializeWithStrategies<T>(plainText, options.serializer, strategies.serializers, context),
    );
}
