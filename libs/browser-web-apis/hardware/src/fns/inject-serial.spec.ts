import '@angular/compiler';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PLATFORM_ID,
  EnvironmentInjector,
  createEnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { injectSerial, type SerialRef } from './inject-serial';
import { WebSerialService, type SerialPort } from '../services/web-serial.service';

describe('injectSerial', () => {
  let mockService: any;

  beforeEach(() => {
    mockService = {
      isSupported: vi.fn().mockReturnValue(true),
      requestPort: vi.fn(),
      openPort: vi.fn(),
      closePort: vi.fn(),
      write: vi.fn(),
      read: vi.fn(),
    };
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectSerial()).toThrow(/injectSerial/);
  });

  it('should report isSupported as false on server platform and reject operations', async () => {
    mockService.isSupported.mockReturnValue(false);
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: WebSerialService, useValue: mockService },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectSerial();
      expect(ref.isSupported()).toBe(false);

      const mockPort = {} as SerialPort;
      expect(await ref.requestPort()).toBeNull();
      expect(ref.error()?.message).toContain('not supported');

      expect(await ref.open({ baudRate: 9600 }, mockPort)).toBe(false);
      expect(ref.error()?.message).toContain('not supported');
    });
  });

  it('should handle missing port and service errors across operations', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WebSerialService, useValue: mockService },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectSerial();
      await new Promise((r) => queueMicrotask(r));
      expect(ref.isSupported()).toBe(true);

      // Operations when no port is available
      expect(await ref.open({ baudRate: 9600 })).toBe(false);
      expect(ref.error()?.message).toContain('No SerialPort available to open');

      expect(await ref.write('hello')).toBe(false);
      expect(ref.error()?.message).toContain('No SerialPort available to write');

      mockService.read.mockReturnValue(of());
      ref.readStream();
      expect(mockService.read).toHaveBeenCalledWith({ readable: null });

      // Service errors on requestPort, open, close, write
      mockService.requestPort.mockRejectedValueOnce(new Error('port request failed'));
      expect(await ref.requestPort()).toBeNull();
      expect(ref.error()?.message).toBe('port request failed');

      const customPort = {} as SerialPort;
      mockService.openPort.mockRejectedValueOnce(new Error('open failed'));
      expect(await ref.open({ baudRate: 9600 }, customPort)).toBe(false);
      expect(ref.error()?.message).toBe('open failed');

      mockService.write.mockRejectedValueOnce(new Error('write failed'));
      expect(await ref.write('data')).toBe(false);
      expect(ref.error()?.message).toBe('write failed');

      mockService.closePort.mockRejectedValueOnce(new Error('close failed'));
      await ref.close();
      expect(ref.error()?.message).toBe('close failed');
    });
  });

  it('should request port, open, write, read stream, handle stream error, and close', async () => {
    const mockPort = {} as SerialPort;
    const chunk = new Uint8Array([0xde, 0xad]);
    mockService.requestPort.mockResolvedValue(mockPort);
    mockService.openPort.mockResolvedValue(undefined);
    mockService.closePort.mockResolvedValue(undefined);
    mockService.write.mockResolvedValue(undefined);
    mockService.read.mockReturnValue(of(chunk));

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WebSerialService, useValue: mockService },
      ],
    });

    await TestBed.runInInjectionContext(async () => {
      const ref = injectSerial();
      await new Promise((r) => queueMicrotask(r));

      const port = await ref.requestPort();
      expect(port).toBe(mockPort);

      expect(await ref.open({ baudRate: 115200 })).toBe(true);
      expect(ref.isOpen()).toBe(true);

      expect(await ref.write('test data')).toBe(true);

      let emittedChunk: Uint8Array | null = null;
      ref.readStream().subscribe((data) => {
        emittedChunk = data;
      });
      expect(emittedChunk).toBe(chunk);
      expect(ref.data()).toBe(chunk);

      const readError = new Error('Stream read error');
      mockService.read.mockReturnValueOnce(throwError(() => readError));
      ref.readStream().subscribe({ error: () => {} });
      expect(ref.error()).toBe(readError);

      await ref.close();
      expect(ref.isOpen()).toBe(false);
    });
  });

  it('should close open port on DestroyRef onDestroy', async () => {
    const mockPort = {} as SerialPort;
    mockService.requestPort.mockResolvedValue(mockPort);
    mockService.openPort.mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WebSerialService, useValue: mockService },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let ref: any;

    runInInjectionContext(childInjector, () => {
      ref = injectSerial();
    });

    await new Promise((r) => queueMicrotask(r));
    await ref.requestPort();
    await ref.open({ baudRate: 9600 });

    childInjector.destroy();
    expect(mockService.closePort).toHaveBeenCalledWith(mockPort);
  });

  it('should cancel concurrent readStream subscribers on close and DestroyRef destroy', async () => {
    const mockPort = {} as SerialPort;
    const source$ = new Subject<Uint8Array>();
    const teardownSpy = vi.fn();

    mockService.requestPort.mockResolvedValue(mockPort);
    mockService.openPort.mockResolvedValue(undefined);
    mockService.closePort.mockResolvedValue(undefined);
    mockService.read.mockImplementation(
      () =>
        new Observable<Uint8Array>((subscriber) => {
          const sub = source$.subscribe(subscriber);
          return () => {
            teardownSpy();
            sub.unsubscribe();
          };
        }),
    );

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WebSerialService, useValue: mockService },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let ref!: SerialRef;

    runInInjectionContext(childInjector, () => {
      ref = injectSerial();
    });

    await ref.requestPort();
    await ref.open({ baudRate: 9600 });

    let completedA = false;
    let completedB = false;
    ref.readStream().subscribe({
      complete: () => {
        completedA = true;
      },
    });
    ref.readStream().subscribe({
      complete: () => {
        completedB = true;
      },
    });

    await ref.close();
    expect(completedA).toBe(true);
    expect(completedB).toBe(true);
    expect(teardownSpy).toHaveBeenCalledTimes(2);

    // Subscribe again and verify DestroyRef teardown cancels active streams too
    let completedC = false;
    ref.readStream().subscribe({
      complete: () => {
        completedC = true;
      },
    });

    childInjector.destroy();
    expect(completedC).toBe(true);
    expect(teardownSpy).toHaveBeenCalledTimes(3);
  });

  it('should unlock port.readable before closing port when readStream is active with real WebSerialService', async () => {
    const callOrder: string[] = [];
    let locked = false;
    let resolveRead!: (result: { value?: Uint8Array; done: boolean }) => void;

    const mockReader = {
      read: vi.fn(
        () =>
          new Promise<{ value?: Uint8Array; done: boolean }>((resolve) => {
            resolveRead = resolve;
          }),
      ),
      cancel: vi.fn().mockImplementation(async () => {
        callOrder.push('cancel');
        resolveRead({ value: undefined, done: true });
      }),
      releaseLock: vi.fn().mockImplementation(() => {
        locked = false;
        callOrder.push('releaseLock');
      }),
    };

    const mockPort = {
      readable: {
        getReader: vi.fn().mockImplementation(() => {
          locked = true;
          return mockReader;
        }),
      },
      open: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockImplementation(async () => {
        if (locked) {
          throw new TypeError('Cannot close a locked stream');
        }
        callOrder.push('close');
      }),
    } as unknown as SerialPort;

    vi.stubGlobal('navigator', {
      serial: {
        requestPort: vi.fn().mockResolvedValue(mockPort),
        getPorts: vi.fn().mockResolvedValue([]),
      },
    });
    vi.stubGlobal('isSecureContext', true);

    try {
      TestBed.configureTestingModule({
        providers: [WebSerialService, { provide: PLATFORM_ID, useValue: 'browser' }],
      });

      await TestBed.runInInjectionContext(async () => {
        const ref = injectSerial();
        await ref.requestPort();
        await ref.open({ baudRate: 115200 });

        let completed = false;
        ref.readStream().subscribe({
          complete: () => {
            completed = true;
          },
        });

        await ref.close();
        expect(completed).toBe(true);
        expect(ref.error()).toBeNull();
        expect(ref.isOpen()).toBe(false);
        expect(callOrder).toEqual(['cancel', 'releaseLock', 'close']);
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('should catch async closePort rejection on DestroyRef destroy without unhandled rejection', async () => {
    const mockPort = {} as SerialPort;
    mockService.requestPort.mockResolvedValue(mockPort);
    mockService.openPort.mockResolvedValue(undefined);
    mockService.closePort.mockRejectedValue(new Error('port already disconnected'));

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WebSerialService, useValue: mockService },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector([], parentInjector);
    let ref!: SerialRef;

    runInInjectionContext(childInjector, () => {
      ref = injectSerial();
    });

    await ref.requestPort();
    await ref.open({ baudRate: 9600 });

    childInjector.destroy();
    await new Promise((r) => setTimeout(r, 0));

    expect(mockService.closePort).toHaveBeenCalledWith(mockPort);
  });

  it('should rollback requestPort and open when disposed mid-flight without updating signals', async () => {
    const mockPort = {} as SerialPort;
    let resolveRequest!: (port: SerialPort) => void;
    let resolveOpen!: () => void;

    mockService.requestPort.mockImplementation(
      () =>
        new Promise<SerialPort>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    mockService.openPort.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveOpen = resolve;
        }),
    );
    mockService.closePort.mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        { provide: WebSerialService, useValue: mockService },
      ],
    });

    const parentInjector = TestBed.inject(EnvironmentInjector);

    // 1. Mid-flight requestPort
    const injectorA = createEnvironmentInjector([], parentInjector);
    let refA!: SerialRef;
    runInInjectionContext(injectorA, () => {
      refA = injectSerial();
    });

    const pendingRequest = refA.requestPort();
    injectorA.destroy();
    resolveRequest(mockPort);

    expect(await pendingRequest).toBeNull();
    expect(refA.port()).toBeNull();
    expect(refA.error()).toBeNull();
    expect(mockService.closePort).toHaveBeenCalledWith(mockPort);

    // 2. Mid-flight open
    mockService.closePort.mockClear();
    const injectorB = createEnvironmentInjector([], parentInjector);
    let refB!: SerialRef;
    runInInjectionContext(injectorB, () => {
      refB = injectSerial();
    });

    const pendingOpen = refB.open({ baudRate: 9600 }, mockPort);
    injectorB.destroy();
    resolveOpen();

    expect(await pendingOpen).toBe(false);
    expect(refB.isOpen()).toBe(false);
    expect(refB.error()).toBeNull();
    expect(mockService.closePort).toHaveBeenCalledWith(mockPort);
  });
});
