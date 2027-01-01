import {
  AiProviderHttpError,
  AiProviderTimeoutError,
  type AiBaseHttpProviderConfig,
  type AiProviderTimeoutBudget,
  type AiProviderTimeoutConfig,
  type AiWireRequest,
} from './providers.types';

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_INITIAL_RETRY_DELAY_MS = 2000;
const DEFAULT_RETRY_BACKOFF_FACTOR = 2;

export function trimTrailingSlash(url: string): string {
  let end = url.length;
  while (end > 0 && url.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return end === url.length ? url : url.slice(0, end);
}

async function mergeWireHeaders(
  base: AiBaseHttpProviderConfig,
  driverHeaders?: Record<string, string>,
  hasBody?: boolean,
): Promise<Record<string, string>> {
  const dynamicHeaders = base.getAuthHeaders ? await base.getAuthHeaders() : undefined;
  return {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...driverHeaders,
    ...base.headers,
    ...dynamicHeaders,
  };
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || (status >= 500 && status <= 599);
}

export function normalizeResponseHeaders(headers?: Headers): Record<string, string> {
  const normalized: Record<string, string> = {};
  if (!headers || typeof headers.forEach !== 'function') {
    return normalized;
  }
  headers.forEach((value, key) => {
    normalized[key.toLowerCase()] = value;
  });
  return normalized;
}

export function parseRetryAfterMs(
  headers: Readonly<Record<string, string>>,
  now: number = Date.now(),
): number | undefined {
  const retryAfterMsRaw = headers['retry-after-ms'];
  if (typeof retryAfterMsRaw === 'string' && retryAfterMsRaw.trim().length > 0) {
    const parsedMs = Number(retryAfterMsRaw.trim());
    if (Number.isFinite(parsedMs) && parsedMs >= 0) {
      return Math.ceil(parsedMs);
    }
  }

  const retryAfterRaw = headers['retry-after'];
  if (typeof retryAfterRaw === 'string' && retryAfterRaw.trim().length > 0) {
    const trimmed = retryAfterRaw.trim();
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const seconds = Number(trimmed);
      if (Number.isFinite(seconds) && seconds >= 0) {
        return Math.ceil(seconds * 1000);
      }
    }

    const parsedDate = Date.parse(trimmed);
    if (Number.isFinite(parsedDate)) {
      return Math.max(0, parsedDate - now);
    }
  }

  return undefined;
}

