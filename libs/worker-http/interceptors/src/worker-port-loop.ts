import { detectTransferables } from '@angular-helpers/worker-http/transport';
import type { CacheInvalidationFilter } from '@angular-helpers/worker-http/transport';
import {
  needsPolyfill,
  serializeStreamToPort,
} from '@angular-helpers/worker-http/streams-polyfill';

import { getWorkerCacheRegistry, type WorkerCacheRegistry } from './worker-cache-registry';
import type { ProgressEventCallback, RequestHandler } from './worker-fetch-executor';

const STRING_TRANSFER_THRESHOLD_BYTES = 102_400;

let sharedTextEncoder: TextEncoder | undefined;
let sharedTextDecoder: TextDecoder | undefined;

function getTextEncoder(): TextEncoder | undefined {
  if (typeof TextEncoder === 'undefined') return undefined;
  return (sharedTextEncoder ??= new TextEncoder());
}

function getTextDecoder(): TextDecoder | undefined {
  if (typeof TextDecoder === 'undefined') return undefined;
  return (sharedTextDecoder ??= new TextDecoder());
}

/**
 * Common loop logic for handling requests/cancellation on a port.
 */
export function attachPortLoop(
  port: MessagePort | any,
  chain: RequestHandler,
  cacheRegistry: WorkerCacheRegistry = getWorkerCacheRegistry(),
): () => void {
  const controllers = new Map<string, AbortController>();

  let responseBuffer: any[] = [];
  let flushScheduled = false;

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    queueMicrotask(() => {
      flushScheduled = false;
      if (!responseBuffer.length) return;
      const responses = responseBuffer;
      responseBuffer = [];

      const activePolyfill = needsPolyfill();

      let transferables: Transferable[] | null = null;
      let seenTransferables: Set<Transferable> | null = null;

      const addTransferable = (item: Transferable) => {
        if (transferables === null) {
          transferables = [item];
          return;
        }
        if (seenTransferables === null) {
          if (transferables[0] === item) return;
          seenTransferables = new Set<Transferable>(transferables);
        }
        if (!seenTransferables.has(item)) {
          seenTransferables.add(item);
          transferables.push(item);
        }
      };

      for (const res of responses) {
        if (res.type !== 'response' || !res.result) {
          continue;
        }

        const body = res.result.body;
        if (typeof body === 'string') {
          if (body.length * 3 > STRING_TRANSFER_THRESHOLD_BYTES) {
            const encoder = getTextEncoder();
            if (encoder) {
              const encoded = encoder.encode(body);
              if (encoded.byteLength > STRING_TRANSFER_THRESHOLD_BYTES) {
                res.result = {
                  ...res.result,
                  body: encoded.buffer,
                  _bodyWasString: true,
                };
                addTransferable(encoded.buffer);
              }
            }
          }
          continue;
        }

        if (
          activePolyfill &&
          body &&
          typeof ReadableStream !== 'undefined' &&
          body instanceof ReadableStream
        ) {
          const streamPort = serializeStreamToPort(body);
          res.result = {
            ...res.result,
            body: { __isStreamPolyfillPort: true, port: streamPort },
          };
          addTransferable(streamPort);
          continue;
        }

        if (body && typeof body === 'object') {
          if ('__isStreamPolyfillPort' in body) {
            addTransferable(body.port);
          } else {
            const detected = detectTransferables(body);
            for (let i = 0; i < detected.length; i++) {
              addTransferable(detected[i]);
            }
          }
        }
      }

      port.postMessage({ type: 'batch-response', responses }, transferables ?? []);
    });
  }

  const processMessage = async (msg: any) => {
    const { type, requestId, payload } = msg;

    if (type === 'ping') {
      port.postMessage({ type: 'pong', requestId });
      return;
    }

    if (type === 'cancel') {
      controllers.get(requestId)?.abort();
      controllers.delete(requestId);
      return;
    }

    if (type === 'cache-invalidate') {
      try {
        const filter = (payload ?? {}) as CacheInvalidationFilter;
        const evicted = await cacheRegistry.invalidate(filter);
        port.postMessage({
          type: 'cache-invalidate-ack',
          requestId,
          result: { evicted },
        });
      } catch (error: any) {
        port.postMessage({
          type: 'error',
          requestId,
          error: {
            message: error?.message ?? String(error),
            name: error?.name ?? 'UnknownError',
            stack: error?.stack,
          },
        });
      }
      return;
    }

    if (type !== 'request') {
      return;
    }

    const finalPayload = payload;
    if (finalPayload && typeof finalPayload === 'object') {
      if (finalPayload._bodyWasString && finalPayload.body instanceof ArrayBuffer) {
        const decoder = getTextDecoder();
        if (decoder) {
          finalPayload.body = decoder.decode(finalPayload.body);
        }
        delete finalPayload._bodyWasString;
      }
    }

    const controller = new AbortController();
    controllers.set(requestId, controller);

    const onEvent: ProgressEventCallback | undefined = finalPayload?.reportProgress
      ? (event) => {
          if (!controller.signal.aborted) {
            port.postMessage({ type: 'event', requestId, event });
          }
        }
      : undefined;

    try {
      const response = await chain(finalPayload, controller.signal, onEvent);
      responseBuffer.push({ type: 'response', requestId, result: response });
      scheduleFlush();
    } catch (error: any) {
      const serializedError: {
        message: string;
        name: string;
        stack?: string;
        status?: number;
        statusText?: string;
      } = {
        message: error?.message ?? String(error),
        name: error?.name ?? 'UnknownError',
        stack: error?.stack,
      };
      if (typeof error?.status === 'number') {
        serializedError.status = error.status;
      }
      if (typeof error?.statusText === 'string') {
        serializedError.statusText = error.statusText;
      }
      responseBuffer.push({
        type: 'error',
        requestId,
        error: serializedError,
      });
      scheduleFlush();
    } finally {
      controllers.delete(requestId);
    }
  };

  const messageHandler = (event: MessageEvent) => {
    const data = event.data ?? {};
    if (data.type === 'batch') {
      for (const msg of data.messages || []) {
        // oxlint-disable-next-line no-console
        processMessage(msg).catch(console.error);
      }
    } else {
      // oxlint-disable-next-line no-console
      processMessage(data).catch(console.error);
    }
  };

  port.addEventListener('message', messageHandler as any);

  return () => {
    port.removeEventListener('message', messageHandler as any);
    for (const controller of controllers.values()) {
      controller.abort();
    }
    controllers.clear();
  };
}
