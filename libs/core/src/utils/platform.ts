import { DOCUMENT, PLATFORM_ID, inject } from '@angular/core';
import {
  isPlatformBrowser as isBrowserNative,
  isPlatformServer as isServerNative,
} from '@angular/common';
import { isPlatformBrowser } from '@angular-helpers/core/utils';
import { WINDOW } from '../tokens/browser.tokens';

/**
 * Composable that resolves the current platform environment using Angular's Dependency Injection.
 * Resolves `window` and `document` from the centralized `WINDOW` and `DOCUMENT` DI tokens
 * when called within an injection context, with a safe fallback outside DI.
 */
export function injectPlatform() {
  try {
    const platformId = inject(PLATFORM_ID);
    const isBrowser = isBrowserNative(platformId);
    const isServer = isServerNative(platformId);

    return {
      isBrowser,
      isServer,
      window: isBrowser ? inject(WINDOW) : null,
      document: isBrowser ? inject(DOCUMENT, { optional: true }) : null,
    };
  } catch {
    // Fallback if called outside an injection context (e.g. unit tests doing `new Service()`)
    const isBrowser = isPlatformBrowser();
    return {
      isBrowser,
      isServer: !isBrowser,
      window: isBrowser ? window : null,
      document: isBrowser ? document : null,
    };
  }
}

export { isPlatformBrowser, isPlatformServer, getGlobalWindow } from '@angular-helpers/core/utils';
