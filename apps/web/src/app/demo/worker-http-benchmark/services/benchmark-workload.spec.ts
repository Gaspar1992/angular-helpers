import { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  __getSpinSink,
  burnCpu,
  generatePayload,
  simulateBenchmarkResponse,
} from './benchmark-workload';

const CHUNK_SIZE = 256 * 1024;

let originalReadableStream: typeof globalThis.ReadableStream | undefined;

beforeAll(() => {
  originalReadableStream = globalThis.ReadableStream;
  if (typeof globalThis.ReadableStream === 'undefined') {
    Object.defineProperty(globalThis, 'ReadableStream', {
      value: NodeReadableStream,
      configurable: true,
      writable: true,
    });
  }
});

afterAll(() => {
  if (originalReadableStream === undefined) {
    Reflect.deleteProperty(globalThis, 'ReadableStream');
  } else {
    Object.defineProperty(globalThis, 'ReadableStream', {
      value: originalReadableStream,
      configurable: true,
      writable: true,
    });
  }
});

async function readStreamChunks(stream: ReadableStream<Uint8Array>): Promise<Uint8Array[]> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
    }
  }
  return chunks;
}

describe('benchmark-workload', () => {
  describe('generatePayload', () => {
    it('returns an empty string when bytes <= 0', () => {
      expect(generatePayload(0)).toBe('');
      expect(generatePayload(-128)).toBe('');
    });

    it('returns deterministic ASCII payload of exact requested length', () => {
      expect(generatePayload(5)).toBe('abcde');
      expect(generatePayload(36)).toBe('abcdefghijklmnopqrstuvwxyz0123456789');

      const large = generatePayload(100);
      expect(large).toHaveLength(100);
      expect(large.startsWith('abcdefghijklmnopqrstuvwxyz0123456789abcde')).toBe(true);
    });
  });

  describe('burnCpu', () => {
    it('does nothing when ms <= 0', () => {
      const before = __getSpinSink();
      burnCpu(0);
      burnCpu(-5);
      expect(__getSpinSink()).toBe(before);
    });

    it('burns CPU for positive durations and updates spinSink', () => {
      burnCpu(2);
      expect(__getSpinSink()).toBeGreaterThan(0);
    });
  });

  describe('simulateBenchmarkResponse (non-streaming)', () => {
    it('returns payload and matching byte count', async () => {
      const response = await simulateBenchmarkResponse({
        payloadBytes: 128,
        delayMs: 0,
        cpuBurnMs: 0,
      });

      expect(response.payload).toHaveLength(128);
      expect(response.bytes).toBe(128);
      expect(response.body).toBeUndefined();
      expect(response.generatedAt).toBeGreaterThan(0);
    });

    it('returns empty string and bytes: 0 when payloadBytes <= 0', async () => {
      const zeroResponse = await simulateBenchmarkResponse({
        payloadBytes: 0,
        delayMs: 0,
        cpuBurnMs: 0,
      });
      expect(zeroResponse.payload).toBe('');
      expect(zeroResponse.bytes).toBe(0);

      const negativeResponse = await simulateBenchmarkResponse({
        payloadBytes: -50,
        delayMs: 0,
        cpuBurnMs: 0,
      });
      expect(negativeResponse.payload).toBe('');
      expect(negativeResponse.bytes).toBe(0);
    });

    it('waits when delayMs > 0', async () => {
      const start = performance.now();
      const response = await simulateBenchmarkResponse({
        payloadBytes: 16,
        delayMs: 10,
        cpuBurnMs: 0,
      });
      const elapsed = performance.now() - start;

      expect(response.bytes).toBe(16);
      expect(elapsed).toBeGreaterThanOrEqual(5);
    });
  });

  describe('simulateBenchmarkResponse (streaming)', () => {
    it('streams payload in 256 KiB chunks with remainder chunk', async () => {
      const remainder = 1024;
      const totalBytes = CHUNK_SIZE * 2 + remainder;

      const response = await simulateBenchmarkResponse({
        payloadBytes: totalBytes,
        delayMs: 0,
        cpuBurnMs: 0,
        streaming: true,
      });

      expect(response.payload).toBeUndefined();
      expect(response.bytes).toBe(totalBytes);
      expect(response.body).toBeInstanceOf(ReadableStream);

      const chunks = await readStreamChunks(response.body as ReadableStream<Uint8Array>);
      expect(chunks.map((c) => c.byteLength)).toEqual([CHUNK_SIZE, CHUNK_SIZE, remainder]);

      const totalRead = chunks.reduce((sum, c) => sum + c.byteLength, 0);
      expect(totalRead).toBe(totalBytes);
    });

    it('supports chunked streaming with delayMs > 0', async () => {
      const totalBytes = CHUNK_SIZE + 64;
      const response = await simulateBenchmarkResponse({
        payloadBytes: totalBytes,
        delayMs: 10,
        cpuBurnMs: 0,
        streaming: true,
      });

      expect(response.body).toBeInstanceOf(ReadableStream);
      const chunks = await readStreamChunks(response.body as ReadableStream<Uint8Array>);
      expect(chunks.map((c) => c.byteLength)).toEqual([CHUNK_SIZE, 64]);
    });

    it('closes stream immediately when payloadBytes <= 0', async () => {
      const response = await simulateBenchmarkResponse({
        payloadBytes: 0,
        delayMs: 0,
        cpuBurnMs: 0,
        streaming: true,
      });

      expect(response.body).toBeInstanceOf(ReadableStream);
      const chunks = await readStreamChunks(response.body as ReadableStream<Uint8Array>);
      expect(chunks).toEqual([]);
    });
  });

  describe('simulateBenchmarkResponse (AbortSignal)', () => {
    it('rejects immediately when signal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        simulateBenchmarkResponse(
          { payloadBytes: 64, delayMs: 50, cpuBurnMs: 0 },
          controller.signal,
        ),
      ).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('aborts pending delayMs timer cleanly', async () => {
      const controller = new AbortController();
      const pending = simulateBenchmarkResponse(
        { payloadBytes: 64, delayMs: 5000, cpuBurnMs: 0 },
        controller.signal,
      );

      controller.abort();

      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('errors streaming response and clears chunk timers on abort', async () => {
      const controller = new AbortController();
      const totalBytes = CHUNK_SIZE * 4;
      const response = await simulateBenchmarkResponse(
        { payloadBytes: totalBytes, delayMs: 4000, cpuBurnMs: 0, streaming: true },
        controller.signal,
      );

      const reader = (response.body as ReadableStream<Uint8Array>).getReader();
      const first = await reader.read();
      expect(first.done).toBe(false);
      expect(first.value?.byteLength).toBe(CHUNK_SIZE);

      const nextRead = reader.read();
      controller.abort();

      await expect(nextRead).rejects.toMatchObject({ name: 'AbortError' });
    });
  });
});
