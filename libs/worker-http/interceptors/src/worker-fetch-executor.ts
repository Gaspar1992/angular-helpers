import type {
  SerializableDownloadProgressEvent,
  SerializableProgressEvent,
  SerializableRequest,
  SerializableResponse,
  WorkerInterceptorFn,
} from './worker-interceptor.types';

export type ProgressEventCallback = (event: SerializableProgressEvent) => void;

export type RequestHandler = (
  req: SerializableRequest,
  signal?: AbortSignal,
  onEvent?: ProgressEventCallback,
) => Promise<SerializableResponse>;

const XSSI_PREFIX = /^\)\]\}',?\n/;

interface SerializedFormDataEntryLike {
  readonly name: string;
  readonly value: string | Blob;
  readonly filename?: string;
}

interface SerializedFormDataBodyLike {
  readonly __workerHttpBodyType: 'form-data';
  readonly entries: readonly SerializedFormDataEntryLike[];
}

interface SerializedUrlSearchParamsBodyLike {
  readonly __workerHttpBodyType: 'url-search-params';
  readonly value: string;
}

function isSerializedFormDataBody(body: unknown): body is SerializedFormDataBodyLike {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { __workerHttpBodyType?: unknown }).__workerHttpBodyType === 'form-data' &&
    Array.isArray((body as { entries?: unknown }).entries)
  );
}

function isSerializedUrlSearchParamsBody(body: unknown): body is SerializedUrlSearchParamsBodyLike {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { __workerHttpBodyType?: unknown }).__workerHttpBodyType === 'url-search-params' &&
    typeof (body as { value?: unknown }).value === 'string'
  );
}

function serializeRequestBody(body: unknown, headers: Headers): BodyInit {
  if (isSerializedFormDataBody(body)) {
    const formData = new FormData();
    for (const entry of body.entries) {
      if (entry.filename !== undefined && entry.value instanceof Blob) {
        formData.append(entry.name, entry.value, entry.filename);
      } else {
        formData.append(entry.name, entry.value);
      }
    }
    return formData;
  }

  if (isSerializedUrlSearchParamsBody(body)) {
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
    }
    return new URLSearchParams(body.value);
  }

  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    return body;
  }

  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
    }
    return body;
  }

  if (typeof Blob !== 'undefined' && body instanceof Blob) {
    if (!headers.has('content-type') && body.type) {
      headers.set('content-type', body.type);
    }
    return body;
  }

  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
    return body as BodyInit;
  }

  if (typeof body === 'string') {
    return body;
  }

  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return JSON.stringify(body);
}

function parseJsonBody(text: string, isOkStatus: boolean): { body: unknown; ok: boolean } {
  if (text === '') {
    return { body: null, ok: isOkStatus };
  }

  const stripped = text.replace(XSSI_PREFIX, '');
  try {
    return { body: JSON.parse(stripped), ok: isOkStatus };
  } catch (error) {
    if (isOkStatus) {
      return { body: { error, text }, ok: false };
    }
    return { body: text, ok: false };
  }
}

function createAbortError(signal?: AbortSignal): unknown {
  if (signal?.reason !== undefined) {
    return signal.reason;
  }
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

async function readStreamedBody(
  response: Response,
  responseType: SerializableRequest['responseType'],
  isOkStatus: boolean,
  signal: AbortSignal | undefined,
  onEvent: ProgressEventCallback,
): Promise<{ body: unknown; ok: boolean }> {
  const contentLengthHeader = response.headers.get('content-length');
  const parsedTotal = contentLengthHeader !== null ? Number(contentLengthHeader) : undefined;
  const total = parsedTotal !== undefined && !Number.isNaN(parsedTotal) ? parsedTotal : undefined;

  const reader = response.body!.getReader();
  const abortReader = () => {
    reader.cancel().catch(() => undefined);
  };

  if (signal) {
    if (signal.aborted) {
      abortReader();
      throw createAbortError(signal);
    }
    signal.addEventListener('abort', abortReader, { once: true });
  }

  const chunks: Uint8Array[] = [];
  let loaded = 0;
  const textDecoder = responseType === 'text' ? new TextDecoder() : undefined;
  let partialText = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (signal?.aborted) {
        throw createAbortError(signal);
      }
      if (done) {
        break;
      }
      if (value) {
        if (!textDecoder) {
          chunks.push(value);
        }
        loaded += value.byteLength;
        const partialTextDelta = textDecoder
          ? textDecoder.decode(value, { stream: true })
          : undefined;
        if (partialTextDelta !== undefined) {
          partialText += partialTextDelta;
        }
        const progressEvent: SerializableDownloadProgressEvent = {
          kind: 'download-progress',
          loaded,
          ...(total !== undefined ? { total } : {}),
          ...(partialTextDelta !== undefined ? { partialTextDelta } : {}),
        };
        onEvent(progressEvent);
      }
    }
  } finally {
    signal?.removeEventListener('abort', abortReader);
    try {
      reader.releaseLock();
    } catch {
      // Reader may already be released or cancelled
    }
  }

  if (textDecoder) {
    return {
      body: partialText + textDecoder.decode(),
      ok: isOkStatus,
    };
  }

  const combined = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  switch (responseType) {
    case 'arraybuffer':
      return { body: combined.buffer, ok: isOkStatus };
    case 'blob':
      return {
        body: new Blob([combined], { type: response.headers.get('content-type') || '' }),
        ok: isOkStatus,
      };
    default: {
      const text = new TextDecoder().decode(combined);
      return parseJsonBody(text, isOkStatus);
    }
  }
}

