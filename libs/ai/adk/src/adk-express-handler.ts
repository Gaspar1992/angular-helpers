import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
  RequestHandler,
} from 'express';
import {
  AdkRequestValidationError,
  parseContentLengthHeader,
  resolveMaxBodyBytes,
} from './adk-request-validation';
import { createAdkWebHandler } from './adk-web-handler';
import type { AdkHandlerConfig } from './adk.types';

function readRawRequestBody(req: ExpressRequest, maxBodyBytes: number): Promise<string> {
  const contentLength = parseContentLengthHeader(req.headers['content-length']);
  if (contentLength !== undefined && contentLength > maxBodyBytes) {
    return Promise.reject(
      new AdkRequestValidationError(
        `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
        413,
      ),
    );
  }

  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const cleanup = (): void => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
    };

    const onData = (chunk: unknown): void => {
      const buf =
        typeof chunk === 'string'
          ? Buffer.from(chunk, 'utf8')
          : Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk as Uint8Array);
      totalBytes += buf.byteLength;
      if (totalBytes > maxBodyBytes) {
        cleanup();
        req.pause?.();
        reject(
          new AdkRequestValidationError(
            `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
            413,
          ),
        );
        return;
      }
      chunks.push(buf);
    };

    const onEnd = (): void => {
      cleanup();
      resolve(Buffer.concat(chunks, totalBytes).toString('utf8'));
    };

    const onError = (error: unknown): void => {
      cleanup();
      reject(error);
    };

    const onAborted = (): void => {
      cleanup();
      reject(new Error('Request aborted.'));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

async function toWebRequest(
  req: ExpressRequest,
  signal: AbortSignal,
  maxBodyBytes: number,
): Promise<Request> {
  const protocol = req.protocol || 'http';
  const host = req.get('host') || 'localhost';
  const url = `${protocol}://${host}${req.originalUrl || req.url}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        headers.append(key, item);
      }
    } else if (typeof value === 'string') {
      headers.set(key, value);
    }
  }

  const method = (req.method || 'POST').toUpperCase();
  let body: string | undefined;

  if (method !== 'GET' && method !== 'HEAD') {
    if (req.body !== undefined) {
      if (Buffer.isBuffer(req.body)) {
        if (req.body.byteLength > maxBodyBytes) {
          throw new AdkRequestValidationError(
            `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
            413,
          );
        }
        body = req.body.toString('utf8');
      } else if (req.body instanceof Uint8Array) {
        if (req.body.byteLength > maxBodyBytes) {
          throw new AdkRequestValidationError(
            `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
            413,
          );
        }
        body = Buffer.from(req.body.buffer, req.body.byteOffset, req.body.byteLength).toString(
          'utf8',
        );
      } else {
        body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
        if (Buffer.byteLength(body, 'utf8') > maxBodyBytes) {
          throw new AdkRequestValidationError(
            `Request body exceeds maximum size of ${maxBodyBytes} bytes.`,
            413,
          );
        }
      }
      headers.delete('content-length');
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json; charset=utf-8');
      }
    } else {
      body = await readRawRequestBody(req, maxBodyBytes);
    }
  }

  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    signal,
  });
}

function waitForDrain(res: ExpressResponse, abortController: AbortController): Promise<boolean> {
  if (abortController.signal.aborted || res.writableEnded || res.destroyed) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    const cleanup = (): void => {
      res.off('drain', onDrain);
      res.off('close', onTerminate);
      res.off('error', onTerminate);
      abortController.signal.removeEventListener('abort', onTerminate);
    };

    const onDrain = (): void => {
      cleanup();
      resolve(true);
    };

    const onTerminate = (): void => {
      cleanup();
      if (!abortController.signal.aborted) {
        abortController.abort();
      }
      resolve(false);
    };

    res.on('drain', onDrain);
    res.on('close', onTerminate);
    res.on('error', onTerminate);
    abortController.signal.addEventListener('abort', onTerminate, { once: true });
  });
}

/**
 * Creates an Express `RequestHandler` adapter over `createAdkWebHandler()`.
 *
 * Streams SSE frames directly to the Express response, flushes headers immediately,
 * and aborts the underlying ADK runner execution when the client disconnects.
 */
export function createAdkExpressHandler(config: AdkHandlerConfig): RequestHandler {
  const maxBodyBytes = resolveMaxBodyBytes(config.maxBodyBytes);
  const webHandler = createAdkWebHandler(config);

  return (req: ExpressRequest, res: ExpressResponse, next) => {
    const abortController = new AbortController();

    const onDisconnect = (): void => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };

    req.on('aborted', onDisconnect);
    res.on('close', onDisconnect);

    const cleanupListeners = (): void => {
      req.off('aborted', onDisconnect);
      res.off('close', onDisconnect);
    };

    void (async () => {
      try {
        const webReq = await toWebRequest(req, abortController.signal, maxBodyBytes);
        const webRes = await webHandler(webReq);

        if (abortController.signal.aborted || res.writableEnded) {
          await webRes.body?.cancel();
          return;
        }

        res.status(webRes.status);
        webRes.headers.forEach((value, key) => {
          res.setHeader(key, value);
        });
        res.flushHeaders?.();

        if (!webRes.body) {
          res.end();
          return;
        }

        const reader = webRes.body.getReader();
        try {
          while (!abortController.signal.aborted) {
            const { done, value } = await reader.read();
            if (done || abortController.signal.aborted) {
              break;
            }
            if (value && !res.writableEnded) {
              const canContinue = res.write(value);
              if (!canContinue) {
                const drained = await waitForDrain(res, abortController);
                if (!drained) {
                  break;
                }
              }
            }
          }
        } finally {
          if (abortController.signal.aborted) {
            await reader.cancel();
          }
          reader.releaseLock();
        }

        if (!abortController.signal.aborted && !res.writableEnded) {
          res.end();
        }
      } catch (error: unknown) {
        if (!abortController.signal.aborted && !res.headersSent) {
          if (error instanceof AdkRequestValidationError) {
            res.status(error.status);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            if (error.status === 413) {
              res.setHeader('Connection', 'close');
            }
            res.flushHeaders?.();
            res.write(JSON.stringify({ error: error.message }));
            res.end();
            return;
          }
          next(error);
        }
      } finally {
        cleanupListeners();
      }
    })();
  };
}
