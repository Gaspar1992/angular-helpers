import { DestroyRef, inject, PLATFORM_ID, signal, type Signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { assertInjector, type InjectorOptions } from '@angular-helpers/core';
import {
  OAuthPkceService,
  type OAuthPkceAuthorizationParams,
  type OAuthPkceAuthorizationResult,
  type OAuthPkceCallbackInput,
  type OAuthPkceCallbackResult,
} from '../services/oauth-pkce.service';

export interface OAuthPkceRef {
  /** `true` when running in a browser with `sessionStorage` and Web Crypto support. */
  readonly isSupported: Signal<boolean>;
  /** `true` while an authorization URL and PKCE challenge are being generated. */
  readonly busy: Signal<boolean>;
  /** Most recently created authorization URL, or `null`. */
  readonly authorizationUrl: Signal<string | null>;
  /** Result of the most recent {@link consumeCallback} call, or `null`. */
  readonly callbackResult: Signal<OAuthPkceCallbackResult | null>;
  /** Last error message from a failed PKCE operation, or `null`. */
  readonly error: Signal<string | null>;
  /** Generates an RFC 7636 compliant `code_verifier` (or `''` when unsupported). */
  generateCodeVerifier: (byteLength?: number) => string;
  /** Derives an `S256` `code_challenge` from `codeVerifier` (or `''` when unsupported). */
  generateCodeChallenge: (codeVerifier: string) => Promise<string>;
  /** Generates a high-entropy `state` token (or `''` when unsupported). */
  generateState: (byteLength?: number) => string;
  /** Builds an OAuth 2.0 PKCE authorization URL and persists ephemeral state in `sessionStorage`. */
  createAuthorizationUrl: (
    params: OAuthPkceAuthorizationParams,
  ) => Promise<OAuthPkceAuthorizationResult | null>;
  /** Validates and consumes a single-use OAuth callback. */
  consumeCallback: (input: OAuthPkceCallbackInput) => OAuthPkceCallbackResult;
  /** Clears a pending PKCE state entry from `sessionStorage`. */
  clearPendingState: (state: string) => void;
  /** Resets reactive `authorizationUrl`, `callbackResult`, and `error` signals. */
  reset: () => void;
}

/**
 * Signal-first injection primitive for {@link OAuthPkceService}.
 *
 * Uses the provided {@link OAuthPkceService} when registered (via `provideSecurity(withOAuthPkce())`
 * or `provideOAuthPkce()`), or falls back to a scoped instance automatically. SSR-safe and
 * zoneless-compatible.
 */
export function injectOAuthPkce(options?: InjectorOptions): OAuthPkceRef {
  return assertInjector(injectOAuthPkce, options?.injector, () => {
    const service = inject(OAuthPkceService, { optional: true }) ?? new OAuthPkceService();
    const destroyRef = inject(DestroyRef);
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isPlatformBrowser(platformId);

    const isSupported = signal<boolean>(isBrowser && service.isSupported());
    const busy = signal<boolean>(false);
    const authorizationUrl = signal<string | null>(null);
    const callbackResult = signal<OAuthPkceCallbackResult | null>(null);
    const error = signal<string | null>(null);

    let disposed = false;
    let latestRequestId = 0;

    destroyRef.onDestroy(() => {
      disposed = true;
      latestRequestId++;
    });

    const createAuthorizationUrl = async (
      params: OAuthPkceAuthorizationParams,
    ): Promise<OAuthPkceAuthorizationResult | null> => {
      const requestId = ++latestRequestId;

      if (disposed || !isSupported()) {
        if (!disposed) {
          error.set('OAuth PKCE is not supported in this environment.');
        }
        return null;
      }

      busy.set(true);
      error.set(null);

      try {
        const result = await service.createAuthorizationUrl(params);
        if (!disposed && requestId === latestRequestId) {
          authorizationUrl.set(result?.url ?? null);
        }
        return result;
      } catch (err) {
        if (!disposed && requestId === latestRequestId) {
          error.set(
            err instanceof Error ? err.message : 'Failed to create OAuth authorization URL.',
          );
        }
        return null;
      } finally {
        if (!disposed && requestId === latestRequestId) {
          busy.set(false);
        }
      }
    };

    const consumeCallback = (input: OAuthPkceCallbackInput): OAuthPkceCallbackResult => {
      const result = service.consumeCallback(input);
      if (!disposed) {
        callbackResult.set(result);
        error.set(result.ok ? null : (result.errorDescription ?? result.error));
      }
      return result;
    };

    const reset = (): void => {
      latestRequestId++;
      if (!disposed) {
        busy.set(false);
        authorizationUrl.set(null);
        callbackResult.set(null);
        error.set(null);
      }
    };

    return {
      isSupported: isSupported.asReadonly(),
      busy: busy.asReadonly(),
      authorizationUrl: authorizationUrl.asReadonly(),
      callbackResult: callbackResult.asReadonly(),
      error: error.asReadonly(),
      generateCodeVerifier: (byteLength?: number) => service.generateCodeVerifier(byteLength),
      generateCodeChallenge: (codeVerifier: string) => service.generateCodeChallenge(codeVerifier),
      generateState: (byteLength?: number) => service.generateState(byteLength),
      createAuthorizationUrl,
      consumeCallback,
      clearPendingState: (state: string) => service.clearPendingState(state),
      reset,
    };
  });
}
