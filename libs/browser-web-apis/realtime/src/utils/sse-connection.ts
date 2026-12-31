import type { SSEConfig, SSEMessage } from '../services/server-sent-events.service';
import {
  createSSEReconnectScheduler,
  getEventSourceClosedState,
  normalizeSSEEventTypes,
  parseSSEMessage,
} from './sse-reconnect';

export interface SSEConnectionOptions<T = unknown> extends SSEConfig<T> {
  isActive?: () => boolean;
  resolveUrl?: () => string | null;
  closeSource?: (source: EventSource, closeDefault: () => void) => void;
  onAttemptChange?: (attempts: number) => void;
  onOpen?: () => void;
  onMessage: (message: SSEMessage<T>) => void;
  onParseError: (error: Error) => void;
  onSourceCreated?: (source: EventSource) => void;
  onSourceDetached?: () => void;
  onTransientError?: () => void;
  onReconnectScheduled?: () => void;
  onFatalError?: (error: Error) => void;
  onConstructError?: (error: Error) => void;
}

export interface SSEConnectionController {
  open(targetUrl: string): void;
  detach(): void;
  resetReconnect(): void;
  cancelReconnect(): void;
}

const toError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

const closeSafely = (source: EventSource): void => {
  try {
    source.close();
  } catch {
    // Ignore if already closed
  }
};

export function createSSEConnection<T = unknown>(
  options: SSEConnectionOptions<T>,
): SSEConnectionController {
  const customEventTypes = normalizeSSEEventTypes(options.eventTypes);
  const scheduler = createSSEReconnectScheduler(options.autoReconnect, options.onAttemptChange);
  const isActive = options.isActive ?? (() => true);

  let source: EventSource | null = null;
  let lastUrl: string | null = null;

  const openHandler = (): void => {
    scheduler.reset();
    options.onOpen?.();
  };

  const messageHandler = (event: MessageEvent): void => {
    try {
      options.onMessage(parseSSEMessage<T>(event, options.serializer));
    } catch (err) {
      options.onParseError(toError(err));
    }
  };

  const setListeners = (target: EventSource, action: 'add' | 'remove'): void => {
    const method = action === 'add' ? 'addEventListener' : 'removeEventListener';
    target[method]('open', openHandler);
    target[method]('message', messageHandler);
    target[method]('error', errorHandler);
    for (const type of customEventTypes) {
      target[method](type, messageHandler as EventListener);
    }
  };

  const detach = (): void => {
    if (!source) {
      options.onSourceDetached?.();
      return;
    }
    const active = source;
    source = null;
    options.onSourceDetached?.();
    setListeners(active, 'remove');
    if (options.closeSource) options.closeSource(active, () => closeSafely(active));
    else closeSafely(active);
  };

  const errorHandler = (): void => {
    if (!source || source.readyState !== getEventSourceClosedState()) {
      options.onTransientError?.();
      return;
    }
    detach();
    const scheduled =
      isActive() &&
      scheduler.schedule(() => {
        if (!isActive()) return;
        const nextUrl = options.resolveUrl ? options.resolveUrl() : lastUrl;
        if (nextUrl) open(nextUrl);
      });
    if (scheduled) options.onReconnectScheduled?.();
    else options.onFatalError?.(new Error('SSE connection closed unexpectedly'));
  };

  const open = (targetUrl: string): void => {
    if (!isActive()) return;
    lastUrl = targetUrl;
    detach();
    try {
      source = new EventSource(targetUrl, { withCredentials: options.withCredentials ?? false });
      options.onSourceCreated?.(source);
      setListeners(source, 'add');
    } catch (err) {
      detach();
      options.onConstructError?.(toError(err));
    }
  };

  return {
    open,
    detach,
    resetReconnect: scheduler.reset,
    cancelReconnect: scheduler.cancel,
  };
}
