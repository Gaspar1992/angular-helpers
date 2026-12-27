import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import {
  WebAuthnService,
  type PublicKeyCredentialAuthenticationJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRegistrationJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '../services/web-authn.service';

export interface WebAuthnRef {
  /** `true` when WebAuthn (`PublicKeyCredential`) is supported in this browser environment. */
  readonly isSupported: Signal<boolean>;
  /** `true` when a user-verifying platform authenticator (e.g. Touch ID, Face ID) is available. */
  readonly isPlatformAvailable: Signal<boolean>;
  /** `true` while a registration or authentication ceremony is in flight. */
  readonly busy: Signal<boolean>;
  /** Last error message from a failed or cancelled ceremony, or `null`. */
  readonly error: Signal<string | null>;
  /** Triggers passkey registration and returns the serialized credential, or `null` on failure. */
  register: (
    options: PublicKeyCredentialCreationOptionsJSON,
  ) => Promise<PublicKeyCredentialRegistrationJSON | null>;
  /** Triggers passkey authentication and returns the serialized assertion, or `null` on failure. */
  authenticate: (
    options: PublicKeyCredentialRequestOptionsJSON,
  ) => Promise<PublicKeyCredentialAuthenticationJSON | null>;
}

/**
 * Signal-first injection primitive for {@link WebAuthnService}.
 *
 * Uses the provided {@link WebAuthnService} when registered, or falls back to a local
 * instance automatically. SSR-safe and zoneless-compatible.
 */
export function injectWebAuthn(options?: InjectorOptions): WebAuthnRef {
  return assertInjector(injectWebAuthn, options?.injector, () => {
    const service = inject(WebAuthnService, { optional: true }) ?? new WebAuthnService();
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);

    const isSupported = signal<boolean>(isBrowser && service.isSupported());
    const isPlatformAvailable = signal<boolean>(false);
    const busy = signal<boolean>(false);
    const error = signal<string | null>(null);

    let disposed = false;
    destroyRef.onDestroy(() => {
      disposed = true;
    });

    if (isSupported()) {
      void service
        .isPlatformAuthenticatorAvailable()
        .then((available) => {
          if (!disposed) {
            isPlatformAvailable.set(available);
          }
        })
        .catch(() => {
          if (!disposed) {
            isPlatformAvailable.set(false);
          }
        });
    }

    const register = async (
      creationOptions: PublicKeyCredentialCreationOptionsJSON,
    ): Promise<PublicKeyCredentialRegistrationJSON | null> => {
      if (disposed || !isSupported()) {
        if (!disposed) {
          error.set('WebAuthn is not supported in this browser.');
        }
        return null;
      }

      busy.set(true);
      error.set(null);
      try {
        return await service.register(creationOptions);
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'WebAuthn registration failed.');
        }
        return null;
      } finally {
        if (!disposed) {
          busy.set(false);
        }
      }
    };

    const authenticate = async (
      requestOptions: PublicKeyCredentialRequestOptionsJSON,
    ): Promise<PublicKeyCredentialAuthenticationJSON | null> => {
      if (disposed || !isSupported()) {
        if (!disposed) {
          error.set('WebAuthn is not supported in this browser.');
        }
        return null;
      }

      busy.set(true);
      error.set(null);
      try {
        return await service.authenticate(requestOptions);
      } catch (err) {
        if (!disposed) {
          error.set(err instanceof Error ? err.message : 'WebAuthn authentication failed.');
        }
        return null;
      } finally {
        if (!disposed) {
          busy.set(false);
        }
      }
    };

    return {
      isSupported: isSupported.asReadonly(),
      isPlatformAvailable: isPlatformAvailable.asReadonly(),
      busy: busy.asReadonly(),
      error: error.asReadonly(),
      register,
      authenticate,
    };
  });
}
