import { Injectable } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';
import { createDeviceConnectionStream } from '../utils/device-connection-stream.util';

export interface SerialPortFilter {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: string | number;
}

export interface SerialPortRequestOptions {
  filters?: SerialPortFilter[];
}

export type ParityType = 'none' | 'even' | 'odd';
export type FlowControlType = 'none' | 'hardware';

export interface SerialOptions {
  baudRate: number;
  dataBits?: 7 | 8;
  stopBits?: 1 | 2;
  parity?: ParityType;
  bufferSize?: number;
  flowControl?: FlowControlType;
}

export interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
  bluetoothServiceClassId?: string;
}

export interface SerialPort extends EventTarget {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: SerialOptions): Promise<void>;
  close(): Promise<void>;
  getInfo(): SerialPortInfo;
  forget?(): Promise<void>;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void;
}

export interface SerialConnectionEvent {
  type: 'connect' | 'disconnect';
  port: SerialPort;
}

export interface SerialNavigator extends Navigator {
  serial?: {
    requestPort(options?: SerialPortRequestOptions): Promise<SerialPort>;
    getPorts(): Promise<SerialPort[]>;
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
  };
}

interface ActiveSerialReader {
  cancel: () => void;
  released: Promise<void>;
}

@Injectable({
  providedIn: 'root',
})
export class WebSerialService extends BrowserApiBaseService {
  private readonly activeReaders = new WeakMap<SerialPort, Set<ActiveSerialReader>>();

  protected override getApiName(): string {
    return 'web-serial';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'webSerial';
  }

  private get serialApi(): SerialNavigator['serial'] | undefined {
    return this.navigator ? (this.navigator as SerialNavigator).serial : undefined;
  }

  /**
   * Requests a serial port from the user.
   */
  async requestPort(options?: SerialPortRequestOptions): Promise<SerialPort> {
    this.ensureSupported();
    const api = this.serialApi;
    if (!api || typeof api.requestPort !== 'function') {
      throw this.createError('Web Serial requestPort is not supported');
    }
    return api.requestPort(options);
  }

  /**
   * Gets a list of serial ports the user has already granted access to.
   */
  async getPorts(): Promise<SerialPort[]> {
    this.ensureSupported();
    const api = this.serialApi;
    if (!api || typeof api.getPorts !== 'function') {
      return [];
    }
    return api.getPorts();
  }

  /**
   * Opens the serial port with the specified configuration options.
   */
  async openPort(port: SerialPort, options: SerialOptions): Promise<void> {
    this.ensureSupported();
    if (!port || typeof port.open !== 'function') {
      throw this.createError('Invalid serial port');
    }
    await port.open(options);
  }

  /**
   * Closes the serial port after cancelling any active readers and awaiting lock release.
   */
  async closePort(port: SerialPort): Promise<void> {
    this.ensureSupported();
    if (!port || typeof port.close !== 'function') {
      throw this.createError('Invalid serial port');
    }

    const activeReaders = this.activeReaders.get(port);
    if (activeReaders && activeReaders.size > 0) {
      const pendingReaders = [...activeReaders];
      for (const entry of pendingReaders) {
        entry.cancel();
      }
      await Promise.allSettled(pendingReaders.map((entry) => entry.released));
    }

    await port.close();
  }

  /**
   * Streams incoming binary data from an open serial port.
   */
  read(port: SerialPort): Observable<Uint8Array> {
    if (!this.isSupported()) {
      return throwError(() => this.createError('Web Serial API not supported'));
    }

    return new Observable<Uint8Array>((subscriber) => {
      if (!port.readable) {
        subscriber.error(this.createError('Serial port is not readable (must be opened first)'));
        return;
      }

      let reader: ReadableStreamDefaultReader<Uint8Array>;
      try {
        reader = port.readable.getReader();
      } catch (err) {
        subscriber.error(err);
        return;
      }

      let closed = false;
      let cancelPromise: Promise<void> | null = null;
      let resolveReleased!: () => void;
      const released = new Promise<void>((resolve) => {
        resolveReleased = resolve;
      });

      const cancelReader = () => {
        if (closed) {
          return;
        }
        closed = true;
        try {
          cancelPromise = Promise.resolve(reader.cancel())
            .then(() => undefined)
            .catch(() => undefined);
        } catch {
          // Ignore synchronous cancellation errors on teardown
        }
      };

      let portReaders = this.activeReaders.get(port);
      if (!portReaders) {
        portReaders = new Set<ActiveSerialReader>();
        this.activeReaders.set(port, portReaders);
      }
      const readerEntry: ActiveSerialReader = { cancel: cancelReader, released };
      portReaders.add(readerEntry);

      const readLoop = async () => {
        try {
          while (!closed) {
            const { value, done } = await reader.read();
            if (done) {
              break;
            }
            if (value && !closed) {
              subscriber.next(value);
            }
          }
          if (!closed) {
            subscriber.complete();
          }
        } catch (err) {
          if (!closed) {
            subscriber.error(err);
          }
        } finally {
          if (cancelPromise) {
            await cancelPromise;
          }
          try {
            reader.releaseLock();
          } catch {
            // Reader lock might already be released
          }
          portReaders.delete(readerEntry);
          if (portReaders.size === 0) {
            this.activeReaders.delete(port);
          }
          resolveReleased();
        }
      };

      void readLoop();

      return () => {
        cancelReader();
      };
    });
  }

  /**
   * Writes data to an open serial port.
   */
  async write(port: SerialPort, data: BufferSource | Uint8Array | string): Promise<void> {
    this.ensureSupported();
    if (!port || !port.writable) {
      throw this.createError('Serial port is not writable (must be opened first)');
    }

    const chunk = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const writer = port.writable.getWriter();
    try {
      await writer.write(chunk as Uint8Array);
    } finally {
      writer.releaseLock();
    }
  }

  /**
   * Observes serial port connection and disconnection events.
   */
  watchPorts(): Observable<SerialConnectionEvent> {
    return createDeviceConnectionStream<SerialPort, SerialConnectionEvent>({
      isSupported: () => this.isSupported(),
      target: this.serialApi,
      unsupportedMessage: 'Web Serial API not supported',
      listenerUnsupportedMessage: 'Web Serial event listening is not supported',
      extractDevice: (event) => (event as Event & { port?: SerialPort }).port,
      mapEvent: (type, port) => ({ type, port }),
      createError: (message) => this.createError(message),
    });
  }
}
