import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConnectionRegistryBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import { createSSEConnection } from '../utils/sse-connection';
import type { SSEAutoReconnectOptions, SSESerializer } from '../utils/sse-reconnect';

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
      let closed = false;

      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        connection.cancelReconnect();
        this.unregisterTeardown(urlKey, cleanup);
        connection.detach();
      };

      const fail = (err: Error): void => {
        cleanup();
        observer.error(err);
      };

      const connection = createSSEConnection<T>({
        ...config,
        isActive: () => !closed,
        closeSource: (source, closeDefault) => {
          if (this.connections.get(urlKey) === source) this.removeConnection(urlKey);
          else closeDefault();
        },
        onSourceCreated: (source) => this.connections.set(urlKey, source),
        onMessage: (message) => observer.next(message),
        onParseError: fail,
        onTransientError: () => this.logWarn('SSE connection error, reconnecting...'),
        onReconnectScheduled: () => this.logWarn('SSE connection closed, scheduling reconnect...'),
        onFatalError: fail,
        onConstructError: fail,
      });

      this.registerTeardown(urlKey, cleanup);
      connection.open(urlKey);

      return cleanup;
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
