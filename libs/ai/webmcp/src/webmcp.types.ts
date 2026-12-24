import type { Signal } from '@angular/core';

/** Options for `exposeSignalAsTool()`. */
export interface ExposeSignalAsToolOptions<T> {
  readonly name: string;
  readonly description: string;
  readonly source: Signal<T>;
  readonly outputSchema?: object;
}

/** SSR-safe capability handle returned by `injectWebMcpSupport()`. */
export interface WebMcpSupportHandle {
  readonly isSupported: Signal<boolean>;
  readonly registeredTools: Signal<readonly string[]>;
}
