import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConnectionRegistryBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

export type SSEConnectionState = 'connecting' | 'open' | 'closed';

export interface SSEMessage<T = unknown> {
  data: T;
  type: string;
  lastEventId: string;
  origin: string;
}

export interface SSEConfig {
  withCredentials?: boolean;
  eventTypes?: string[];
}

@Injectable()
export class ServerSentEventsService extends ConnectionRegistryBaseService<EventSource> {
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

  /** Opens an EventSource connection to the given URL and emits parsed SSEMessage<T> events. */
  connect<T = unknown>(url: string, config: SSEConfig = {}): Observable<SSEMessage<T>> {
    this.ensureSSESupported();

    return new Observable<SSEMessage<T>>((observer) => {
      const source = new EventSource(url, { withCredentials: config.withCredentials ?? false });
      this.connections.set(url, source);

      const messageHandler = (event: MessageEvent) => {
        try {
          observer.next({
            data: JSON.parse(event.data) as T,
            type: event.type,
            lastEventId: event.lastEventId,
            origin: event.origin,
          });
        } catch {
          observer.next({
            data: event.data as T,
            type: event.type,
            lastEventId: event.lastEventId,
            origin: event.origin,
          });
        }
      };

      const errorHandler = (_event: Event) => {
        if (source.readyState === EventSource.CLOSED) {
          observer.error(new Error('SSE connection closed unexpectedly'));
        } else {
          this.logWarn('SSE connection error, reconnecting...');
        }
      };

      source.addEventListener('message', messageHandler);
      source.addEventListener('error', errorHandler);

      if (config.eventTypes) {
        for (const type of config.eventTypes) {
          source.addEventListener(type, messageHandler);
        }
      }

      return () => {
        this.disconnect(url);
      };
    });
  }

  /** Closes the active EventSource connection for the specified URL. */
  disconnect(url: string): void {
    this.removeConnection(url);
  }

  /** Closes all active EventSource connections managed by the service. */
  disconnectAll(): void {
    this.closeAllConnections();
  }

  /** Returns the current SSEConnectionState for the specified URL. */
  getState(url: string): SSEConnectionState {
    const source = this.connections.get(url);
    if (!source) return 'closed';
    const states: SSEConnectionState[] = ['connecting', 'open', 'closed'];
    return states[source.readyState] ?? 'closed';
  }

  /** Returns an array of URLs for all currently open EventSource connections. */
  getActiveConnections(): string[] {
    return this.getConnectionKeys();
  }
}
