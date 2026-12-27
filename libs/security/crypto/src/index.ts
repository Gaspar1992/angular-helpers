import { makeEnvironmentProviders, type EnvironmentProviders, type Provider } from '@angular/core';
import { WebCryptoService } from './services/web-crypto.service';
import {
  SecureStorageService,
  SECURE_STORAGE_CONFIG,
  type SecureStorageConfig,
} from './services/secure-storage.service';
import { SecureMessageService } from './services/secure-message.service';
import { SensitiveClipboardService } from './services/sensitive-clipboard.service';

export * from './services/web-crypto.service';
export * from './services/secure-storage.service';
export * from './services/secure-message.service';
export * from './services/sensitive-clipboard.service';
export * from './fns/inject-sensitive-clipboard';

export function withWebCrypto(): { readonly kind: 'web-crypto'; readonly providers: Provider[] } {
  return { kind: 'web-crypto', providers: [WebCryptoService] };
}

export function withSecureStorage(config?: SecureStorageConfig): {
  readonly kind: 'secure-storage';
  readonly providers: Provider[];
} {
  return {
    kind: 'secure-storage',
    providers: [
      SecureStorageService,
      ...(config ? [{ provide: SECURE_STORAGE_CONFIG, useValue: config }] : []),
    ],
  };
}

export function withSecureMessage(): {
  readonly kind: 'secure-message';
  readonly providers: Provider[];
} {
  return { kind: 'secure-message', providers: [WebCryptoService, SecureMessageService] };
}

export function withSensitiveClipboard(): {
  readonly kind: 'sensitive-clipboard';
  readonly providers: Provider[];
} {
  return { kind: 'sensitive-clipboard', providers: [SensitiveClipboardService] };
}

export function provideWebCrypto(): EnvironmentProviders {
  return makeEnvironmentProviders(withWebCrypto().providers);
}

export function provideSecureStorage(config?: SecureStorageConfig): EnvironmentProviders {
  return makeEnvironmentProviders(withSecureStorage(config).providers);
}

export function provideSecureMessage(): EnvironmentProviders {
  return makeEnvironmentProviders(withSecureMessage().providers);
}

export function provideSensitiveClipboard(): EnvironmentProviders {
  return makeEnvironmentProviders(withSensitiveClipboard().providers);
}
