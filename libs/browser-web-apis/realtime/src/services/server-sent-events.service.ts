import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConnectionRegistryBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import {
  createSSEReconnectScheduler,
  getEventSourceClosedState,
  parseSSEMessage,
  type SSEAutoReconnectOptions,
  type SSESerializer,
} from '../utils/sse-reconnect';

export type { SSEAutoReconnectOptions, SSESerializer };

export type SSEConnectionState = 'connecting' | 'open' | 'closed';

export interface SSEMessage<T = unknown> {
  data: T;
  type: string;
  lastEventId: string;
  origin: string;
}

export interface SSEConfig<T = unknown> {
  withCredentials?: boolean;
  eventTypes?: string[];
  /**
   * Automatically reconnect when the EventSource closes with `EventSource.CLOSED`.
   * Pass `true` for default policy (`retries: -1`, `delay: 1000`), or a policy object.
   * Defaults to `false`.
   */
  autoReconnect?: boolean | SSEAutoReconnectOptions;
  /**
   * Optional custom serializer to parse raw `MessageEvent` payloads instead of the
   * default JSON-with-string-fallback parser.
   */
  serializer?: SSESerializer<T>;
}

@Injectable()
export class ServerSentEventsService extends ConnectionRegistryBaseService<EventSource> {
  private readonly teardowns = new Map<string, Set<() => void>>();

  protected override getApiName(): string {
    return 'server-sent-events';
  }

  protected override closeNativeConnection(source: EventSource): void {
    source.close();
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'serverSentEvents';
  }

  private ensureSSESupported(): void {
    this.ensureSupported();
  }

  private toUrlKey(url: string | URL): string {
    return url instanceof URL ? url.toString() : url;
  }

  private registerTeardown(urlKey: string, teardown: () => void): void {
    let set = this.teardowns.get(urlKey);
    if (!set) {
      set = new Set();
      this.teardowns.set(urlKey, set);
    }
    set.add(teardown);
  }

  private unregisterTeardown(urlKey: string, teardown: () => void): void {
    const set = this.teardowns.get(urlKey);
    if (!set) return;
    set.delete(teardown);
    if (set.size === 0) {
      this.teardowns.delete(urlKey);
    }
  }

  /** Opens an EventSource connection to the given URL and emits parsed SSEMessage<T> events. */
  connect<T = unknown>(url: string | URL, config: SSEConfig<T> = {}): Observable<SSEMessage<T>> {
    this.ensureSSESupported();
    const urlKey = this.toUrlKey(url);

    return new Observable<SSEMessage<T>>((observer) => {
      const scheduler = createSSEReconnectScheduler(config.autoReconnect);
      const customEventTypes = Array.from(
        new Set((config.eventTypes ?? []).filter((type) => type !== 'message')),
      );

      let activeSource: EventSource | null = null;
      let closed = false;

      const openHandler = () => {
        scheduler.reset();
      };

      const detachSource = (): void => {
        if (!activeSource) return;
        const current = activeSource;
        activeSource = null;
        current.removeEventListener('open', openHandler);
        current.removeEventListener('message', messageHandler);
        current.removeEventListener('error', errorHandler);
        for (const type of customEventTypes) {
          current.removeEventListener(type, messageHandler as EventListener);
        }
        if (this.connections.get(urlKey) === current) {
          this.removeConnection(urlKey);
        } else {
          try {
            current.close();
          } catch {
            // Ignore if already closed
          }
        }
      };

      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        scheduler.cancel();
        this.unregisterTeardown(urlKey, cleanup);
        detachSource();
      };

      const messageHandler = (event: MessageEvent) => {
        try {
          observer.next(parseSSEMessage<T>(event, config.serializer));
        } catch (err) {
          cleanup();
          observer.error(err instanceof Error ? err : new Error(String(err)));
        }
      };

      const errorHandler = (_event: Event) => {
        if (activeSource && activeSource.readyState === getEventSourceClosedState()) {
          detachSource();
          const scheduled =
            !closed &&
            scheduler.schedule(() => {
              if (!closed) {
                openConnection();
              }
            });

          if (scheduled) {
            this.logWarn('SSE connection closed, scheduling reconnect...');
          } else {
            cleanup();
            observer.error(new Error('SSE connection closed unexpectedly'));
          }
        } else {
          this.logWarn('SSE connection error, reconnecting...');
        }
      };

      const openConnection = (): void => {
        if (closed) return;
        detachSource();

        try {
          activeSource = new EventSource(urlKey, {
            withCredentials: config.withCredentials ?? false,
          });
          this.connections.set(urlKey, activeSource);

          activeSource.addEventListener('open', openHandler);
          activeSource.addEventListener('message', messageHandler);
          activeSource.addEventListener('error', errorHandler);

          for (const type of customEventTypes) {
            activeSource.addEventListener(type, messageHandler as EventListener);
          }
        } catch (err) {
          cleanup();
          observer.error(err instanceof Error ? err : new Error(String(err)));
        }
      };

      this.registerTeardown(urlKey, cleanup);
      openConnection();

      return () => {
        cleanup();
      };
    });
  }

  /** Closes the active EventSource connection for the specified URL. */
  disconnect(url: string | URL): void {
    const urlKey = this.toUrlKey(url);
    const set = this.teardowns.get(urlKey);
    if (set) {
      for (const teardown of Array.from(set)) {
        teardown();
      }
      this.teardowns.delete(urlKey);
    }
    this.removeConnection(urlKey);
  }

  /** Closes all active EventSource connections managed by the service. */
  disconnectAll(): void {
    for (const set of Array.from(this.teardowns.values())) {
      for (const teardown of Array.from(set)) {
        teardown();
      }
    }
    this.teardowns.clear();
    this.closeAllConnections();
  }

  /** Returns the current SSEConnectionState for the specified URL. */
  getState(url: string | URL): SSEConnectionState {
    const source = this.connections.get(this.toUrlKey(url));
    if (!source) return 'closed';
    const states: SSEConnectionState[] = ['connecting', 'open', 'closed'];
    return states[source.readyState] ?? 'closed';
  }

  /** Returns an array of URLs for all currently open EventSource connections. */
  getActiveConnections(): string[] {
    return this.getConnectionKeys();
  }
}
