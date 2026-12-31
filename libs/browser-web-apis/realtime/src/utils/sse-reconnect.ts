import type { SSEMessage } from '../services/server-sent-events.service';

export interface SSEAutoReconnectOptions {
  /**
   * Maximum number of reconnect attempts (`-1` for unlimited), or a predicate returning `true` to retry.
   * Defaults to `-1`.
   */
  retries?: number | (() => boolean);
  /**
   * Delay in milliseconds before attempting to reconnect.
   * Defaults to `1000`.
   */
  delay?: number;
  /**
   * Callback invoked once reconnect retries are exhausted.
   */
  onFailed?: () => void;
}

export type SSESerializer<T = unknown> = (raw: string, event: MessageEvent) => T;

export interface SSEReconnectScheduler {
  readonly isEnabled: boolean;
  getAttempts(): number;
  schedule(reconnect: () => void): boolean;
  reset(): void;
  cancel(): void;
}

const DEFAULT_RECONNECT_DELAY_MS = 1000;

export function normalizeSSEUrl(url: string | URL | null | undefined): string | null {
  if (url === null || url === undefined) {
    return null;
  }
  const raw = url instanceof URL ? url.toString() : url;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeSSEEventTypes(eventTypes?: string[]): string[] {
  return Array.from(new Set((eventTypes ?? []).filter((type) => type !== 'message')));
}

export function getEventSourceClosedState(): number {
  return typeof EventSource !== 'undefined' && typeof EventSource.CLOSED === 'number'
    ? EventSource.CLOSED
    : 2;
}

export function parseSSEMessage<T>(
  event: MessageEvent,
  serializer?: SSESerializer<T>,
): SSEMessage<T> {
  let data: T;
  if (serializer) {
    data = serializer(event.data, event);
  } else {
    try {
      data = JSON.parse(event.data) as T;
    } catch {
      data = event.data as T;
    }
  }

  return {
    data,
    type: event.type,
    lastEventId: event.lastEventId,
    origin: event.origin,
  };
}

export function createSSEReconnectScheduler(
  autoReconnect?: boolean | SSEAutoReconnectOptions,
  onAttemptChange?: (attempts: number) => void,
): SSEReconnectScheduler {
  const isEnabled = Boolean(autoReconnect);
  const policy: SSEAutoReconnectOptions =
    typeof autoReconnect === 'object' && autoReconnect !== null ? autoReconnect : {};
  const retries = policy.retries ?? -1;
  const delay = Math.max(0, policy.delay ?? DEFAULT_RECONNECT_DELAY_MS);
  const onFailed = policy.onFailed;

  let attempts = 0;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  const cancel = (): void => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const reset = (): void => {
    cancel();
    if (attempts !== 0) {
      attempts = 0;
      onAttemptChange?.(0);
    }
  };

  const canRetry = (): boolean => {
    if (typeof retries === 'function') {
      return Boolean(retries());
    }
    return retries < 0 || attempts < retries;
  };

  const schedule = (reconnect: () => void): boolean => {
    if (!isEnabled) {
      return false;
    }

    cancel();

    if (!canRetry()) {
      onFailed?.();
      return false;
    }

    attempts += 1;
    onAttemptChange?.(attempts);
    timerId = setTimeout(() => {
      timerId = null;
      reconnect();
    }, delay);

    return true;
  };

  return {
    isEnabled,
    getAttempts: () => attempts,
    schedule,
    reset,
    cancel,
  };
}
