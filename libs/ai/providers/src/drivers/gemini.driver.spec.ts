import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { injectAiAgent, provideAi, withFallbackProvider } from '@angular-helpers/ai';
import { createGeminiProvider, geminiWireDriver } from '../index';
import { getCitationDedupKey } from './driver-utils';
import {
  createWeatherTool,
  makeJsonResponse,
  makeStreamResponse,
  pngBase64,
  pngBytes,
  resolvedAnswerJsonSchema,
  standardAnswerSchema,
  wavBase64,
  wavBytes,
} from '../providers.test-utils';

describe('geminiWireDriver', () => {
  it('maps Gemini native systemInstruction, model role, SSE stream, responseSchema, and usageMetadata', async () => {
    let seenUrl = '';
    let seenKey = '';
    let seenBody: Record<string, unknown> = {};
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenKey = headers['x-goog-api-key'];
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return makeStreamResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Hola "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}],"usageMetadata":{"totalTokenCount":55}}\n\n',
      ]);
    });

    const provider = createGeminiProvider({
      model: 'gemini-2.5-flash',
      apiKey: 'gem-key',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({
      systemPrompt: 'System note',
      initialPrompts: [{ role: 'assistant', content: 'Prev reply' }],
    });

    let text = '';
    for await (const chunk of session.promptStructuredStreaming!('Hi', { type: 'object' })) {
      text = JSON.stringify(chunk);
    }

    expect(seenUrl).toContain('/models/gemini-2.5-flash:streamGenerateContent?alt=sse');
    expect(seenKey).toBe('gem-key');
    expect(seenBody['systemInstruction']).toEqual({ parts: [{ text: 'System note' }] });
    expect(seenBody['generationConfig']).toEqual({
      responseMimeType: 'application/json',
      responseSchema: { type: 'object' },
    });
    expect((seenBody['contents'] as Array<{ role: string }>).map((c) => c.role)).toEqual([
      'model',
      'user',
    ]);
    expect(text).toBe('');
    expect(session.contextUsage).toBe(55);
  });

  it('covers Gemini edge branches (non-streaming generateContent, string/empty frames, contextWindow)', () => {
    // Gemini: non-streaming generateContent, string frame, empty frame, contextWindow
    const geminiReq = geminiWireDriver.buildRequest({
      config: { model: 'gemini-2.5-flash', contextWindow: 32000 },
      messages: [{ role: 'user', content: 'Hi' }],
      options: {},
      stream: false,
    });
    expect(geminiReq.url).toContain(':generateContent');
    expect(geminiReq.headers).toBeUndefined();
    expect(geminiWireDriver.parseFrame('raw', { model: 'gemini-2.5-flash' })).toBeNull();
    expect(geminiWireDriver.parseFrame({}, { model: 'gemini-2.5-flash' })).toBeNull();
    expect(
      geminiWireDriver.parseFrame(
        { usageMetadata: { totalTokenCount: 12 } },
        { model: 'gemini-2.5-flash', contextWindow: 32000 },
      ),
    ).toEqual({ usage: { contextUsage: 12, contextWindow: 32000 } });
  });

  it('runs multi-step native tool turns on Gemini provider and normalizes missing call IDs', async () => {
    const seenBodies: Record<string, unknown>[] = [];
    let turn = 0;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      turn += 1;
      if (turn === 1) {
        return makeStreamResponse([
          'data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"get_weather","args":{"city":"Lisbon"}}}]}}],"usageMetadata":{"totalTokenCount":40}}\n\n',
        ]);
      }
      return makeStreamResponse([
        'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Lisbon is "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"22C and sunny."}]}}],"usageMetadata":{"totalTokenCount":72}}\n\n',
      ]);
    });

    const provider = createGeminiProvider({
      model: 'gemini-2.5-flash',
      apiKey: 'gem-key',
      fetch: mockFetch as typeof fetch,
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideAi(withFallbackProvider(() => provider))],
    });

    const agent = TestBed.runInInjectionContext(() =>
      injectAiAgent({
        tools: [createWeatherTool()],
      }),
    );

    const finalMsg = await agent.run('Weather in Lisbon?');
    expect(finalMsg?.content).toBe('Lisbon is 22C and sunny.');
    expect(agent.steps()[0].toolCalls[0].id).toMatch(/^gemini-call-\d+$/);
    expect(seenBodies[0]['tools']).toEqual([
      {
        functionDeclarations: [
          {
            name: 'get_weather',
            description: 'Look up current weather by city.',
            parameters: {
              type: 'object',
              properties: { city: { type: 'string' } },
              required: ['city'],
            },
          },
        ],
      },
    ]);

    const turn2Contents = seenBodies[1]['contents'] as Array<{
      role: string;
      parts: Array<Record<string, unknown>>;
    }>;
    expect(turn2Contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(turn2Contents[1].parts[0]).toEqual({
      functionCall: { name: 'get_weather', args: { city: 'Lisbon' } },
    });
    expect(turn2Contents[2].parts[0]).toEqual({
      functionResponse: {
        name: 'get_weather',
        response: { city: 'Lisbon', tempC: 22, condition: 'sunny' },
      },
    });
  });

  it('extracts separate input/output tokens and normalized finishReason from Gemini streaming and tool turns', async () => {
    const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('streamGenerateContent')) {
        return makeStreamResponse([
          'data: {"candidates":[{"content":{"parts":[{"text":"Gemini"}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":" ok"}]},"finishReason":"SAFETY"}],"usageMetadata":{"promptTokenCount":11,"candidatesTokenCount":5,"totalTokenCount":16}}\n\n',
        ]);
      }
      return makeJsonResponse({
        candidates: [
          {
            content: {
              parts: [{ functionCall: { name: 'weather', args: { city: 'Madrid' } } }],
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 22, candidatesTokenCount: 8, totalTokenCount: 30 },
      });
    });

    const provider = createGeminiProvider({
      model: 'gemini-2.5-flash',
      contextWindow: 1000000,
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession({});

    let text = '';
    for await (const chunk of session.promptStreaming('Hi')) {
      text += chunk;
    }
    expect(text).toBe('Gemini ok');
    expect(session.inputTokens).toBe(11);
    expect(session.outputTokens).toBe(5);
    expect(session.totalTokens).toBe(16);
    expect(session.contextUsage).toBe(16);
    expect(session.contextWindow).toBe(1000000);
    expect(session.finishReason).toBe('content-filter');

    const toolTurn = await session.promptToolTurn!({
      messages: [{ id: '1', role: 'user', content: 'weather', createdAt: new Date(0) }],
      tools: [{ name: 'weather', description: 'Weather', execute: () => 'sunny' }],
    });
    expect(toolTurn.toolCalls).toHaveLength(1);
    expect(session.inputTokens).toBe(22);
    expect(session.outputTokens).toBe(8);
    expect(session.totalTokens).toBe(30);
    expect(session.contextUsage).toBe(30);
    expect(session.finishReason).toBe('tool-calls');
  });

  it('geminiWireDriver serializes text and inlineData for images/audio and merges sampling into generationConfig', async () => {
    const req = await geminiWireDriver.buildRequest({
      config: { model: 'gemini-2.5-flash' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', value: 'Inspect media' },
            { type: 'image', value: pngBytes },
            { type: 'audio', value: wavBytes },
          ],
        },
      ],
      options: { samplingMode: 'most-predictable' },
      responseConstraint: { type: 'object', properties: { summary: { type: 'string' } } },
      stream: false,
    });

    const body = req.body as Record<string, unknown>;
    expect(body['generationConfig']).toEqual({
      responseMimeType: 'application/json',
      responseSchema: { type: 'object', properties: { summary: { type: 'string' } } },
      temperature: 0,
      topP: 0.1,
      topK: 1,
    });
    expect(body['contents']).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'Inspect media' },
          { inlineData: { mimeType: 'image/png', data: pngBase64 } },
          { inlineData: { mimeType: 'audio/wav', data: wavBase64 } },
        ],
      },
    ]);
  });

  it('normalizes Standard Schema responseSchema, sampling, and inlineData parts for Gemini', async () => {
    const bodies: Record<string, unknown>[] = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return makeJsonResponse({
        candidates: [{ content: { parts: [{ text: '{"answer":"gem"}' }] } }],
      });
    });

    const provider = createGeminiProvider({
      model: 'gemini-2.5-flash',
      apiKey: 'gem-key',
      fetch: mockFetch as typeof fetch,
    });

    const session = await provider.createSession({
      samplingMode: { temperature: 0.4, topP: 0.65, topK: 12 },
    });
    const result = await session.promptStructured<{ answer: string }>(
      {
        role: 'user',
        content: [
          { type: 'text', value: 'Analyze media' },
          { type: 'image', value: pngBytes },
          { type: 'audio', value: wavBytes },
        ],
      },
      standardAnswerSchema,
    );

    expect(result).toEqual({ answer: 'gem' });
    expect(bodies[0]['generationConfig']).toEqual({
      temperature: 0.4,
      topP: 0.65,
      topK: 12,
      responseMimeType: 'application/json',
      responseSchema: resolvedAnswerJsonSchema,
    });
    expect(bodies[0]['contents']).toEqual([
      {
        role: 'user',
        parts: [
          { text: 'Analyze media' },
          { inlineData: { mimeType: 'image/png', data: pngBase64 } },
          { inlineData: { mimeType: 'audio/wav', data: wavBase64 } },
        ],
      },
    ]);
  });

  it('routes Gemini thought parts to reasoning without polluting visible text or structured JSON', async () => {
    const chunk = geminiWireDriver.parseFrame(
      {
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'Let me think step by step. ' },
                { text: 'Final answer.' },
              ],
            },
          },
        ],
      },
      { model: 'gemini-2.5-flash' },
    );

    expect(chunk).toEqual({
      text: 'Final answer.',
      reasoning: 'Let me think step by step. ',
    });

    const thoughtOnlyChunk = geminiWireDriver.parseFrame(
      {
        candidates: [
          {
            content: {
              parts: [{ thought: true, text: 'Only reasoning here.' }],
            },
          },
        ],
      },
      { model: 'gemini-2.5-flash' },
    );

    expect(thoughtOnlyChunk).toEqual({
      reasoning: 'Only reasoning here.',
    });
    expect(thoughtOnlyChunk?.text).toBeUndefined();

    // Structured output with thought parts enabled must parse JSON cleanly without corruption
    let call = 0;
    const mockFetch = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return makeJsonResponse({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'Planning JSON fields...' },
                  { text: '{"answer":"clean-json"}' },
                ],
              },
            },
          ],
        });
      }
      return makeStreamResponse([
        'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"Drafting..."}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"{\\"answer\\":\\""}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"streamed\\"}"}]}}]}\n\n',
      ]);
    });

    const provider = createGeminiProvider({
      model: 'gemini-2.5-flash',
      apiKey: 'gem-key',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    const reasoningDeltas: string[] = [];
    const structured = await session.promptStructured<{ answer: string }>(
      'Return JSON',
      standardAnswerSchema,
      { onReasoningDelta: (delta) => reasoningDeltas.push(delta) },
    );
    expect(structured).toEqual({ answer: 'clean-json' });
    expect(reasoningDeltas).toEqual(['Planning JSON fields...']);
    expect(session.lastTurnReasoning).toBe('Planning JSON fields...');

    const streamReasoning: string[] = [];
    const snapshots: Array<{ answer?: string }> = [];
    for await (const snap of session.promptStructuredStreaming!<{ answer: string }>(
      'Stream JSON',
      standardAnswerSchema,
      { onReasoningDelta: (delta) => streamReasoning.push(delta) },
    )) {
      snapshots.push(snap);
    }
    expect(snapshots[snapshots.length - 1]).toEqual({ answer: 'streamed' });
    expect(streamReasoning).toEqual(['Drafting...']);
    expect(session.lastTurnReasoning).toBe('Drafting...');
  });

  it('extracts Gemini groundingMetadata and citationMetadata into chunk citations', async () => {
    const parsed = geminiWireDriver.parseFrame(
      {
        candidates: [
          {
            content: { parts: [{ text: 'Angular signals are reactive.' }] },
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: 'https://angular.dev/guide/signals', title: 'Angular Signals' } },
              ],
              groundingSupports: [
                {
                  segment: { startIndex: 0, endIndex: 29, text: 'Angular signals are reactive.' },
                  groundingChunkIndices: [0],
                },
              ],
            },
            citationMetadata: {
              citationSources: [
                {
                  uri: 'https://angular.dev/overview',
                  title: 'Angular Overview',
                  startIndex: 0,
                  endIndex: 15,
                  license: 'MIT',
                },
              ],
            },
          },
        ],
      },
      { model: 'gemini-2.5-flash' },
    );

    expect(parsed?.text).toBe('Angular signals are reactive.');
    expect(parsed?.citations).toEqual([
      {
        id: 'grounding-0',
        url: 'https://angular.dev/guide/signals',
        title: 'Angular Signals',
        snippet: 'Angular signals are reactive.',
        startIndex: 0,
        endIndex: 29,
        metadata: { chunkIndex: 0, source: 'web' },
      },
      {
        url: 'https://angular.dev/overview',
        title: 'Angular Overview',
        startIndex: 0,
        endIndex: 15,
        metadata: { license: 'MIT' },
      },
    ]);
  });

  it('preserves multiple groundingSupports spans for the same chunk through getCitationDedupKey and provider sessions', async () => {
    const groundingResponse = {
      candidates: [
        {
          content: {
            parts: [{ text: 'Signals track state. Computed signals derive values.' }],
          },
          groundingMetadata: {
            groundingChunks: [
              { web: { uri: 'https://angular.dev/guide/signals', title: 'Angular Signals' } },
            ],
            groundingSupports: [
              {
                segment: { startIndex: 0, endIndex: 20, text: 'Signals track state.' },
                groundingChunkIndices: [0],
              },
              {
                segment: {
                  startIndex: 21,
                  endIndex: 52,
                  text: 'Computed signals derive values.',
                },
                groundingChunkIndices: [0],
              },
              {
                // Duplicate of the first span — must be deduplicated
                segment: { startIndex: 0, endIndex: 20, text: 'Signals track state.' },
                groundingChunkIndices: [0],
              },
            ],
          },
        },
      ],
    };

    const parsed = geminiWireDriver.parseFrame(groundingResponse, { model: 'gemini-2.5-flash' });
    expect(parsed?.citations).toHaveLength(3);
    expect(parsed?.citations?.[0]?.id).toBe('grounding-0');
    expect(parsed?.citations?.[1]?.id).toBe('grounding-0');
    expect(getCitationDedupKey(parsed!.citations![0])).toBe('id:grounding-0|0|20');
    expect(getCitationDedupKey(parsed!.citations![1])).toBe('id:grounding-0|21|52');
    expect(getCitationDedupKey(parsed!.citations![2])).toBe('id:grounding-0|0|20');
    expect(getCitationDedupKey({ id: 'grounding-0', url: 'https://angular.dev' })).toBe(
      'id:grounding-0',
    );

    const mockFetch = vi.fn(async () => makeJsonResponse(groundingResponse));
    const provider = createGeminiProvider({
      model: 'gemini-2.5-flash',
      apiKey: 'gem-key',
      fetch: mockFetch as typeof fetch,
    });
    const session = await provider.createSession();

    const receivedCitations: unknown[] = [];
    await session.prompt('Explain signals', {
      onCitation: (citation) => receivedCitations.push(citation),
    });

    expect(receivedCitations).toHaveLength(2);
    expect(session.lastTurnCitations).toEqual([
      {
        id: 'grounding-0',
        title: 'Angular Signals',
        url: 'https://angular.dev/guide/signals',
        snippet: 'Signals track state.',
        startIndex: 0,
        endIndex: 20,
        metadata: { chunkIndex: 0, source: 'web' },
      },
      {
        id: 'grounding-0',
        title: 'Angular Signals',
        url: 'https://angular.dev/guide/signals',
        snippet: 'Computed signals derive values.',
        startIndex: 21,
        endIndex: 52,
        metadata: { chunkIndex: 0, source: 'web' },
      },
    ]);
  });
});
