import { describe, it, expect, vi } from 'vitest';
import { firstValueFrom } from 'rxjs';
import { createDeviceConnectionStream } from './device-connection-stream.util';

interface MockDevice {
  id: string;
}

interface MockConnectionEvent {
  type: 'connect' | 'disconnect';
  device: MockDevice;
}

describe('createDeviceConnectionStream', () => {
  it('emits connect and disconnect events and removes listeners on teardown', () => {
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    const target = {
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.set(type, listener);
      }),
      removeEventListener: vi.fn(),
    };

    const emitted: MockConnectionEvent[] = [];
    const sub = createDeviceConnectionStream<MockDevice, MockConnectionEvent>({
      isSupported: () => true,
      target,
      unsupportedMessage: 'API not supported',
      listenerUnsupportedMessage: 'Listener not supported',
      extractDevice: (event) => (event as Event & { device?: MockDevice }).device,
      mapEvent: (type, device) => ({ type, device }),
    }).subscribe((event) => emitted.push(event));

    const dev1: MockDevice = { id: 'dev-1' };
    const dev2: MockDevice = { id: 'dev-2' };

    const connectListener = listeners.get('connect') as (e: Event) => void;
    const disconnectListener = listeners.get('disconnect') as (e: Event) => void;

    connectListener({ device: dev1 } as unknown as Event);
    disconnectListener({ device: dev2 } as unknown as Event);

    expect(emitted).toEqual([
      { type: 'connect', device: dev1 },
      { type: 'disconnect', device: dev2 },
    ]);

    sub.unsubscribe();

    expect(target.removeEventListener).toHaveBeenCalledWith('connect', connectListener);
    expect(target.removeEventListener).toHaveBeenCalledWith('disconnect', disconnectListener);
  });

  it('falls back to event.target when extractDevice returns undefined', () => {
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    const target = {
      addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.set(type, listener);
      }),
      removeEventListener: vi.fn(),
    };

    const emitted: MockConnectionEvent[] = [];
    const sub = createDeviceConnectionStream<MockDevice, MockConnectionEvent>({
      isSupported: () => true,
      target,
      unsupportedMessage: 'API not supported',
      listenerUnsupportedMessage: 'Listener not supported',
      extractDevice: () => undefined,
      mapEvent: (type, device) => ({ type, device }),
    }).subscribe((event) => emitted.push(event));

    const fallbackDevice: MockDevice = { id: 'target-dev' };
    const connectListener = listeners.get('connect') as (e: Event) => void;
    const disconnectListener = listeners.get('disconnect') as (e: Event) => void;

    connectListener({ target: fallbackDevice } as unknown as Event);
    disconnectListener({ target: fallbackDevice } as unknown as Event);

    expect(emitted).toEqual([
      { type: 'connect', device: fallbackDevice },
      { type: 'disconnect', device: fallbackDevice },
    ]);

    sub.unsubscribe();
  });

  it('returns an error observable when isSupported returns false', async () => {
    const createError = vi.fn((message: string) => new Error(`custom: ${message}`));
    const stream$ = createDeviceConnectionStream<MockDevice, MockConnectionEvent>({
      isSupported: () => false,
      target: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      unsupportedMessage: 'Web Serial API not supported',
      listenerUnsupportedMessage: 'Web Serial event listening is not supported',
      extractDevice: () => undefined,
      mapEvent: (type, device) => ({ type, device }),
      createError,
    });

    await expect(firstValueFrom(stream$)).rejects.toThrow('custom: Web Serial API not supported');
    expect(createError).toHaveBeenCalledWith('Web Serial API not supported');
  });

  it('returns an error observable when target is missing or has no addEventListener', async () => {
    const missingTarget$ = createDeviceConnectionStream<MockDevice, MockConnectionEvent>({
      isSupported: () => true,
      target: undefined,
      unsupportedMessage: 'WebHID API not supported',
      listenerUnsupportedMessage: 'WebHID event listening is not supported',
      extractDevice: () => undefined,
      mapEvent: (type, device) => ({ type, device }),
    });

    await expect(firstValueFrom(missingTarget$)).rejects.toThrow(
      'WebHID event listening is not supported',
    );

    const noListenerTarget$ = createDeviceConnectionStream<MockDevice, MockConnectionEvent>({
      isSupported: () => true,
      target: {},
      unsupportedMessage: 'WebHID API not supported',
      listenerUnsupportedMessage: 'WebHID event listening is not supported',
      extractDevice: () => undefined,
      mapEvent: (type, device) => ({ type, device }),
    });

    await expect(firstValueFrom(noListenerTarget$)).rejects.toThrow(
      'WebHID event listening is not supported',
    );
  });
});
