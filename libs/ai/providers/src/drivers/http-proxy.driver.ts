import { promptInputToText, type AiProvider } from '@angular-helpers/ai';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { HttpProxyProviderConfig } from '../providers.types';

/**
 * Protocol driver for generic backend-for-frontend (BFF) HTTP proxy endpoints.
 */
export const httpProxyWireDriver = defineAiProviderDriver<HttpProxyProviderConfig>({
  id: 'http-proxy',
  streamFormat: 'sse',
  buildRequest(ctx) {
    const body = ctx.config.mapRequest
      ? ctx.config.mapRequest(ctx)
      : {
          ...(ctx.config.model ? { model: ctx.config.model } : {}),
          messages: ctx.messages.map((msg) => ({
            role: msg.role,
            content: promptInputToText(msg),
          })),
          stream: ctx.stream,
          ...(ctx.responseConstraint ? { responseConstraint: ctx.responseConstraint } : {}),
        };

    return {
      url: ctx.config.url,
      method: 'POST',
      headers: ctx.config.apiKey ? { Authorization: `Bearer ${ctx.config.apiKey}` } : undefined,
      body,
    };
  },
  parseFrame(frame, config) {
    if (config.extractText) {
      const text = config.extractText(frame);
      return text !== null && text.length > 0 ? { text } : null;
    }

    if (typeof frame === 'string') {
      return frame.length > 0 ? { text: frame } : null;
    }

    const candidates = [
      frame['text'],
      frame['content'],
      frame['delta'],
      frame['token'],
      (frame['message'] as Record<string, unknown> | undefined)?.['content'],
    ];

    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.length > 0) {
        return { text: candidate };
      }
    }

    return null;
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
