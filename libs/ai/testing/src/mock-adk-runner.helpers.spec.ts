// @vitest-environment node
import { createEvent, type Event as AdkRawEvent } from '@google/adk';
import { describe, expect, it } from 'vitest';
import { createAdkWebHandler, type AdkEvent, type AdkRunnerLike } from '@angular-helpers/ai/adk';
import { createMockAdkRunner } from './index';

describe('createMockAdkRunner()', () => {
  it('implements AdkRunnerLike, records runAsync/runEphemeral calls, and integrates with createAdkWebHandler()', async () => {
    const partialEvent: AdkEvent = createEvent({
      invocationId: 'inv-1',
      author: 'assistant',
      partial: true,
      content: { role: 'model', parts: [{ text: 'Hello ' }] },
    });
    const finalEvent: AdkEvent = createEvent({
      invocationId: 'inv-1',
      author: 'assistant',
      partial: false,
      content: { role: 'model', parts: [{ text: 'Hello world!' }] },
    });

    const runner = createMockAdkRunner<AdkRawEvent>({
      runAsyncEvents: [partialEvent, finalEvent],
      runEphemeralEvents: [
        createEvent({
          invocationId: 'inv-2',
          author: 'assistant',
          content: { role: 'model', parts: [{ text: 'Stateless reply' }] },
        }),
      ],
    });

    // Verify compile-time assignability to AdkRunnerLike
    const runnerLike: AdkRunnerLike = runner;
    const handler = createAdkWebHandler({
      runner: runnerLike,
      resolveUserId: () => 'user-42',
    });

    // 1. Stateful streaming request -> runAsync()
    const statefulRes = await handler(
      new Request('http://localhost/api/adk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'sess-1',
          stream: true,
          messages: [{ role: 'user', content: 'Say hello' }],
        }),
      }),
    );
    expect(statefulRes.status).toBe(200);
    const sseText = await statefulRes.text();
    expect(sseText).toContain('"text":"Hello "');
    expect(sseText).toContain('data: [DONE]');

    expect(runner.runAsyncCalls).toHaveLength(1);
    expect(runner.runAsyncCalls[0]?.userId).toBe('user-42');
    expect(runner.runAsyncCalls[0]?.sessionId).toBe('sess-1');

    // 2. Stateless JSON request -> runEphemeral()
    const statelessRes = await handler(
      new Request('http://localhost/api/adk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stateless: true,
          stream: false,
          messages: [{ role: 'user', content: 'Quick check' }],
        }),
      }),
    );
    expect(statelessRes.status).toBe(200);
    const jsonBody = (await statelessRes.json()) as { text: string };
    expect(jsonBody.text).toBe('Stateless reply');

    expect(runner.runEphemeralCalls).toHaveLength(1);
    expect(runner.calls.map((c) => c.method)).toEqual(['runAsync', 'runEphemeral']);
  });

  it('supports FIFO eventQueue, enqueueEvents(), dynamic async iterable factories, setError(), and reset()', async () => {
    const first = createEvent({
      invocationId: 'q-1',
      author: 'assistant',
      content: { role: 'model', parts: [{ text: 'First queued' }] },
    });
    const second = createEvent({
      invocationId: 'q-2',
      author: 'assistant',
      content: { role: 'model', parts: [{ text: 'Second queued' }] },
    });

    const runner = createMockAdkRunner<AdkEvent>({
      eventQueue: [[first]],
      events: async function* (params) {
        yield createEvent({
          invocationId: 'dyn-1',
          author: 'assistant',
          content: { role: 'model', parts: [{ text: `Dynamic for ${params.userId}` }] },
        });
      },
    });
    runner.enqueueEvents([second]);

    const collect = async (gen: AsyncGenerator<AdkEvent, void, undefined>): Promise<AdkEvent[]> => {
      const out: AdkEvent[] = [];
      for await (const ev of gen) {
        out.push(ev);
      }
      return out;
    };

    expect(
      await collect(
        runner.runEphemeral({
          userId: 'u-1',
          newMessage: { role: 'user', parts: [{ text: '1' }] },
        }),
      ),
    ).toEqual([first]);

    expect(
      await collect(
        runner.runAsync({
          userId: 'u-2',
          sessionId: 's-1',
          newMessage: { role: 'user', parts: [{ text: '2' }] },
        }),
      ),
    ).toEqual([second]);

    const dynamicResult = await collect(
      runner.runEphemeral({
        userId: 'u-3',
        newMessage: { role: 'user', parts: [{ text: '3' }] },
      }),
    );
    expect(dynamicResult[0]?.content?.parts?.[0]?.text).toBe('Dynamic for u-3');

    runner.setError('Runner boom');
    await expect(
      collect(
        runner.runEphemeral({
          userId: 'u-4',
          newMessage: { role: 'user', parts: [{ text: '4' }] },
        }),
      ),
    ).rejects.toThrow('Runner boom');

    runner.setError(null);
    runner.reset();
    expect(runner.calls).toEqual([]);
    expect(runner.runAsyncCalls).toEqual([]);
    expect(runner.runEphemeralCalls).toEqual([]);
  });
});
