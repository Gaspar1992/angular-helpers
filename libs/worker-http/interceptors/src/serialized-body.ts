/**
 * Structured-clone-safe entry for a serialized `FormData` body.
 */
export interface SerializedFormDataEntry {
  readonly name: string;
  readonly value: string | Blob;
  readonly filename?: string;
}

/**
 * Structured-clone-safe descriptor for a `FormData` request body.
 */
export interface SerializedFormDataBody {
  readonly __workerHttpBodyType: 'form-data';
  readonly entries: readonly SerializedFormDataEntry[];
}

/**
 * Structured-clone-safe descriptor for a `URLSearchParams` request body.
 */
export interface SerializedUrlSearchParamsBody {
  readonly __workerHttpBodyType: 'url-search-params';
  readonly value: string;
}

/**
 * Runtime type guard for {@link SerializedFormDataBody}.
 */
export function isSerializedFormDataBody(body: unknown): body is SerializedFormDataBody {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { __workerHttpBodyType?: unknown }).__workerHttpBodyType === 'form-data' &&
    Array.isArray((body as { entries?: unknown }).entries)
  );
}

/**
 * Runtime type guard for {@link SerializedUrlSearchParamsBody}.
 */
export function isSerializedUrlSearchParamsBody(
  body: unknown,
): body is SerializedUrlSearchParamsBody {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { __workerHttpBodyType?: unknown }).__workerHttpBodyType === 'url-search-params' &&
    typeof (body as { value?: unknown }).value === 'string'
  );
}
