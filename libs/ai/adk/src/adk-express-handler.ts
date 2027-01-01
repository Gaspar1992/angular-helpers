import type {
  Request as ExpressRequest,
  Response as ExpressResponse,
  RequestHandler,
} from 'express';
import { createAdkWebHandler } from './adk-web-handler';
import type { AdkHandlerConfig } from './adk.types';

async function readRawRequestBody(req: ExpressRequest): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function toWebRequest(req: ExpressRequest, signal: AbortSignal): Promise<Request> {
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
      body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json; charset=utf-8');
      }
    } else {
      body = await readRawRequestBody(req);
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
        const webReq = await toWebRequest(req, abortController.signal);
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
          next(error);
        }
      } finally {
        cleanupListeners();
      }
    })();
  };
}
