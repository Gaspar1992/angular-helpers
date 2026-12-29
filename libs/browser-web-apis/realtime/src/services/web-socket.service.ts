import { inject, Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import { BROWSER_API_LOGGER } from '@angular-helpers/browser-web-apis/common';
import {
  WebSocketClient,
  type WebSocketClientConfig,
  type WebSocketMessage,
  type WebSocketStatusV2,
} from '../clients/web-socket.client';

export type { WebSocketClientConfig, WebSocketMessage, WebSocketStatusV2 };
export { WebSocketClient };

/**
 * Service that creates and tracks `WebSocketClient` instances.
 *
 * Preferred usage:
 * ```ts
 * const ws = inject(WebSocketService);
 * const client = ws.createClient({ url: 'wss://...' });
 * effect(() => console.log(client.status()));
 * await client.request('ping', {});
 * ```
 */
@Injectable()
export class WebSocketService extends BrowserApiBaseService {
  private readonly wsLogger = inject(BROWSER_API_LOGGER);
  private readonly clients = new Set<WebSocketClient>();
  private readonly _cleanup = this.destroyRef.onDestroy(() => this.disposeAll());

  protected override getApiName(): string {
    return 'websocket';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'webSocket';
  }

  /**
   * Create a new WebSocket client. The client owns one connection and is the recommended
   * surface for all interactions (status signal, request/response, reconnect, etc.).
   *
   * The returned client is automatically disposed when the host injector is destroyed.
   */
  createClient(config: WebSocketClientConfig): WebSocketClient {
    this.ensureSupported();
    const client = new WebSocketClient(config, this.wsLogger);
    this.clients.add(client);
    client.messages$.subscribe({
      complete: () => {
        this.clients.delete(client);
      },
    });
    return client;
  }

  /** Dispose every client created via `createClient()` (also called automatically on destroy). */
  disposeAll(): void {
    for (const client of this.clients) {
      client.close();
    }
    this.clients.clear();
  }
}
