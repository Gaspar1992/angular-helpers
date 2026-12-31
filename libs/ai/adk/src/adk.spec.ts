// @vitest-environment node
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { createEvent, StreamingMode, type Event } from '@google/adk';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { defineAiTool, type StandardSchemaV1 } from '@angular-helpers/ai';
import { createAdkProxyProvider } from '@angular-helpers/ai/providers';
import {
  ADK_SSE_DONE_FRAME,
  buildAdkUserContent,
  createAdkExpressHandler,
  createAdkStreamTranslationState,
  createAdkWebHandler,
  formatSseDataFrame,
  jsonSchemaToGeminiSchema,
  sanitizeSessionId,
  toAdkFunctionTool,
  translateAdkEventToFrames,
  type AdkRunnerLike,
} from './index';

function makeEvent(overrides: Parameters<typeof createEvent>[0] = {}): Event {
  return createEvent({
    invocationId: 'inv-1',
    author: 'assistant',
    ...overrides,
  });
}

async function readSseFrames(response: Response): Promise<Array<Record<string, unknown> | string>> {
  const text = await response.text();
  const frames: Array<Record<string, unknown> | string> = [];
  for (const rawBlock of text.split('\n\n')) {
    const trimmed = rawBlock.trim();
    if (!trimmed.startsWith('data:')) {
      continue;
    }
    const payload = trimmed.slice(5).trim();
    if (payload === '[DONE]') {
      frames.push('[DONE]');
      continue;
    }
    frames.push(JSON.parse(payload) as Record<string, unknown>);
  }
  return frames;
}

