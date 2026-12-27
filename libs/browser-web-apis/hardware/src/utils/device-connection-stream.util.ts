import { Observable, throwError } from 'rxjs';

interface DeviceEventTargetLike {
  addEventListener?(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener?(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

type DeviceConnectionEventType = 'connect' | 'disconnect';

interface DeviceConnectionStreamOptions<TDevice, TEvent> {
  isSupported: () => boolean;
  target: DeviceEventTargetLike | undefined;
  unsupportedMessage: string;
  listenerUnsupportedMessage: string;
  extractDevice: (event: Event) => TDevice | undefined;
  mapEvent: (type: DeviceConnectionEventType, device: TDevice) => TEvent;
  createError?: (message: string) => Error;
}

/**
 * Shared internal helper for Web Serial / WebHID connect & disconnect streams.
 */
export function createDeviceConnectionStream<TDevice, TEvent>(
  options: DeviceConnectionStreamOptions<TDevice, TEvent>,
): Observable<TEvent> {
  const makeError = options.createError ?? ((message: string) => new Error(message));

  if (!options.isSupported()) {
    return throwError(() => makeError(options.unsupportedMessage));
  }

  const { target } = options;
  if (!target || typeof target.addEventListener !== 'function') {
    return throwError(() => makeError(options.listenerUnsupportedMessage));
  }

  return new Observable<TEvent>((subscriber) => {
    const createHandler = (type: DeviceConnectionEventType) => (event: Event) => {
      const device = options.extractDevice(event) ?? (event.target as unknown as TDevice);
      subscriber.next(options.mapEvent(type, device));
    };

    const connectHandler = createHandler('connect');
    const disconnectHandler = createHandler('disconnect');

    target.addEventListener?.('connect', connectHandler);
    target.addEventListener?.('disconnect', disconnectHandler);

    return () => {
      target.removeEventListener?.('connect', connectHandler);
      target.removeEventListener?.('disconnect', disconnectHandler);
    };
  });
}