function normalizePositiveMs(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

export function normalizeTimeoutConfig(timeout?: AiProviderTimeoutConfig): AiProviderTimeoutBudget {
  if (typeof timeout === 'number') {
    const totalMs = normalizePositiveMs(timeout);
    return totalMs !== undefined ? { totalMs } : {};
  }
  if (timeout && typeof timeout === 'object') {
    const totalMs = normalizePositiveMs(timeout.totalMs);
    const firstChunkMs = normalizePositiveMs(timeout.firstChunkMs);
    const chunkMs = normalizePositiveMs(timeout.chunkMs);
    return {
      ...(totalMs !== undefined ? { totalMs } : {}),
      ...(firstChunkMs !== undefined ? { firstChunkMs } : {}),
      ...(chunkMs !== undefined ? { chunkMs } : {}),
    };
  }
  return {};
}

export interface RequestTimeoutContext {
  readonly signal: AbortSignal | undefined;
  readonly budget: AiProviderTimeoutBudget;
  remainingTotalMs(): number | undefined;
  triggerTimeout(error: AiProviderTimeoutError): void;
  getTimeoutError(): AiProviderTimeoutError | undefined;
  isCallerAborted(): boolean;
  dispose(): void;
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const error = new Error(
    typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted.',
  );
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

export function createRequestTimeoutContext(
  timeout?: AiProviderTimeoutConfig,
  callerSignal?: AbortSignal,
): RequestTimeoutContext {
  const budget = normalizeTimeoutConfig(timeout);
  const totalMs = budget.totalMs;
  const needsController =
    totalMs !== undefined || budget.firstChunkMs !== undefined || budget.chunkMs !== undefined;

  let timeoutError: AiProviderTimeoutError | undefined;
  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  const controller = needsController ? new AbortController() : undefined;
  const deadlineMs = totalMs !== undefined ? Date.now() + totalMs : undefined;

  const onCallerAbort = (): void => {
    if (controller && !controller.signal.aborted) {
      controller.abort(callerSignal?.reason);
    }
  };

  if (controller && callerSignal) {
    if (callerSignal.aborted) {
      controller.abort(callerSignal.reason);
    } else {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  if (controller && totalMs !== undefined && !controller.signal.aborted) {
    totalTimer = setTimeout(() => {
      timeoutError = new AiProviderTimeoutError('total', totalMs);
      if (!controller.signal.aborted) {
        controller.abort(timeoutError);
      }
    }, totalMs);
  }

  return {
    signal: controller ? controller.signal : callerSignal,
    budget,
    remainingTotalMs(): number | undefined {
      if (deadlineMs === undefined) {
        return undefined;
      }
      return Math.max(0, deadlineMs - Date.now());
    },
    triggerTimeout(error: AiProviderTimeoutError): void {
      if (!timeoutError) {
        timeoutError = error;
      }
      if (controller && !controller.signal.aborted) {
        controller.abort(error);
      }
    },
    getTimeoutError(): AiProviderTimeoutError | undefined {
      return timeoutError;
    },
    isCallerAborted(): boolean {
      return callerSignal?.aborted === true;
    },
    dispose(): void {
      if (totalTimer !== undefined) {
        clearTimeout(totalTimer);
        totalTimer = undefined;
      }
      if (controller && callerSignal) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    },
  };
}

function sleepWithAbort(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }
  if (delayMs <= 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(createAbortError(signal?.reason));
    };

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal || signal.aborted) {
    return promise;
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(createAbortError(signal.reason));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function resolveRetryDelayMs(
  attempt: number,
  initialRetryDelayMs: number,
  retryBackoffFactor: number,
  retryAfterMs: number | undefined,
  remainingTotalMs: number | undefined,
  totalMs: number | undefined,
): number {
  const backoffDelayMs = Math.ceil(initialRetryDelayMs * Math.pow(retryBackoffFactor, attempt));

  if (remainingTotalMs === undefined) {
    return retryAfterMs !== undefined ? retryAfterMs : backoffDelayMs;
  }

  if (remainingTotalMs <= 0 && totalMs !== undefined) {
    throw new AiProviderTimeoutError('total', totalMs);
  }

  if (retryAfterMs !== undefined && retryAfterMs <= remainingTotalMs) {
    return retryAfterMs;
  }

  if (backoffDelayMs <= remainingTotalMs) {
    return backoffDelayMs;
  }

  throw new AiProviderTimeoutError('total', totalMs ?? remainingTotalMs);
}

export async function executeWireFetch(
  request: AiWireRequest,
  config: AiBaseHttpProviderConfig,
  signal?: AbortSignal,
  externalTimeoutContext?: RequestTimeoutContext,
): Promise<Response> {
  const fetchImpl = config.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available for @angular-helpers/ai/providers.');
  }

  const maxRetries =
    config.maxRetries !== undefined && Number.isFinite(config.maxRetries)
      ? Math.max(0, Math.floor(config.maxRetries))
      : DEFAULT_MAX_RETRIES;
  const initialRetryDelayMs =
    config.initialRetryDelayMs !== undefined && Number.isFinite(config.initialRetryDelayMs)
      ? Math.max(0, config.initialRetryDelayMs)
      : DEFAULT_INITIAL_RETRY_DELAY_MS;
  const retryBackoffFactor =
    config.retryBackoffFactor !== undefined && Number.isFinite(config.retryBackoffFactor)
      ? Math.max(0, config.retryBackoffFactor)
      : DEFAULT_RETRY_BACKOFF_FACTOR;

  const ownsTimeoutContext = externalTimeoutContext === undefined;
  const timeoutContext =
    externalTimeoutContext ?? createRequestTimeoutContext(config.timeout, signal);
  const effectiveSignal = timeoutContext.signal;

  const method = request.method ?? 'POST';
  const hasBody = method !== 'GET' && request.body !== undefined;
  const serializedBody = hasBody ? JSON.stringify(request.body) : undefined;

  try {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const existingTimeoutError = timeoutContext.getTimeoutError();
      if (existingTimeoutError) {
        throw existingTimeoutError;
      }

      const headers = await mergeWireHeaders(config, request.headers, hasBody);

      let response: Response;
      try {
        response = await raceWithAbort(
          fetchImpl(request.url, {
            method,
            headers,
            ...(serializedBody !== undefined ? { body: serializedBody } : {}),
            ...(config.credentials ? { credentials: config.credentials } : {}),
            ...(effectiveSignal ? { signal: effectiveSignal } : {}),
          }),
          effectiveSignal,
        );
      } catch (error: unknown) {
        const timeoutError = timeoutContext.getTimeoutError();
        if (timeoutError) {
          throw timeoutError;
        }
        if (error instanceof AiProviderTimeoutError) {
          throw error;
        }
        if (timeoutContext.isCallerAborted() || isAbortError(error)) {
          throw error;
        }
        if (attempt >= maxRetries) {
          throw error;
        }

        const delayMs = resolveRetryDelayMs(
          attempt,
          initialRetryDelayMs,
          retryBackoffFactor,
          undefined,
          timeoutContext.remainingTotalMs(),
          timeoutContext.budget.totalMs,
        );
        await sleepWithAbort(delayMs, effectiveSignal);
        continue;
      }

      if (response.ok) {
        return response;
      }

      const normalizedHeaders = normalizeResponseHeaders(response.headers);
      const retryAfterMs = parseRetryAfterMs(normalizedHeaders);
      const isRetryable = isRetryableHttpStatus(response.status);

      let errorBody = '';
      try {
        errorBody = await raceWithAbort(response.text(), effectiveSignal);
      } catch {
        errorBody = '';
      }

      const httpError = new AiProviderHttpError(
        response.status,
        response.statusText,
        errorBody,
        undefined,
        {
          headers: normalizedHeaders,
          retryAfterMs,
          isRetryable,
        },
      );

      if (!isRetryable || attempt >= maxRetries || timeoutContext.isCallerAborted()) {
        throw httpError;
      }

      const timeoutError = timeoutContext.getTimeoutError();
      if (timeoutError) {
        throw timeoutError;
      }

      const delayMs = resolveRetryDelayMs(
        attempt,
        initialRetryDelayMs,
        retryBackoffFactor,
        retryAfterMs,
        timeoutContext.remainingTotalMs(),
        timeoutContext.budget.totalMs,
      );
      await sleepWithAbort(delayMs, effectiveSignal);
    }

    throw new Error('Unexpected retry loop termination in executeWireFetch.');
  } finally {
    if (ownsTimeoutContext) {
      timeoutContext.dispose();
    }
  }
}
