import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import { ConnectionRegistryBaseService } from '@angular-helpers/browser-web-apis/common';

@Injectable()
export class BroadcastChannelService extends ConnectionRegistryBaseService<BroadcastChannel> {
  protected override getApiName(): string {
    return 'broadcast-channel';
  }

  protected override closeNativeConnection(channel: BroadcastChannel): void {
    channel.close();
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'broadcastChannel';
  }

  private ensureBroadcastChannelSupported(): void {
    this.ensureSupported();
  }

  /** Opens (or reuses) a named BroadcastChannel and returns an Observable of messages received from other contexts. */
  open<T = unknown>(name: string): Observable<T> {
    this.ensureBroadcastChannelSupported();

    return new Observable<T>((observer) => {
      let channel = this.connections.get(name);
      if (!channel) {
        channel = new BroadcastChannel(name);
        this.connections.set(name, channel);
        // Register cleanup once per channel, not per subscription.
        this.destroyRef.onDestroy(() => this.close(name));
      }

      const handler = (event: MessageEvent<T>) => observer.next(event.data);
      const errorHandler = () => observer.error(new Error(`BroadcastChannel "${name}" error`));

      channel.addEventListener('message', handler);
      channel.addEventListener('messageerror', errorHandler);

      return () => {
        channel!.removeEventListener('message', handler);
        channel!.removeEventListener('messageerror', errorHandler);
      };
    });
  }

  /** Broadcasts a message payload to all other browsing contexts subscribed to the named channel. */
  post<T = unknown>(name: string, data: T): void {
    this.ensureBroadcastChannelSupported();

    let channel = this.connections.get(name);
    if (!channel) {
      channel = new BroadcastChannel(name);
      this.connections.set(name, channel);
      // Register cleanup once per channel creation.
      this.destroyRef.onDestroy(() => this.close(name));
    }

    channel.postMessage(data);
  }

  /** Closes the named BroadcastChannel and completes its message stream. */
  close(name: string): void {
    this.removeConnection(name);
  }

  /** Closes all open BroadcastChannel instances managed by the service. */
  closeAll(): void {
    this.closeAllConnections();
  }

  /** Returns the list of currently open BroadcastChannel names. */
  getOpenChannels(): string[] {
    return this.getConnectionKeys();
  }
}
