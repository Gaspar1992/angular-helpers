import { describe, expect, it, vi } from 'vitest';
import { createAdkProxyProvider } from '../index';
import { makeStreamResponse } from '../providers.test-utils';

describe('createAdkProxyProvider', () => {
  it('manages sessionId, stateless mode, stateDelta, and usage frames via createAdkProxyProvider()', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return makeStreamResponse([
        'data: {"text":"Hello ADK"}\n\n',
        'data: {"usage":{"inputTokens":15,"outputTokens":7,"contextUsage":22,"contextWindow":8192}}\n\n',
        'data: [DONE]\n\n',
      ]);
    });

    const provider = createAdkProxyProvider({
      url: '/api/ai/adk',
      stateDelta: () => ({ theme: 'dark' }),
      fetch: mockFetch as typeof fetch,
    });

    const initialSessionId = provider.getSessionId();
    expect(typeof initialSessionId).toBe('string');
    expect(initialSessionId!.length).toBeGreaterThan(0);

    const session = await provider.createSession({});
    let out = '';
    for await (const chunk of session.promptStreaming!('Hi')) {
      out += chunk;
    }

    expect(out).toBe('Hello ADK');
    expect(session.contextUsage).toBe(22);
    expect(session.contextWindow).toBe(8192);
    expect(capturedBodies[0]['sessionId']).toBe(initialSessionId);
    expect(capturedBodies[0]['stateDelta']).toEqual({ theme: 'dark' });
    expect(capturedBodies[0]['stateless']).toBeUndefined();

    // setSessionId overrides active sessionId
    provider.setSessionId('custom-session-99');
    expect(provider.getSessionId()).toBe('custom-session-99');
    for await (const _chunk of session.promptStreaming!('Turn 2')) {
      // consume
    }
    expect(capturedBodies[1]['sessionId']).toBe('custom-session-99');

    // resetSession generates a fresh ID
    const resetId = provider.resetSession();
    expect(resetId).toBeDefined();
    expect(resetId).not.toBe('custom-session-99');
    expect(provider.getSessionId()).toBe(resetId);

    // Stateless mode omits sessionId and sends stateless: true
    const statelessProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      stateless: true,
      fetch: mockFetch as typeof fetch,
    });
    expect(statelessProvider.getSessionId()).toBeUndefined();
    expect(statelessProvider.resetSession()).toBeUndefined();

    const statelessSession = await statelessProvider.createSession({});
    for await (const _chunk of statelessSession.promptStreaming!('One-shot')) {
      // consume
    }
    expect(capturedBodies[2]['stateless']).toBe(true);
    expect(capturedBodies[2]['sessionId']).toBeUndefined();

    // Dynamic sessionId getter + autoSessionId: false
    let dynamicId: string | undefined = 'dyn-1';
    const dynamicProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      sessionId: () => dynamicId,
      autoSessionId: false,
      fetch: mockFetch as typeof fetch,
    });
    expect(dynamicProvider.getSessionId()).toBe('dyn-1');
    dynamicId = undefined;
    expect(dynamicProvider.getSessionId()).toBeUndefined();
    expect(dynamicProvider.resetSession()).toBeUndefined();
    expect(await dynamicProvider.availability()).toBe('available');

    // Static sessionId + custom mapRequest
    const customProvider = createAdkProxyProvider({
      url: '/api/ai/adk',
      sessionId: 'static-sess',
      mapRequest: (ctx) => ({ customPrompt: ctx.messages[0]?.content }),
      fetch: mockFetch as typeof fetch,
    });
    expect(customProvider.getSessionId()).toBe('static-sess');
    const customSession = await customProvider.createSession({});
    await customSession.prompt('Custom');
    expect(capturedBodies[3]).toEqual({ customPrompt: 'Custom' });
  });
});
