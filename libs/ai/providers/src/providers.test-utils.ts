import { ReadableStream } from 'node:stream/web';
import { defineAiTool, type StandardSchemaV1 } from '@angular-helpers/ai';

export function makeStreamResponse(
  chunks: readonly string[],
  contentType = 'text/event-stream',
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': contentType } });
}

export function makeJsonResponse(payload: unknown, status = 200, statusText = 'OK'): Response {
  return new Response(JSON.stringify(payload), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function createStandardCitySchema(): StandardSchemaV1<{ city: string }, { city: string }> {
  return {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate: (value) => ({ value: value as { city: string } }),
      jsonSchema: {
        output: () => ({
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        }),
      },
    } as StandardSchemaV1<{ city: string }, { city: string }>['~standard'] & {
      jsonSchema: { output: () => Record<string, unknown> };
    },
  };
}

export function createWeatherTool() {
  return defineAiTool({
    name: 'get_weather',
    description: 'Look up current weather by city.',
    inputSchema: createStandardCitySchema(),
    execute: ({ city }) => ({ city, tempC: 22, condition: 'sunny' }),
  });
}

export const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const pngBase64 = 'iVBORw0KGgo=';
export const wavBytes = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
]);
export const wavBase64 = 'UklGRiQAAABXQVZF';
export const mp3Bytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]);
export const mp3Base64 = 'SUQzAwA=';

export const standardAnswerSchema: StandardSchemaV1<unknown, { answer: string }> = {
  '~standard': {
    version: 1,
    vendor: 'test-validator',
    validate: (value) => ({ value: value as { answer: string } }),
    jsonSchema: {
      output: () => ({
        type: 'object',
        properties: { answer: { type: 'string' } },
        required: ['answer'],
      }),
    },
  } as StandardSchemaV1['~standard'],
};

export const resolvedAnswerJsonSchema = {
  type: 'object',
  properties: { answer: { type: 'string' } },
  required: ['answer'],
};
