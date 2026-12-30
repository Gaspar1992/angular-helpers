// Realtime & messaging services
export {
  WebSocketService,
  type WebSocketMessage,
  type WebSocketStatusV2,
  type WebSocketClientConfig,
  WebSocketClient,
} from './services/web-socket.service';
export {
  type WebSocketBufferOverflowPolicy,
  type WebSocketRawPayload,
  type WebSocketState,
  type WebSocketRequestOptions,
} from './clients/web-socket.client';
export {
  WebTransportService,
  type WebTransportState,
  type WebTransportOptions,
  type WebTransportCloseInfo,
  type WebTransportHash,
  type WebTransportBidirectionalStream,
} from './services/web-transport.service';
export {
  ServerSentEventsService,
  type SSEConnectionState,
  type SSEMessage,
  type SSEConfig,
  type SSEAutoReconnectOptions,
  type SSESerializer,
} from './services/server-sent-events.service';
export { BroadcastChannelService } from './services/broadcast-channel.service';
export {
  WebWorkerService,
  type WorkerMessage,
  type WorkerStatus,
  type WorkerTask,
  type WorkerRequestOptions,
} from './services/web-worker.service';

// Signal inject* functions
export {
  injectWebTransportResource,
  injectWebTransport,
  type WebTransportResourceRef,
  type WebTransportResourceOptions,
  type WebTransportSessionInfo,
  type WebTransportStatus,
} from './fns/inject-web-transport-resource';
export * from './fns/inject-broadcast-channel';
export * from './fns/inject-server-sent-events';
export * from './fns/inject-web-socket';

// Providers
export { provideWebSocket } from './providers/web-socket';
export {
  provideWebTransport,
  WEB_TRANSPORT_SUPPORTED,
  WEB_TRANSPORT_TOKEN,
} from './providers/web-transport';
export { provideServerSentEvents } from './providers/server-sent-events';
export { provideBroadcastChannel } from './providers/broadcast-channel';
export { provideWebWorker } from './providers/web-worker';