describe('@angular-helpers/ai/adk', () => {
  describe('translateAdkEventToFrames()', () => {
    it('translates partial content deltas and deduplicates the final aggregated content event', () => {
      const state = createAdkStreamTranslationState();

      const partial1 = translateAdkEventToFrames(
        makeEvent({ partial: true, content: { role: 'model', parts: [{ text: 'Hello ' }] } }),
        {},
        state,
      );
      const partial2 = translateAdkEventToFrames(
        makeEvent({ partial: true, content: { role: 'model', parts: [{ text: 'world!' }] } }),
        {},
        state,
      );
      const finalEvent = translateAdkEventToFrames(
        makeEvent({
          partial: false,
          content: { role: 'model', parts: [{ text: 'Hello world!' }] },
          usageMetadata: {
            promptTokenCount: 12,
            candidatesTokenCount: 5,
            totalTokenCount: 17,
          },
        }),
        {},
        state,
      );

      expect(partial1).toEqual([{ text: 'Hello ' }]);
      expect(partial2).toEqual([{ text: 'world!' }]);
      expect(finalEvent).toEqual([
        {
          usage: {
            inputTokens: 12,
            outputTokens: 5,
            contextUsage: 17,
          },
        },
      ]);
      expect(state.sawPartialContent).toBe(false);
    });

    it('emits non-partial content when no partial events preceded it', () => {
      const state = createAdkStreamTranslationState();
      const frames = translateAdkEventToFrames(
        makeEvent({ content: { role: 'model', parts: [{ text: 'Complete reply' }] } }),
        {},
        state,
      );
      expect(frames).toEqual([{ text: 'Complete reply' }]);
    });

    it('translates tool_call, tool_result, thought, and error structured events', () => {
      const state = createAdkStreamTranslationState();

      const toolCallEvent = makeEvent({
        content: {
          role: 'model',
          parts: [
            { text: 'Thinking...', thought: true },
            {
              functionCall: {
                id: 'call-1',
                name: 'get_weather',
                args: { city: 'Madrid' },
              },
            },
          ],
        },
      });

      // Thoughts omitted by default
      expect(translateAdkEventToFrames(toolCallEvent, {}, state)).toEqual([
        {
          toolCalls: [{ id: 'call-1', name: 'get_weather', args: { city: 'Madrid' } }],
        },
      ]);

      // Thoughts included when includeThoughts: true
      expect(translateAdkEventToFrames(toolCallEvent, { includeThoughts: true }, state)).toEqual([
        { thought: 'Thinking...' },
        {
          toolCalls: [{ id: 'call-1', name: 'get_weather', args: { city: 'Madrid' } }],
        },
      ]);

      // Tool result resets partial state so post-tool answer streams cleanly
      state.sawPartialContent = true;
      const toolResultEvent = makeEvent({
        content: {
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: 'call-1',
                name: 'get_weather',
                response: { tempC: 22 },
              },
            },
          ],
        },
      });

      expect(translateAdkEventToFrames(toolResultEvent, {}, state)).toEqual([
        {
          toolResult: {
            id: 'call-1',
            name: 'get_weather',
            response: { tempC: 22 },
          },
        },
      ]);
      expect(state.sawPartialContent).toBe(false);

      // Tool events can be suppressed via includeToolEvents: false
      expect(
        translateAdkEventToFrames(toolResultEvent, { includeToolEvents: false }, state),
      ).toEqual([]);

      // Error events
      const errorEvent = makeEvent({
        errorCode: 'RATE_LIMIT',
        errorMessage: 'Quota exceeded',
      });
      expect(translateAdkEventToFrames(errorEvent)).toEqual([
        { error: { message: 'Quota exceeded' } },
      ]);
    });

    it('formats SSE data frames consistently', () => {
      expect(formatSseDataFrame({ text: 'Hi' })).toBe('data: {"text":"Hi"}\n\n');
      expect(ADK_SSE_DONE_FRAME).toBe('data: [DONE]\n\n');
    });
  });

  describe('toAdkFunctionTool()', () => {
    it('converts JSON Schema descriptors to Gemini Schema and validates arguments at runtime', async () => {
      const executeSpy = vi.fn((args: { city: string; units?: 'c' | 'f' }) => ({
        city: args.city,
        units: args.units ?? 'c',
        temp: 24,
      }));

      const descriptor = defineAiTool({
        name: 'get_weather',
        description: 'Get current weather for a city',
        inputSchema: {
          type: 'object',
          properties: {
            city: { type: 'string', description: 'City name', pattern: '^[A-Za-z ]+$' },
            units: { type: 'string', enum: ['c', 'f'], default: 'c' },
            days: { type: 'integer', minimum: 1, maximum: 7 },
            tags: { type: 'array', items: { type: 'string' } },
          },
          required: ['city'],
        } as const,
        execute: executeSpy,
      });

      const adkTool = toAdkFunctionTool(descriptor);
      const decl = adkTool._getDeclaration();

      expect(decl.name).toBe('get_weather');
      expect(decl.description).toBe('Get current weather for a city');
      expect(decl.parameters).toEqual({
        type: 'OBJECT',
        properties: {
          city: { type: 'STRING', description: 'City name', pattern: '^[A-Za-z ]+$' },
          units: { type: 'STRING', enum: ['c', 'f'], default: 'c' },
          days: { type: 'INTEGER', minimum: 1, maximum: 7 },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['city'],
      });

      const approvalTool = toAdkFunctionTool({
        ...descriptor,
        needsApproval: true,
      });
      expect(await approvalTool.checkRequireConfirmation({ city: 'Lisbon' })).toBe(true);

      const result = await adkTool.runAsync({
        args: { city: 'Lisbon', units: 'c' },
        toolContext: undefined as never,
      });
      expect(result).toEqual({ city: 'Lisbon', units: 'c', temp: 24 });
      expect(executeSpy).toHaveBeenCalledWith({ city: 'Lisbon', units: 'c' }, undefined);

      // Invalid args fail runtime schema validation inside execute
      await expect(
        adkTool.runAsync({
          args: { units: 'c' },
          toolContext: undefined as never,
        }),
      ).rejects.toThrow();
    });

    it('supports Standard Schema v1 descriptors with jsonSchema extraction and validation', async () => {
      const standardSchema: StandardSchemaV1<unknown, { query: string; limit: number }> = {
        '~standard': {
          version: 1,
          vendor: 'custom-test',
          jsonSchema: {
            input: () => ({
              type: 'object',
              properties: {
                query: { type: 'string', description: 'Search query' },
                limit: { type: ['number', 'null'], description: 'Max results' },
              },
              required: ['query'],
            }),
            output: () => ({
              type: 'object',
              properties: {
                query: { type: 'string', description: 'Search query' },
                limit: { type: ['number', 'null'], description: 'Max results' },
              },
              required: ['query'],
            }),
          },
          validate(value) {
            if (
              typeof value === 'object' &&
              value !== null &&
              typeof (value as Record<string, unknown>)['query'] === 'string'
            ) {
              const rec = value as Record<string, unknown>;
              return {
                value: {
                  query: String(rec['query']).trim(),
                  limit: typeof rec['limit'] === 'number' ? rec['limit'] : 10,
                },
              };
            }
            return {
              issues: [{ message: 'query must be a string', path: ['query'] }],
            };
          },
        },
      };

      const executeSpy = vi.fn((args: { query: string; limit: number }) => args);
      const descriptor = defineAiTool({
        name: 'search_docs',
        description: 'Search Angular Helpers documentation',
        inputSchema: standardSchema,
        needsApproval: (args) => args.limit > 50,
        execute: executeSpy,
      });

      const adkTool = toAdkFunctionTool(descriptor);
      const decl = adkTool._getDeclaration();

      expect(decl.parameters).toEqual({
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING', description: 'Search query' },
          limit: { type: 'NUMBER', nullable: true, description: 'Max results' },
        },
        required: ['query'],
      });

      expect(await adkTool.checkRequireConfirmation({ query: 'signals', limit: 100 })).toBe(true);
      expect(await adkTool.checkRequireConfirmation({ query: 'signals', limit: 5 })).toBe(false);

      const res = await adkTool.runAsync({
        args: { query: '  signals  ' },
        toolContext: undefined as never,
      });
      expect(res).toEqual({ query: 'signals', limit: 10 });

      await expect(
        adkTool.runAsync({
          args: { query: 123 },
          toolContext: undefined as never,
        }),
      ).rejects.toThrow();
    });

    it('handles tools without inputSchema and edge cases in jsonSchemaToGeminiSchema()', async () => {
      const adkTool = toAdkFunctionTool({
        name: 'ping',
        description: 'Ping server',
        execute: () => 'pong',
      });
      expect(adkTool._getDeclaration().parameters).toEqual({ type: 'OBJECT', properties: {} });
      expect(await adkTool.runAsync({ args: {}, toolContext: undefined as never })).toBe('pong');

      expect(jsonSchemaToGeminiSchema(null)).toEqual({ type: 'OBJECT', properties: {} });
      expect(jsonSchemaToGeminiSchema({ type: ['string', 'number'] })).toEqual({
        anyOf: [{ type: 'STRING' }, { type: 'NUMBER' }],
      });
      expect(
        jsonSchemaToGeminiSchema({
          title: 'Union',
          anyOf: [{ type: 'string' }, { type: 'boolean' }],
        }),
      ).toEqual({
        title: 'Union',
        anyOf: [{ type: 'STRING' }, { type: 'BOOLEAN' }],
      });
    });

    it('validates JSON Schema primitive types, enums, array items, and Standard Schema fallbacks', async () => {
      const schemaTool = toAdkFunctionTool({
        name: 'validate_types',
        description: 'Validate all JSON Schema primitive types',
        inputSchema: {
          type: 'object',
          properties: {
            count: { type: 'number' },
            retries: { type: 'integer' },
            active: { type: 'boolean' },
            empty: { type: 'null' },
            tags: { type: 'array', items: { type: 'string' } },
            mode: { type: 'string', enum: ['fast', 'accurate'] },
            meta: { type: 'object' },
            extra: { type: 'custom' },
          },
        } as const,
        execute: (args) => args,
      });

      const validPayload = {
        count: 1.5,
        retries: 3,
        active: true,
        empty: null,
        tags: ['a', 'b'],
        mode: 'fast',
        meta: { ok: true },
        extra: 'anything',
      };
      expect(
        await schemaTool.runAsync({ args: validPayload, toolContext: undefined as never }),
      ).toEqual(validPayload);

      await expect(
        schemaTool.runAsync({ args: { mode: 'invalid' }, toolContext: undefined as never }),
      ).rejects.toThrow(/Expected one of/);

      await expect(
        schemaTool.runAsync({ args: { tags: ['ok', 42] }, toolContext: undefined as never }),
      ).rejects.toThrow(/tags\.1/);

      await expect(
        schemaTool.runAsync({ args: { retries: 1.5 }, toolContext: undefined as never }),
      ).rejects.toThrow(/Expected integer/);

      // Standard Schema with input-only jsonSchema and no jsonSchema fallback
      const inputOnlySchema: StandardSchemaV1<unknown, { id: string }> = {
        '~standard': {
          version: 1,
          vendor: 'test',
          jsonSchema: {
            input: () => ({
              type: 'object',
              properties: { id: { type: 'string' } },
              required: ['id'],
            }),
          },
          validate: (v) => ({ value: v as { id: string } }),
        },
      };
      const inputOnlyTool = toAdkFunctionTool({
        name: 'input_only',
        description: 'Input-only schema',
        inputSchema: inputOnlySchema,
        execute: (args) => args,
      });
      expect(inputOnlyTool._getDeclaration().parameters).toEqual({
        type: 'OBJECT',
        properties: { id: { type: 'STRING' } },
        required: ['id'],
      });

      const noJsonSchema: StandardSchemaV1<unknown, Record<string, unknown>> = {
        '~standard': {
          version: 1,
          vendor: 'test',
          validate: (v) => ({ value: v as Record<string, unknown> }),
        },
      };
      const fallbackTool = toAdkFunctionTool({
        name: 'fallback_schema',
        description: 'Fallback schema',
        inputSchema: noJsonSchema,
        execute: (args) => args,
      });
      expect(fallbackTool._getDeclaration().parameters).toEqual({
        type: 'OBJECT',
      });
    });
  });

  describe('createAdkWebHandler()', () => {
    it('dispatches stateful requests to runner.runAsync with StreamingMode.SSE and enforces server userId + maxLlmCalls', async () => {
      const runAsyncSpy = vi.fn(async function* () {
        yield makeEvent({ partial: true, content: { role: 'model', parts: [{ text: 'Hi ' }] } });
        yield makeEvent({ partial: true, content: { role: 'model', parts: [{ text: 'there' }] } });
        yield makeEvent({
          partial: false,
          content: { role: 'model', parts: [{ text: 'Hi there' }] },
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, totalTokenCount: 14 },
        });
      });
      const runEphemeralSpy = vi.fn();

      const runner: AdkRunnerLike = {
        runAsync: runAsyncSpy as unknown as AdkRunnerLike['runAsync'],
        runEphemeral: runEphemeralSpy as unknown as AdkRunnerLike['runEphemeral'],
      };

      const handler = createAdkWebHandler({
        runner,
        resolveUserId: (req) => req.headers.get('x-auth-user') ?? 'server-user-1',
        maxLlmCalls: 5,
      });

      const response = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-auth-user': 'verified-alice' },
          body: JSON.stringify({
            // Attempted client spoofing of userId/apiKey must be ignored
            userId: 'spoofed-admin',
            apiKey: 'fake-key',
            sessionId: 'sess-42',
            messages: [
              { role: 'user', content: 'First message' },
              { role: 'assistant', content: 'First answer' },
              { role: 'user', content: 'Second message' },
            ],
            stateDelta: { locale: 'en' },
            stream: true,
          }),
        }),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');

      const frames = await readSseFrames(response);
      expect(frames).toEqual([
        { text: 'Hi ' },
        { text: 'there' },
        { usage: { inputTokens: 10, outputTokens: 4, contextUsage: 14 } },
        '[DONE]',
      ]);

      expect(runEphemeralSpy).not.toHaveBeenCalled();
      expect(runAsyncSpy).toHaveBeenCalledTimes(1);
      const callArg = runAsyncSpy.mock.calls[0][0];
      expect(callArg.userId).toBe('verified-alice');
      expect(callArg.sessionId).toBe('sess-42');
      expect(callArg.newMessage).toEqual({ role: 'user', parts: [{ text: 'Second message' }] });
      expect(callArg.stateDelta).toEqual({ locale: 'en' });
      expect(callArg.runConfig).toEqual({
        streamingMode: StreamingMode.SSE,
        maxLlmCalls: 5,
      });
      expect(callArg.abortSignal).toBeInstanceOf(AbortSignal);
    });

    it('dispatches stateless requests to runner.runEphemeral when sessionId is omitted or stateless: true', async () => {
      const runAsyncSpy = vi.fn();
      const runEphemeralSpy = vi.fn(async function* () {
        yield makeEvent({ content: { role: 'model', parts: [{ text: '{"ok":true}' }] } });
      });

      const runner: AdkRunnerLike = {
        runAsync: runAsyncSpy as unknown as AdkRunnerLike['runAsync'],
        runEphemeral: runEphemeralSpy as unknown as AdkRunnerLike['runEphemeral'],
      };

      const handler = createAdkWebHandler({ runner });

      // Stateless via omitted sessionId + stream: false
      const res1 = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: [
              { role: 'system', content: 'Return JSON' },
              { role: 'user', content: 'Check status' },
            ],
            stream: false,
          }),
        }),
      );

      expect(res1.status).toBe(200);
      expect(await res1.json()).toEqual({ text: '{"ok":true}' });
      expect(runAsyncSpy).not.toHaveBeenCalled();
      expect(runEphemeralSpy).toHaveBeenCalledTimes(1);
      expect(runEphemeralSpy.mock.calls[0][0].userId).toBe('anonymous');
      expect(runEphemeralSpy.mock.calls[0][0].runConfig).toEqual({
        streamingMode: StreamingMode.NONE,
        maxLlmCalls: 10,
      });
      expect(runEphemeralSpy.mock.calls[0][0].newMessage).toEqual({
        role: 'user',
        parts: [{ text: 'System: Return JSON\n\nUser: Check status' }],
      });

      // Stateless forced via stateless: true even if sessionId is sent
      const res2 = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: 'Single turn',
            sessionId: 'ignored-session',
            stateless: true,
          }),
        }),
      );

      expect(res2.status).toBe(200);
      expect(await readSseFrames(res2)).toEqual([{ text: '{"ok":true}' }, '[DONE]']);
      expect(runEphemeralSpy).toHaveBeenCalledTimes(2);
      expect(runAsyncSpy).not.toHaveBeenCalled();
    });

    it('propagates AbortSignal to runner.runAsync and cancels generator on client disconnect', async () => {
      let receivedSignal: AbortSignal | undefined;
      let generatorReturned = false;

      const runner: AdkRunnerLike = {
        runAsync: async function* (params) {
          receivedSignal = params.abortSignal;
          try {
            yield makeEvent({
              partial: true,
              content: { role: 'model', parts: [{ text: 'Part 1' }] },
            });
            await new Promise<void>((resolve) => {
              params.abortSignal?.addEventListener('abort', () => resolve(), { once: true });
            });
            yield makeEvent({
              partial: true,
              content: { role: 'model', parts: [{ text: 'Part 2' }] },
            });
          } finally {
            generatorReturned = true;
          }
        } as AdkRunnerLike['runAsync'],
        runEphemeral: vi.fn() as unknown as AdkRunnerLike['runEphemeral'],
      };

      const handler = createAdkWebHandler({ runner });
      const clientAbort = new AbortController();

      const response = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: 'abort-sess',
            prompt: 'Stream until cancelled',
          }),
          signal: clientAbort.signal,
        }),
      );

      const reader = response.body!.getReader();
      const firstChunk = await reader.read();
      expect(new TextDecoder().decode(firstChunk.value)).toBe('data: {"text":"Part 1"}\n\n');
      expect(receivedSignal?.aborted).toBe(false);

      clientAbort.abort();
      await reader.cancel();

      expect(receivedSignal?.aborted).toBe(true);
      await vi.waitFor(() => {
        expect(generatorReturned).toBe(true);
      });
    });

    it('validates payloads and rejects invalid methods, JSON, messages, sessionId, and config', async () => {
      const runner: AdkRunnerLike = {
        runAsync: vi.fn() as unknown as AdkRunnerLike['runAsync'],
        runEphemeral: vi.fn() as unknown as AdkRunnerLike['runEphemeral'],
      };

      expect(() => createAdkWebHandler({ runner, maxLlmCalls: 0 })).toThrow(RangeError);
      expect(() => createAdkWebHandler({ runner, maxLlmCalls: 1.5 })).toThrow(RangeError);

      const handler = createAdkWebHandler({ runner, maxMessages: 2, maxMessageLength: 10 });

      const getRes = await handler(new Request('http://localhost/api/ai/adk', { method: 'GET' }));
      expect(getRes.status).toBe(405);

      const badJsonRes = await handler(
        new Request('http://localhost/api/ai/adk', { method: 'POST', body: '{bad' }),
      );
      expect(badJsonRes.status).toBe(400);

      const emptyRes = await handler(
        new Request('http://localhost/api/ai/adk', { method: 'POST', body: JSON.stringify({}) }),
      );
      expect(emptyRes.status).toBe(400);

      const tooManyRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({
            messages: [
              { role: 'user', content: '1' },
              { role: 'user', content: '2' },
              { role: 'user', content: '3' },
            ],
          }),
        }),
      );
      expect(tooManyRes.status).toBe(400);

      const tooLongRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: '12345678901' }),
        }),
      );
      expect(tooLongRes.status).toBe(400);

      const traversalRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: 'hi', sessionId: '../etc/passwd' }),
        }),
      );
      expect(traversalRes.status).toBe(400);

      const unauthHandler = createAdkWebHandler({ runner, resolveUserId: () => '   ' });
      const unauthRes = await unauthHandler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: 'hi' }),
        }),
      );
      expect(unauthRes.status).toBe(401);

      expect(sanitizeSessionId('  valid_session-1:abc  ')).toBe('valid_session-1:abc');
      expect(sanitizeSessionId(undefined)).toBeUndefined();
      expect(sanitizeSessionId('   ')).toBeUndefined();
      expect(() => sanitizeSessionId(123)).toThrow();
      expect(
        buildAdkUserContent(
          [
            { role: 'system', content: 'Sys' },
            { role: 'user', content: 'Hi' },
            { role: 'assistant', content: 'Hello' },
            { role: 'tool', content: '{"ok":1}' },
          ],
          true,
        ),
      ).toEqual({
        role: 'user',
        parts: [{ text: 'System: Sys\n\nUser: Hi\n\nAssistant: Hello\n\nTool: {"ok":1}' }],
      });

      const arrayBodyRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify([1, 2, 3]),
        }),
      );
      expect(arrayBodyRes.status).toBe(400);

      const badMsgRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ messages: ['not-an-object'] }),
        }),
      );
      expect(badMsgRes.status).toBe(400);

      const badRoleRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ messages: [{ role: 'invalid', content: 'hi' }] }),
        }),
      );
      expect(badRoleRes.status).toBe(400);

      const badContentRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ messages: [{ role: 'user', content: 123 }] }),
        }),
      );
      expect(badContentRes.status).toBe(400);

      const emptyPromptRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: '   ' }),
        }),
      );
      expect(emptyPromptRes.status).toBe(400);

      const badStateDeltaRes = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: 'hi', stateDelta: 'bad' }),
        }),
      );
      expect(badStateDeltaRes.status).toBe(400);
    });

    it('handles async runner factory, resolveSessionId, non-streaming toolCalls/usage, and runner errors', async () => {
      const onError = vi.fn();
      const nonStreamRunner: AdkRunnerLike = {
        runAsync: async function* () {
          yield makeEvent({
            content: {
              role: 'model',
              parts: [
                { text: 'Calling tool' },
                { functionCall: { id: 'tc-1', name: 'lookup', args: { id: 1 } } },
              ],
            },
            usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2, totalTokenCount: 5 },
          });
        } as AdkRunnerLike['runAsync'],
        runEphemeral: vi.fn() as unknown as AdkRunnerLike['runEphemeral'],
      };

      const handler = createAdkWebHandler({
        runner: async () => nonStreamRunner,
        resolveSessionId: (_req, payload) => payload.sessionId ?? 'resolved-sess',
        onError,
      });

      const res = await handler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          headers: { 'x-adk-session-id': 'hdr-sess' },
          body: JSON.stringify({ prompt: 'Run tool', stream: false }),
        }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        text: 'Calling tool',
        toolCalls: [{ id: 'tc-1', name: 'lookup', args: { id: 1 } }],
        usage: { inputTokens: 3, outputTokens: 2, contextUsage: 5 },
      });

      // Invalid resolveSessionId throws 400
      const badSessHandler = createAdkWebHandler({
        runner: nonStreamRunner,
        resolveSessionId: () => '../bad',
      });
      const badSessRes = await badSessHandler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: 'hi' }),
        }),
      );
      expect(badSessRes.status).toBe(400);

      // Runner throwing in streaming & non-streaming modes
      const makeFailingStream = (message: string) => ({
        [Symbol.asyncIterator]() {
          return this;
        },
        async next() {
          throw new Error(message);
        },
        async return() {
          return { done: true as const, value: undefined };
        },
        async throw(err: unknown) {
          throw err;
        },
      });
      const failingRunner: AdkRunnerLike = {
        runAsync: (() =>
          makeFailingStream('Upstream boom')) as unknown as AdkRunnerLike['runAsync'],
        runEphemeral: (() =>
          makeFailingStream('Ephemeral boom')) as unknown as AdkRunnerLike['runEphemeral'],
      };
      const failHandler = createAdkWebHandler({ runner: failingRunner, onError });

      const failStreamRes = await failHandler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: 'hi', stream: true }),
        }),
      );
      expect(await readSseFrames(failStreamRes)).toEqual([
        { error: { message: 'ADK agent execution failed.' } },
        '[DONE]',
      ]);

      const failJsonRes = await failHandler(
        new Request('http://localhost/api/ai/adk', {
          method: 'POST',
          body: JSON.stringify({ prompt: 'hi', stream: false }),
        }),
      );
      expect(failJsonRes.status).toBe(500);
      expect(onError).toHaveBeenCalledTimes(2);
    });

    it('integrates end-to-end with createAdkProxyProvider()', async () => {
      const seenSessions: string[] = [];
      const runner: AdkRunnerLike = {
        runAsync: async function* (params) {
          seenSessions.push(params.sessionId);
          yield makeEvent({
            partial: true,
            content: { role: 'model', parts: [{ text: 'Echo: ' }] },
          });
          yield makeEvent({
            partial: true,
            content: {
              role: 'model',
              parts: [{ text: params.newMessage?.parts?.[0]?.text ?? '' }],
            },
          });
          yield makeEvent({
            partial: false,
            content: {
              role: 'model',
              parts: [{ text: `Echo: ${params.newMessage?.parts?.[0]?.text ?? ''}` }],
            },
            usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 6, totalTokenCount: 14 },
          });
        } as AdkRunnerLike['runAsync'],
        runEphemeral: vi.fn() as unknown as AdkRunnerLike['runEphemeral'],
      };

      const webHandler = createAdkWebHandler({ runner });
      const provider = createAdkProxyProvider({
        url: 'http://localhost/api/ai/adk',
        fetch: (input, init) => webHandler(new Request(input, init)),
      });

      const session = await provider.createSession({});
      const chunks: string[] = [];
      for await (const chunk of session.promptStreaming!('Angular SSR')) {
        chunks.push(chunk);
      }

      expect(chunks.join('')).toBe('Echo: Angular SSR');
      expect(session.contextUsage).toBe(14);
      expect(seenSessions).toHaveLength(1);
      expect(seenSessions[0]).toBe(provider.getSessionId());
    });
  });

  describe('createAdkExpressHandler()', () => {
    function createMockExpressPair(options: {
      body?: unknown;
      rawBody?: string;
      headers?: Record<string, string>;
    }) {
      const reqStream = Readable.from(options.rawBody ? [Buffer.from(options.rawBody)] : []);
      const req = Object.assign(reqStream, {
        method: 'POST',
        protocol: 'http',
        originalUrl: '/api/ai/adk',
        url: '/api/ai/adk',
        headers: options.headers ?? { host: 'localhost:4000', 'content-type': 'application/json' },
        body: options.body,
        get(name: string) {
          return (this.headers as Record<string, string>)[name.toLowerCase()];
        },
      }) as unknown as ExpressRequest;

      const resEmitter = new EventEmitter();
      const writtenChunks: string[] = [];
      const responseHeaders = new Map<string, string>();
      let statusCode = 200;
      let writableEnded = false;
      let headersSent = false;

      const res = Object.assign(resEmitter, {
        get writableEnded() {
          return writableEnded;
        },
        get headersSent() {
          return headersSent;
        },
        status(code: number) {
          statusCode = code;
          return this;
        },
        setHeader(key: string, value: string) {
          responseHeaders.set(key.toLowerCase(), value);
        },
        flushHeaders() {
          headersSent = true;
        },
        write(chunk: Buffer | string) {
          headersSent = true;
          writtenChunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
          return true;
        },
        end() {
          writableEnded = true;
          headersSent = true;
          resEmitter.emit('finish');
          resEmitter.emit('close');
          return this;
        },
      }) as unknown as ExpressResponse;

      return {
        req,
        res,
        resEmitter,
        getStatus: () => statusCode,
        getHeaders: () => responseHeaders,
        getBody: () => writtenChunks.join(''),
      };
    }

    it('streams SSE frames to Express response with pre-parsed req.body', async () => {
      const runner: AdkRunnerLike = {
        runAsync: async function* () {
          yield makeEvent({
            partial: true,
            content: { role: 'model', parts: [{ text: 'Hello Express' }] },
          });
        } as AdkRunnerLike['runAsync'],
        runEphemeral: vi.fn() as unknown as AdkRunnerLike['runEphemeral'],
      };

      const expressHandler = createAdkExpressHandler({ runner });
      const { req, res, resEmitter, getStatus, getHeaders, getBody } = createMockExpressPair({
        body: { sessionId: 'exp-1', prompt: 'Hi' },
      });

      const finished = new Promise<void>((resolve) => {
        resEmitter.once('finish', () => resolve());
      });

      expressHandler(req, res, vi.fn());
      await finished;

      expect(getStatus()).toBe(200);
      expect(getHeaders().get('content-type')).toContain('text/event-stream');
      expect(getBody()).toBe('data: {"text":"Hello Express"}\n\ndata: [DONE]\n\n');
    });

    it('aborts the ADK runner when the Express client closes the connection early', async () => {
      let receivedSignal: AbortSignal | undefined;
      const runner: AdkRunnerLike = {
        runAsync: async function* (params) {
          receivedSignal = params.abortSignal;
          yield makeEvent({
            partial: true,
            content: { role: 'model', parts: [{ text: 'First' }] },
          });
          await new Promise<void>((resolve) => {
            params.abortSignal?.addEventListener('abort', () => resolve(), { once: true });
          });
        } as AdkRunnerLike['runAsync'],
        runEphemeral: vi.fn() as unknown as AdkRunnerLike['runEphemeral'],
      };

      const expressHandler = createAdkExpressHandler({ runner });
      const { req, res, resEmitter } = createMockExpressPair({
        rawBody: JSON.stringify({ sessionId: 'exp-abort', prompt: 'Keep streaming' }),
      });

      expressHandler(req, res, vi.fn());

      await vi.waitFor(() => {
        expect(receivedSignal).toBeDefined();
      });
      expect(receivedSignal?.aborted).toBe(false);

      resEmitter.emit('close');

      await vi.waitFor(() => {
        expect(receivedSignal?.aborted).toBe(true);
      });
    });
  });
});
