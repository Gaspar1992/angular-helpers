import type { AiProvider, AiSessionOptions, AnyAiToolDescriptor } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { AiWireRequest, AiWireSampling, AzureOpenAiProviderConfig } from '../providers.types';
import { buildMultimodalWireRequest, mapPlainPromptMessages } from './driver-utils';
import {
  buildOpenAiChatCompletionsBody,
  parseOpenAiWireFrame,
  serializeOpenAiChatMessageAsync,
  serializeOpenAiChatMessageSync,
  serializeOpenAiPromptMessageAsync,
  serializeOpenAiWireContent,
} from './openai.driver';

const DEFAULT_AZURE_API_VERSION = '2024-10-21';

function buildAzureDeploymentUrl(config: AzureOpenAiProviderConfig): string {
  const rawBase = (config.endpoint ?? config.baseUrl ?? '').trim();
  if (rawBase.length === 0) {
    throw new Error(
      'Azure OpenAI provider requires either "endpoint" or "baseUrl" in AzureOpenAiProviderConfig.',
    );
  }

  const deployment = config.deployment.trim();
  if (deployment.length === 0) {
    throw new Error('Azure OpenAI provider requires a non-empty "deployment" name.');
  }

  const apiVersion = (config.apiVersion ?? DEFAULT_AZURE_API_VERSION).trim();
  const [basePathRaw, existingQuery] = rawBase.split('?');
  const basePath = trimTrailingSlash(basePathRaw);
  const encodedDeployment = encodeURIComponent(deployment);

  let pathWithCompletion: string;
  if (basePath.endsWith('/chat/completions')) {
    pathWithCompletion = basePath;
  } else if (basePath.includes('/openai/deployments/')) {
    pathWithCompletion = `${basePath}/chat/completions`;
  } else {
    pathWithCompletion = `${basePath}/openai/deployments/${encodedDeployment}/chat/completions`;
  }

  if (existingQuery && existingQuery.length > 0) {
    const params = new URLSearchParams(existingQuery);
    if (!params.has('api-version')) {
      params.set('api-version', apiVersion);
    }
    return `${pathWithCompletion}?${params.toString()}`;
  }

  return `${pathWithCompletion}?api-version=${encodeURIComponent(apiVersion)}`;
}

function assembleAzureOpenAiRequest(
  config: AzureOpenAiProviderConfig,
  serializedMessages: Record<string, unknown>[],
  options: AiSessionOptions,
  samplingOverride: AiWireSampling | undefined,
  tools: readonly AnyAiToolDescriptor[] | undefined,
  responseConstraint: object | undefined,
  stream: boolean,
): AiWireRequest {
  const url = buildAzureDeploymentUrl(config);
  const body = buildOpenAiChatCompletionsBody(
    config.model,
    serializedMessages,
    options,
    samplingOverride,
    tools,
    responseConstraint,
    stream,
  );

  return {
    url,
    method: 'POST',
    headers: config.apiKey ? { 'api-key': config.apiKey } : undefined,
    body,
  };
}

/**
 * Protocol driver for Azure OpenAI Chat Completions deployments
 * (`/openai/deployments/{deployment}/chat/completions?api-version=...`).
 *
 * Sends the Azure `api-key` header when `apiKey` is configured (or delegates to
 * `getAuthHeaders` for Microsoft Entra ID / BFF bearer authentication), and supports
 * streaming SSE, tool calls, multimodal inputs, and structured JSON outputs.
 */
export const azureOpenAiWireDriver = defineAiProviderDriver<AzureOpenAiProviderConfig>({
  id: 'azure-openai',
  streamFormat: 'sse',
  supportsToolCalling: true,
  supportedModalities: ['text', 'image', 'audio'],
  buildRequest(ctx) {
    return buildMultimodalWireRequest(ctx, {
      serializeChatSync: (chatMessages, normalizedChatParts) =>
        chatMessages.map((msg) => serializeOpenAiChatMessageSync(msg, normalizedChatParts)),
      serializeNormalized: (normalizedMessages) =>
        normalizedMessages.map((msg) => ({
          role: msg.role,
          content: serializeOpenAiWireContent(msg.content),
        })),
      serializePlainPrompt: mapPlainPromptMessages,
      serializeChatAsync: (chatMessages) =>
        Promise.all(chatMessages.map(serializeOpenAiChatMessageAsync)),
      serializePromptAsync: (messages) =>
        Promise.all(messages.map(serializeOpenAiPromptMessageAsync)),
      assemble: (serializedMessages) =>
        assembleAzureOpenAiRequest(
          ctx.config,
          serializedMessages,
          ctx.options,
          ctx.sampling,
          ctx.tools,
          ctx.responseConstraint,
          ctx.stream,
        ),
    });
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    const errObj = frame['error'];
    if (typeof errObj === 'object' && errObj !== null && !Array.isArray(errObj)) {
      const rec = errObj as Record<string, unknown>;
      const message =
        typeof rec['message'] === 'string' && rec['message'].length > 0
          ? rec['message']
          : 'Azure OpenAI stream error.';
      return {
        error: {
          message,
          ...(typeof rec['code'] === 'string' ? { code: rec['code'] } : {}),
          ...(typeof rec['type'] === 'string' ? { type: rec['type'] } : {}),
          raw: errObj,
        },
      };
    }

    return parseOpenAiWireFrame(frame, config.contextWindow);
  },
});

/**
 * Creates an `AiProvider` targeting an Azure OpenAI deployment
 * (`/openai/deployments/{deployment}/chat/completions?api-version=...`).
 */
export function createAzureOpenAiProvider(config: AzureOpenAiProviderConfig): AiProvider {
  const effectiveConfig: AzureOpenAiProviderConfig =
    config.model !== undefined ? config : { ...config, model: config.deployment };
  return createAiProvider(azureOpenAiWireDriver, effectiveConfig);
}