/**
 * Composes interceptor functions around a final handler, producing a single
 * `(req, signal?, onEvent?) => Promise<resp>` chain. Pure — no side effects.
 *
 * The optional `signal` and `onEvent` are threaded through interceptor boundaries
 * automatically via a wrapper around `next`, so legacy `WorkerInterceptorFn`
 * implementations (which take only `req, next`) keep working and still propagate
 * cancellation and progress callbacks when they invoke `next(req)`.
 */
export function buildChain(
  fns: readonly WorkerInterceptorFn[],
  finalHandler: RequestHandler,
): RequestHandler {
  return fns.reduceRight<RequestHandler>(
    (next, interceptor) => (req, signal, onEvent) =>
      interceptor(req, (r) => next(r, signal, onEvent)),
    finalHandler,
  );
}

/**
 * Performs the actual `fetch()` call inside the worker, translating the
 * structured-clone-safe `SerializableRequest` into a `Request` and the
 * `Response` back into a `SerializableResponse`.
 *
 * The optional `signal` allows the caller to wire up cancellation via an
 * `AbortController` owned outside of this function.
 * The optional `onEvent` callback receives non-terminal progress events when
 * `req.reportProgress` is enabled.
 */
export async function executeFetch(
  req: SerializableRequest,
  signal?: AbortSignal,
  onEvent?: ProgressEventCallback,
): Promise<SerializableResponse> {
  const headers = new Headers();
  for (const [key, values] of Object.entries(req.headers)) {
    for (const value of values) {
      headers.append(key, value);
    }
  }

  let url = req.url;
  const paramEntries = Object.entries(req.params);
  if (paramEntries.length > 0) {
    const searchParams = new URLSearchParams();
    for (const [key, values] of paramEntries) {
      for (const value of values) {
        searchParams.append(key, value);
      }
    }
    url += (url.includes('?') ? '&' : '?') + searchParams.toString();
  }

  const fetchInit: RequestInit = {
    method: req.method,
    headers,
    credentials: req.withCredentials ? 'include' : 'same-origin',
    signal,
  };

  if (
    req.body !== null &&
    req.body !== undefined &&
    req.method !== 'GET' &&
    req.method !== 'HEAD'
  ) {
    fetchInit.body = serializeRequestBody(req.body, headers);
  }

  const reportProgress = Boolean(req.reportProgress && onEvent);
  if (reportProgress && onEvent) {
    onEvent({ kind: 'sent' });
  }

  const response = await fetch(url, fetchInit);

  const responseHeaders: Record<string, string[]> = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = responseHeaders[key] ?? [];
    responseHeaders[key].push(value);
  });

  if (reportProgress && onEvent) {
    onEvent({
      kind: 'response-header',
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      url: response.url,
    });
  }

  const isOkStatus = response.status >= 200 && response.status < 300;
  let body: unknown;
  let ok = isOkStatus;

  if (reportProgress && onEvent && response.body && typeof response.body.getReader === 'function') {
    const streamed = await readStreamedBody(
      response,
      req.responseType,
      isOkStatus,
      signal,
      onEvent,
    );
    body = streamed.body;
    ok = streamed.ok;
  } else {
    switch (req.responseType) {
      case 'text':
        body = await response.text();
        break;
      case 'arraybuffer':
        body = await response.arrayBuffer();
        break;
      case 'blob':
        body = await response.blob();
        break;
      default: {
        if (typeof response.text === 'function') {
          const text = await response.text();
          const parsed = parseJsonBody(text, isOkStatus);
          body = parsed.body;
          ok = parsed.ok;
        } else {
          body = await response.json();
        }
      }
    }
  }

  return {
    status: response.status,
    statusText: response.statusText,
    headers: responseHeaders,
    body,
    url: response.url,
    ok,
  };
}
