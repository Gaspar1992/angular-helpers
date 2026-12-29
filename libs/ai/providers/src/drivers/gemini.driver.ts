import { promptInputToText, type AiProvider } from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type { GeminiProviderConfig } from '../providers.types';

/**
 * Protocol driver for Google Gemini native REST API (`:generateContent` / `:streamGenerateContent?alt=sse`).
 */
export const geminiWireDriver = defineAiProviderDriver<GeminiProviderConfig>({
  id: 'gemini',
  streamFormat: 'sse',
  buildRequest({ config, messages, responseConstraint, stream }) {
    const baseUrl = trimTrailingSlash(
      config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta',
    );
    const action = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';

    const systemParts: Array<{ text: string }> = [];
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

    for (const msg of messages) {
      const text = promptInputToText(msg);
      if (msg.role === 'system') {
        systemParts.push({ text });
      } else {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts: [{ text }],
        });
      }
    }

    const body: Record<string, unknown> = {
      contents,
      ...(systemParts.length > 0 ? { systemInstruction: { parts: systemParts } } : {}),
    };

    if (responseConstraint) {
      body['generationConfig'] = {
        responseMimeType: 'application/json',
        responseSchema: responseConstraint,
      };
    }

    return {
      url: `${baseUrl}/models/${encodeURIComponent(config.model)}:${action}`,
      method: 'POST',
      headers: config.apiKey ? { 'x-goog-api-key': config.apiKey } : undefined,
      body,
    };
  },
  parseFrame(frame, config) {
    if (typeof frame === 'string') {
      return null;
    }

    const candidates = Array.isArray(frame['candidates']) ? frame['candidates'] : [];
    const firstCandidate = candidates[0] as Record<string, unknown> | undefined;
    const content = firstCandidate?.['content'] as Record<string, unknown> | undefined;
    const parts = Array.isArray(content?.['parts']) ? content['parts'] : [];

    let text = '';
    for (const part of parts) {
      const p = part as Record<string, unknown> | undefined;
      if (typeof p?.['text'] === 'string') {
        text += p['text'];
      }
    }

    const usageMeta = frame['usageMetadata'] as Record<string, unknown> | undefined;
    const totalTokens =
      typeof usageMeta?.['totalTokenCount'] === 'number' ? usageMeta['totalTokenCount'] : undefined;

    const usage =
      totalTokens !== undefined
        ? {
            contextUsage: totalTokens,
            ...(config.contextWindow !== undefined ? { contextWindow: config.contextWindow } : {}),
          }
        : undefined;

    if (text.length === 0 && usage === undefined) {
      return null;
    }

    return {
      ...(text.length > 0 ? { text } : {}),
      ...(usage ? { usage } : {}),
    };
  },
});

/**
 * Creates an `AiProvider` targeting Google Gemini's native REST API (`:streamGenerateContent?alt=sse`).
 */
export function createGeminiProvider(config: GeminiProviderConfig): AiProvider {
  return createAiProvider(geminiWireDriver, config);
}
