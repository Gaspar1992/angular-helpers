import type { Signal } from '@angular/core';
export type { ExposeSignalAsToolOptions } from '@angular-helpers/ai';

/** SSR-safe capability handle returned by `injectWebMcpSupport()`. */
export interface WebMcpSupportHandle {
  readonly isSupported: Signal<boolean>;
  readonly registeredTools: Signal<readonly string[]>;
}
