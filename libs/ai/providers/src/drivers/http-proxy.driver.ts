import type { AiProvider } from '@angular-helpers/ai';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type {
  AiWireRequest,
  AiWireRequestContext,
  HttpProxyProviderConfig,
} from '../providers.types';
import { resolveAiSampling } from '../sampling';
import { resolveJsonSchemaConstraint } from '../tool-utils';
import { buildWireChunk, serializeProxyTools } from './driver-utils';
import { buildProxyRequest, parseProxyFrameBase } from './proxy-driver-utils';

function assembleProxyRequest(
  ctx: AiWireRequestContext<HttpProxyProviderConfig>,
  serializedMessages: Record<string, unknown>[],
): AiWireRequest {
  const sampling = ctx.sampling ?? resolveAiSampling(ctx.options.samplingMode);
  const body: Record<string, unknown> = {
    ...(ctx.config.model ? { model: ctx.config.model } : {}),
    messages: serializedMessages,
    stream: ctx.stream,
    ...(ctx.options.samplingMode !== undefined ? { samplingMode: ctx.options.samplingMode } : {}),
    ...(sampling !== undefined ? { sampling } : {}),
    ...(ctx.responseConstraint
      ? { responseConstraint: resolveJsonSchemaConstraint(ctx.responseConstraint) }
      : {}),
    ...(ctx.tools && ctx.tools.length > 0 ? { tools: serializeProxyTools(ctx.tools) } : {}),
  };

  return {
    url: ctx.config.url,
    method: 'POST',
    headers: ctx.config.apiKey ? { Authorization: `Bearer ${ctx.config.apiKey}` } : undefined,
    body,
  };
}

/**
 * Protocol driver for generic backend-for-frontend (BFF) HTTP proxy endpoints.
 */
export const httpProxyWireDriver = defineAiProviderDriver<HttpProxyProviderConfig>({
  id: 'http-proxy',
  streamFormat: 'sse',
  supportsToolCalling: true,
  supportedModalities: ['text', 'image', 'audio'],
  buildRequest(ctx) {
    return buildProxyRequest(ctx, 'http-proxy', assembleProxyRequest);
  },
  parseFrame(frame, config) {
    const { text, toolCalls, usage, reasoning, citations } = parseProxyFrameBase(frame, config);
    return buildWireChunk(text, toolCalls, usage, undefined, [], reasoning, citations);
  },
});

/**
 * Creates an `AiProvider` targeting a generic backend-for-frontend (BFF) HTTP proxy endpoint.
 */
export function createHttpProxyProvider(config: HttpProxyProviderConfig): AiProvider {
  const driver =
    config.streamFormat && config.streamFormat !== httpProxyWireDriver.streamFormat
      ? { ...httpProxyWireDriver, streamFormat: config.streamFormat }
      : httpProxyWireDriver;
  return createAiProvider(driver, config);
}
