import { describe, expect, it } from 'vitest';
import { createAiSessionHistory } from './session-history';

describe('createAiSessionHistory', () => {
  it('seeds systemPrompt and initialPrompts without duplicating a leading system message', () => {
    const historyWithSystem = createAiSessionHistory({
      systemPrompt: 'Be concise.',
      initialPrompts: [{ role: 'user', content: 'Hi' }],
    });
    expect(historyWithSystem.getMessages()).toEqual([
      { role: 'system', content: 'Be concise.' },
      { role: 'user', content: 'Hi' },
    ]);

    const historyWithExistingSystem = createAiSessionHistory({
      systemPrompt: 'Ignored because initialPrompts starts with system',
      initialPrompts: [
        { role: 'system', content: 'Custom system' },
        { role: 'user', content: 'Hello' },
      ],
    });
    expect(historyWithExistingSystem.getMessages()).toEqual([
      { role: 'system', content: 'Custom system' },
      { role: 'user', content: 'Hello' },
    ]);
  });

  it('builds outbound request messages without mutating history until commitTurn', () => {
    const history = createAiSessionHistory({ systemPrompt: 'System' });
    const pending = history.buildRequestMessages('First question');
    expect(pending).toEqual([
      { role: 'system', content: 'System' },
      { role: 'user', content: 'First question' },
    ]);
    expect(history.getMessages()).toEqual([{ role: 'system', content: 'System' }]);

    history.commitTurn('First question', 'First answer');
    expect(history.getMessages()).toEqual([
      { role: 'system', content: 'System' },
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: 'First answer' },
    ]);
  });

  it('supports single-message, array-message, append, clone, and clear', () => {
    const history = createAiSessionHistory();
    history.append({ role: 'user', content: [{ type: 'text', value: 'Part 1' }], prefix: true });
    history.append([
      { role: 'assistant', content: 'Ack' },
      { role: 'user', content: 'Next' },
    ]);

    const cloned = history.clone();
    history.clear();

    expect(history.getMessages()).toEqual([]);
    expect(cloned.getMessages()).toEqual([
      { role: 'user', content: [{ type: 'text', value: 'Part 1' }], prefix: true },
      { role: 'assistant', content: 'Ack' },
      { role: 'user', content: 'Next' },
    ]);
  });
});
