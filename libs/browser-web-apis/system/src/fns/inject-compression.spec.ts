import { TestBed } from '@angular/core/testing';
import { createEnvironmentInjector, EnvironmentInjector, PLATFORM_ID } from '@angular/core';
import {
  ReadableStream as NodeReadableStream,
  WritableStream as NodeWritableStream,
} from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectCompression } from './inject-compression';

function createPassThroughStreamClass(): new (format: string) => GenericTransformStream {
  return class MockTransformStream implements GenericTransformStream {
    readonly readable: ReadableStream<Uint8Array>;
    readonly writable: WritableStream<Uint8Array>;

    constructor(_format: string) {
      let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
      this.readable = new NodeReadableStream<Uint8Array>({
        start(controller) {
          controllerRef = controller as unknown as ReadableStreamDefaultController<Uint8Array>;
        },
      }) as unknown as ReadableStream<Uint8Array>;
      this.writable = new NodeWritableStream<Uint8Array>({
        write(chunk) {
          controllerRef.enqueue(chunk);
        },
        close() {
          controllerRef.close();
        },
      }) as unknown as WritableStream<Uint8Array>;
    }
  };
}

describe('injectCompression', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('should throw when called outside injection context', () => {
    expect(() => injectCompression()).toThrow(/injectCompression/);
  });

  it('should compress and decompress bytes and strings in browser environment', async () => {
    const MockStream = createPassThroughStreamClass();
    vi.stubGlobal('CompressionStream', MockStream);
    vi.stubGlobal('DecompressionStream', MockStream);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const cmp = injectCompression();
      expect(cmp.isSupported()).toBe(true);
      expect(cmp.busy()).toBe(false);
      expect(cmp.error()).toBeNull();

      const input = new Uint8Array([10, 20, 30]);
      const compressed = await cmp.compress(input, 'gzip');
      expect(Array.from(compressed)).toEqual([10, 20, 30]);
      expect(cmp.busy()).toBe(false);

      const decompressed = await cmp.decompress(compressed.buffer, 'gzip');
      expect(Array.from(decompressed)).toEqual([10, 20, 30]);

      const compressedStr = await cmp.compressString('hello angular', 'deflate');
      const roundTrip = await cmp.decompressString(compressedStr, 'deflate');
      expect(roundTrip).toBe('hello angular');
    });
  });

  it('should capture errors when CompressionStream throws', async () => {
    const FailingStream = class {
      constructor() {
        throw new Error('unsupported format');
      }
    };
    vi.stubGlobal('CompressionStream', FailingStream);
    vi.stubGlobal('DecompressionStream', FailingStream);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const cmp = injectCompression();
      await expect(cmp.compress(new Uint8Array([1]))).rejects.toThrow('unsupported format');
      expect(cmp.error()).toBe('unsupported format');
      expect(cmp.busy()).toBe(false);

      await expect(cmp.decompress(new Uint8Array([1]))).rejects.toThrow('unsupported format');
      expect(cmp.error()).toBe('unsupported format');
      expect(cmp.busy()).toBe(false);
    });
  });

  it('should be SSR-safe on server platform and support custom injector', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'server' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const cmp = injectCompression({ injector: child });
    expect(cmp.isSupported()).toBe(false);
    await expect(cmp.compressString('test')).rejects.toThrow(/not supported/);
    expect(cmp.error()).toContain('not supported');
    await expect(cmp.decompressString(new Uint8Array([1]))).rejects.toThrow(/not supported/);

    child.destroy();
  });

  it('should use distinct fallback error messages when non-Error values are thrown', async () => {
    const NonErrorStream = class {
      constructor() {
        throw 'non-error failure';
      }
    };
    vi.stubGlobal('CompressionStream', NonErrorStream);
    vi.stubGlobal('DecompressionStream', NonErrorStream);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const cmp = injectCompression();

      await expect(cmp.compress(new Uint8Array([1]))).rejects.toBe('non-error failure');
      expect(cmp.error()).toBe('Compression failed');
      expect(cmp.busy()).toBe(false);

      await expect(cmp.decompress(new Uint8Array([1]))).rejects.toBe('non-error failure');
      expect(cmp.error()).toBe('Decompression failed');
      expect(cmp.busy()).toBe(false);
    });
  });

  it('should assemble multiple chunks emitted by the transform stream', async () => {
    class MultiChunkTransformStream implements GenericTransformStream {
      readonly readable: ReadableStream<Uint8Array>;
      readonly writable: WritableStream<Uint8Array>;

      constructor(_format: string) {
        let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
        this.readable = new NodeReadableStream<Uint8Array>({
          start(controller) {
            controllerRef = controller as unknown as ReadableStreamDefaultController<Uint8Array>;
          },
        }) as unknown as ReadableStream<Uint8Array>;
        this.writable = new NodeWritableStream<Uint8Array>({
          write(chunk) {
            const bytes = new Uint8Array(chunk);
            const mid = Math.ceil(bytes.byteLength / 2);
            controllerRef.enqueue(bytes.slice(0, mid));
            controllerRef.enqueue(bytes.slice(mid));
          },
          close() {
            controllerRef.close();
          },
        }) as unknown as WritableStream<Uint8Array>;
      }
    }

    vi.stubGlobal('CompressionStream', MultiChunkTransformStream);
    vi.stubGlobal('DecompressionStream', MultiChunkTransformStream);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    await TestBed.runInInjectionContext(async () => {
      const cmp = injectCompression();
      const input = new Uint8Array([1, 2, 3, 4, 5, 6]);
      const result = await cmp.compress(input.buffer, 'gzip');
      expect(Array.from(result)).toEqual([1, 2, 3, 4, 5, 6]);
    });
  });

  it('should suppress signal updates after injector is destroyed', async () => {
    let releaseStream!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseStream = resolve;
    });

    class DeferredFailingStream implements GenericTransformStream {
      readonly readable: ReadableStream<Uint8Array>;
      readonly writable: WritableStream<Uint8Array>;

      constructor(_format: string) {
        let controllerRef!: ReadableStreamDefaultController<Uint8Array>;
        this.readable = new NodeReadableStream<Uint8Array>({
          start(controller) {
            controllerRef = controller as unknown as ReadableStreamDefaultController<Uint8Array>;
          },
        }) as unknown as ReadableStream<Uint8Array>;
        this.writable = new NodeWritableStream<Uint8Array>({
          async write() {
            await gate;
            controllerRef.error(new Error('stream failed after destroy'));
          },
        }) as unknown as WritableStream<Uint8Array>;
      }
    }

    vi.stubGlobal('CompressionStream', DeferredFailingStream);
    vi.stubGlobal('DecompressionStream', DeferredFailingStream);

    TestBed.configureTestingModule({
      providers: [{ provide: PLATFORM_ID, useValue: 'browser' }],
    });

    const parent = TestBed.inject(EnvironmentInjector);
    const child = createEnvironmentInjector([], parent);

    const cmp = injectCompression({ injector: child });
    const pending = cmp.compress(new Uint8Array([1, 2]));
    expect(cmp.busy()).toBe(true);
    expect(cmp.error()).toBeNull();

    child.destroy();
    releaseStream();

    await expect(pending).rejects.toThrow('stream failed after destroy');
    expect(cmp.error()).toBeNull();
    expect(cmp.busy()).toBe(true);

    const unsupportedChild = createEnvironmentInjector([], parent);
    vi.stubGlobal('CompressionStream', undefined);
    const unsupportedCmp = injectCompression({ injector: unsupportedChild });
    unsupportedChild.destroy();

    await expect(unsupportedCmp.compress(new Uint8Array([1]))).rejects.toThrow(/not supported/);
    expect(unsupportedCmp.error()).toBeNull();
    expect(unsupportedCmp.busy()).toBe(false);
  });
});
