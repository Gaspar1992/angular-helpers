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
});
