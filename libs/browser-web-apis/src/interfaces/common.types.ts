// Common types for browser APIs

import { type ElementRef, type Signal } from '@angular/core';

export type BrowserApiErrorCode =
  | 'NOT_SUPPORTED'
  | 'SSR_UNAVAILABLE'
  | 'INSECURE_CONTEXT'
  | 'PERMISSION_DENIED'
  | 'NOT_INITIALIZED'
  | 'OPERATION_FAILED';

export class BrowserApiError extends Error {
  readonly code: BrowserApiErrorCode;
  readonly apiName: string;
  override readonly cause?: unknown;

  constructor(code: BrowserApiErrorCode, apiName: string, message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'BrowserApiError';
    this.code = code;
    this.apiName = apiName;
    if (cause !== undefined) {
      this.cause = cause;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export type BrowserError = Error & {
  name?: string;
  message?: string;
  code?: BrowserApiErrorCode;
};

export type EventHandler<T = Event> = (event: T) => void;

// Generic storage value type
export type StorageValue = string | number | boolean | object | null;

// Generic error handler type
export type ErrorCallback = (error: BrowserError) => void;

/**
 * Accepted element input for inject functions.
 * Supports static elements, ElementRef, or deferred signals (e.g. from viewChild).
 */
export type ElementInput =
  | Element
  | ElementRef<Element>
  | Signal<Element | ElementRef<Element> | undefined | null>;
