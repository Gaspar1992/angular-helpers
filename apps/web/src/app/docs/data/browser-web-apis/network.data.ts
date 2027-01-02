import type { ServiceDoc } from '../../models/doc-meta.model';

export const BROWSER_WEB_APIS_NETWORK_SERVICES: ServiceDoc[] = [
  {
    id: 'inject-network-information-resource',
    name: 'injectNetworkInformationResource',
    symbolKind: 'function',
    description:
      'Provides a reactive Angular Resource (rxResource) for monitoring the device network connection status.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: ['Uses the Network Information API when available, and falls back to navigator.onLine.'],
    category: 'network',
    methods: [],
    fnVersion: {
      name: 'injectNetworkInformationResource',
      importPath: '@angular-helpers/browser-web-apis/sensors',
      returnType: 'NetworkInformationResourceRef',
      description:
        'Provides a reactive Angular Resource (rxResource) for monitoring network connection status.',
      fields: [
        {
          name: 'resource',
          type: 'ResourceRef<NetworkInformation>',
          description: 'The reactive Angular ResourceRef.',
        },
        {
          name: 'snapshot',
          type: 'Signal<NetworkInformation | undefined>',
          description: 'The latest snapshot shortcut.',
        },
        {
          name: 'online',
          type: 'Signal<boolean | undefined>',
          description: 'Whether the device is online.',
        },
        {
          name: 'effectiveType',
          type: 'Signal<EffectiveConnectionType | undefined>',
          description: 'The effective connection type (e.g. 4g).',
        },
        {
          name: 'downlink',
          type: 'Signal<number | undefined>',
          description: 'The effective bandwidth estimate in megabits per second.',
        },
        {
          name: 'rtt',
          type: 'Signal<number | undefined>',
          description: 'The estimated effective round-trip time of the current connection.',
        },
        {
          name: 'type',
          type: 'Signal<ConnectionType | undefined>',
          description: 'The underlying connection technology (e.g. wifi).',
        },
        {
          name: 'saveData',
          type: 'Signal<boolean | undefined>',
          description: 'User data-saving mode status.',
        },
        {
          name: 'isSupported',
          type: 'Signal<boolean>',
          description: 'True when Network Information API is available.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectNetworkInformationResource } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-network-resource-fn-demo',
  template: \`<p>Online: {{ network.online() }}</p>\`,
})
export class NetworkResourceFnDemoComponent {
  protected readonly network = injectNetworkInformationResource();
}`,
    },
    example: `import { Component } from '@angular/core';
import { injectNetworkInformationResource } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-network-resource',
  template: \`
    @if (network.resource.isLoading()) {
      <span>Checking network...</span>
    } @else if (network.resource.hasValue()) {
      <span>Status: {{ network.resource.value()?.online ? 'Online' : 'Offline' }}</span>
      <span>Type: {{ network.resource.value()?.effectiveType }}</span>
    }
  \`
})
export class NetworkResourceComponent {
  network = injectNetworkInformationResource();
}`,
  },
  {
    id: 'web-socket',
    name: 'WebSocketService',
    symbolKind: 'service',
    description:
      'Manages WebSocket connections with automatic reconnection, heartbeat support, binary/string raw payloads, default-on outbound send buffering, and typed message streams via Observables.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/realtime',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'Supports automatic reconnection with exponential backoff and configurable retries.',
      'Heartbeat keeps idle connections alive.',
      'Outbound send buffering is enabled by default (useBuffer: true, maxBufferSize: 100, bufferOverflowPolicy: "drop-oldest" | "drop-newest" | "throw") and flushes queued send() / sendRaw() payloads in FIFO order on open.',
      'Monitor queued outbound payloads reactively with client.bufferedCount: Signal<number>; set useBuffer: false to throw immediately when sending while disconnected.',
    ],
    category: 'network',
    methods: [
      {
        name: 'createClient',
        signature: 'createClient(config: WebSocketClientConfig): WebSocketClient',
        description: `Create a new WebSocket client. The client owns one connection and is the recommended
surface for all interactions (status signal, request/response, reconnect, etc.).

The returned client is automatically disposed when the host injector is destroyed.`,
        returns: 'WebSocketClient',
      },
      {
        name: 'disposeAll',
        signature: 'disposeAll(): void',
        description: `Dispose every client created via \`createClient()\` (also called automatically on destroy).`,
        returns: 'void',
      },
    ],
    example: `import { Component, effect, inject } from '@angular/core';
import { WebSocketService, type WebSocketClientConfig, type WebSocketRawPayload } from '@angular-helpers/browser-web-apis/realtime';

@Component({
  selector: 'app-web-socket-demo',
  providers: [WebSocketService],
  template: \`<section><h2>WebSocketService</h2></section>\`,
})
export class ChatComponent {
  private ws = inject(WebSocketService);

  connect() {
    const config: WebSocketClientConfig = {
      url: 'wss://api.example.com/ws',
      reconnectInterval: 3000,
      maxReconnectAttempts: 5,
      useBuffer: true,
      maxBufferSize: 100,
      bufferOverflowPolicy: 'drop-oldest',
    };
    const client = this.ws.createClient(config);
    effect(() => {
      console.log('Status:', client.status().state, 'Queued:', client.bufferedCount());
    });
    const binaryFrame: WebSocketRawPayload = new Uint8Array([1, 2, 3, 4]);
    client.sendRaw(binaryFrame);
    client.messagesByType<string>('chat').subscribe((msg) => console.log(msg));
  }
}`,
  },
  {
    id: 'broadcast-channel',
    name: 'BroadcastChannelService',
    symbolKind: 'service',
    description:
      'Provides Observable-based inter-tab and inter-context communication via the BroadcastChannel API. Channels are auto-closed on component destroy.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/realtime',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox ✓ · Safari ✓ · Edge ✓',
    ssrSupport: 'browser-only',
    notes: [
      'Channels are closed automatically when the service is destroyed.',
      'Messages sent to a channel are not received by the sender itself.',
    ],
    category: 'network',
    methods: [
      {
        name: 'open',
        signature: 'open(name: string): Observable<T>',
        description:
          'Opens (or reuses) a named BroadcastChannel and returns an Observable of messages received from other contexts.',
        returns: 'Observable<T>',
      },
      {
        name: 'post',
        signature: 'post(name: string, data: T): void',
        description:
          'Broadcasts a message payload to all other browsing contexts subscribed to the named channel.',
        returns: 'void',
      },
      {
        name: 'close',
        signature: 'close(name: string): void',
        description: 'Closes the named BroadcastChannel and completes its message stream.',
        returns: 'void',
      },
      {
        name: 'closeAll',
        signature: 'closeAll(): void',
        description: 'Closes all open BroadcastChannel instances managed by the service.',
        returns: 'void',
      },
      {
        name: 'getOpenChannels',
        signature: 'getOpenChannels(): string[]',
        description: 'Returns the list of currently open BroadcastChannel names.',
        returns: 'string[]',
      },
    ],
    example: `import { Component, inject } from '@angular/core';
import { BroadcastChannelService } from '@angular-helpers/browser-web-apis/realtime';

@Component({
  selector: 'app-broadcast-channel-demo',
  providers: [BroadcastChannelService],
  template: \`<section><h2>BroadcastChannelService</h2></section>\`,
})
export class SyncComponent {
  private bc = inject(BroadcastChannelService);

  ngOnInit() {
    this.bc.open<string>('app-sync').subscribe(msg => {
      console.log('Cross-tab message:', msg);
    });
  }

  broadcast(value: string) {
    this.bc.post('app-sync', value);
  }
}`,
  },
  {
    id: 'network-information',
    name: 'NetworkInformationService',
    symbolKind: 'service',
    apiName: 'Network Information',
    description:
      'Provides access to the Network Information API. Reports online status, connection type, effective type, downlink speed, and round-trip time.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/sensors',
    requiresSecureContext: false,
    browserSupport: 'Chrome ✓ · Firefox partial · Safari ✗ · Edge ✓',
    ssrSupport: 'browser-only',
    related: ['inject-network-information-resource', 'storage/offline-sync'],
    notes: [
      'Connection type details (type, effectiveType, rtt) are only available in Chrome/Edge.',
      'navigator.onLine is universally available; extended info is optional.',
    ],
    category: 'network',
    methods: [
      {
        name: 'getSnapshot',
        signature: 'getSnapshot(): NetworkInformation',
        description:
          'Returns a point-in-time NetworkInformation snapshot of connection type, downlink, RTT, and save-data status.',
        returns: 'NetworkInformation',
      },
      {
        name: 'watch',
        signature: 'watch(): Observable<NetworkInformation>',
        description:
          "Emits updated NetworkInformation snapshots whenever the browser's network connection properties change.",
        returns: 'Observable<NetworkInformation>',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { NetworkInformationService } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-network-information-demo',
  providers: [NetworkInformationService],
  template: \`<section><h2>NetworkInformationService</h2></section>\`,
})
export class OfflineBannerComponent {
  private network = inject(NetworkInformationService);
  isOnline = signal(true);

  ngOnInit() {
    this.network.watch().subscribe(info => {
      this.isOnline.set(info.online);
    });
  }
}`,
    fnVersion: {
      name: 'injectNetworkInformation',
      importPath: '@angular-helpers/browser-web-apis/sensors',
      returnType: 'NetworkInformationRef',
      description:
        'Provides network state as reactive signals. Updates automatically on online/offline events and connection changes without any subscription management.',
      fields: [
        {
          name: 'online',
          type: 'Signal<boolean>',
          description: 'True when the browser has network connectivity.',
        },
        {
          name: 'effectiveType',
          type: "Signal<'slow-2g' | '2g' | '3g' | '4g' | undefined>",
          description: 'Estimated connection quality (Chromium-only).',
        },
        {
          name: 'downlink',
          type: 'Signal<number | undefined>',
          description: 'Estimated downlink bandwidth in Mbps.',
        },
        {
          name: 'rtt',
          type: 'Signal<number | undefined>',
          description: 'Estimated round-trip time in milliseconds.',
        },
        {
          name: 'snapshot',
          type: 'Signal<NetworkInformation>',
          description: 'Full network state snapshot signal.',
        },
      ],
      example: `import { Component } from '@angular/core';
import { injectNetworkInformation } from '@angular-helpers/browser-web-apis/sensors';

@Component({
  selector: 'app-network-information-fn-demo',
  template: \`<p>@if (!net.online()) { <offline-banner /> }</p>\`,
})
export class OfflineBannerComponent {
  protected net = injectNetworkInformation();

}`,
    },
  },
  {
    id: 'server-sent-events',
    name: 'ServerSentEventsService',
    symbolKind: 'service',
    description:
      'Manages Server-Sent Events (SSE) connections. Supports typed message streams, custom event types, and multiple concurrent connections identified by URL.',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/realtime',
    requiresSecureContext: false,
    browserSupport: 'All modern browsers',
    ssrSupport: 'browser-only',
    notes: [
      'EventSource connections are automatically closed on component destroy.',
      'Use disconnect(url) to close a specific connection manually.',
    ],
    category: 'network',
    methods: [
      {
        name: 'connect',
        signature: 'connect(url: string | URL, config: SSEConfig<T>): Observable<SSEMessage<T>>',
        description:
          'Opens an EventSource connection to the given URL and emits parsed SSEMessage<T> events.',
        returns: 'Observable<SSEMessage<T>>',
      },
      {
        name: 'disconnect',
        signature: 'disconnect(url: string | URL): void',
        description: 'Closes the active EventSource connection for the specified URL.',
        returns: 'void',
      },
      {
        name: 'disconnectAll',
        signature: 'disconnectAll(): void',
        description: 'Closes all active EventSource connections managed by the service.',
        returns: 'void',
      },
      {
        name: 'getState',
        signature: 'getState(url: string | URL): SSEConnectionState',
        description: 'Returns the current SSEConnectionState for the specified URL.',
        returns: 'SSEConnectionState',
      },
      {
        name: 'getActiveConnections',
        signature: 'getActiveConnections(): string[]',
        description: 'Returns an array of URLs for all currently open EventSource connections.',
        returns: 'string[]',
      },
    ],
    example: `import { Component, inject, signal } from '@angular/core';
import { ServerSentEventsService } from '@angular-helpers/browser-web-apis/realtime';

@Component({
  selector: 'app-server-sent-events-demo',
  providers: [ServerSentEventsService],
  template: \`<section><h2>ServerSentEventsService</h2></section>\`,
})
export class LiveFeedComponent {
  private sse = inject(ServerSentEventsService);
  messages = signal<string[]>([]);

  connect() {
    this.sse.connect<string>('https://api.example.com/events')
      .subscribe(msg => {
        this.messages.update(list => [...list, String(msg.data)]);
      });
  }

  disconnect() {
    this.sse.disconnect('https://api.example.com/events');
  }
}`,
  },
  {
    id: 'web-transport',
    name: 'injectWebTransportResource',
    symbolKind: 'function',
    apiName: 'WebTransport (Signal Resource)',
    description:
      'Provides modern, low-latency, HTTP/3 & QUIC multiplexed stream and datagram transport via Angular Signal rxResource().',
    scope: 'provided',
    importPath: '@angular-helpers/browser-web-apis/realtime',
    requiresSecureContext: true,
    browserSupport: 'Chrome ✓ · Edge ✓ · Safari (Experimental) · Firefox (Partial)',
    ssrSupport: 'browser-only',
    notes: [
      'Requires HTTP/3 & QUIC enabled server.',
      'Supports datagrams (unreliable) and multiplexed streams (reliable).',
      'Integrates with rxResource() and DestroyRef for automatic cleanup.',
    ],
    category: 'network',
    methods: [
      {
        name: 'isSupported',
        signature: 'isSupported(): boolean',
        description: 'Returns true when the browser supports the WebTransport API.',
        returns: 'boolean',
      },
      {
        name: 'connect',
        signature: 'connect(url: string | URL, options?: WebTransportOptions): Promise<void>',
        description:
          'Establishes a WebTransport session to the given URL and resolves once the connection is ready.',
        returns: 'Promise<void>',
      },
      {
        name: 'sendDatagram',
        signature: 'sendDatagram(data: Uint8Array | ArrayBuffer): Promise<void>',
        description:
          'Sends an unreliable, low-latency datagram payload over the active WebTransport session.',
        returns: 'Promise<void>',
      },
      {
        name: 'createUnidirectionalStream',
        signature: 'createUnidirectionalStream(): Promise<WritableStream<Uint8Array>>',
        description:
          'Opens a new client-initiated unidirectional WritableStream<Uint8Array> on the active session.',
        returns: 'Promise<WritableStream<Uint8Array>>',
      },
      {
        name: 'createBidirectionalStream',
        signature: 'createBidirectionalStream(): Promise<WebTransportBidirectionalStream>',
        description:
          'Opens a new client-initiated WebTransportBidirectionalStream on the active session.',
        returns: 'Promise<WebTransportBidirectionalStream>',
      },
      {
        name: 'close',
        signature: 'close(closeInfo?: WebTransportCloseInfo): void',
        description:
          'Closes the active WebTransport session with optional close code and reason metadata.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { injectWebTransportResource } from '@angular-helpers/browser-web-apis/realtime';

@Component({
  selector: 'app-web-transport-demo',
  template: \`
    <p>Status: {{ wt.status() }}</p>
    <p>Datagram: {{ wt.datagram() }}</p>
    <button (click)="send()">Send Datagram</button>
  \`,
})
export class RealtimeComponent {
  readonly url = signal('https://example.com/webtransport');
  readonly wt = injectWebTransportResource(this.url);

  async send() {
    await this.wt.sendDatagram(new TextEncoder().encode('Hello WebTransport!'));
  }
}`,
  },
];
