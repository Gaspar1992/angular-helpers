import {
  AiProviderHttpError,
  type AiBaseHttpProviderConfig,
  type AiWireRequest,
} from './providers.types';

export function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export async function mergeWireHeaders(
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

export async function executeWireFetch(
  request: AiWireRequest,
  config: AiBaseHttpProviderConfig,
  signal?: AbortSignal,
): Promise<Response> {
  const fetchImpl = config.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('No fetch implementation available for @angular-helpers/ai/providers.');
  }

  const method = request.method ?? 'POST';
  const hasBody = method !== 'GET' && request.body !== undefined;
  const headers = await mergeWireHeaders(config, request.headers, hasBody);

  const response = await fetchImpl(request.url, {
    method,
    headers,
    ...(hasBody ? { body: JSON.stringify(request.body) } : {}),
    ...(config.credentials ? { credentials: config.credentials } : {}),
    ...(signal ? { signal } : {}),
  });

  if (!response.ok) {
    let errorBody = '';
    try {
      errorBody = await response.text();
    } catch {
      errorBody = '';
    }
    throw new AiProviderHttpError(response.status, response.statusText, errorBody);
  }

  return response;
}
