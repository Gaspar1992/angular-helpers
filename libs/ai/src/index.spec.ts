import { describe, expect, it } from 'vitest';
import { createPartialJsonStreamParser, parsePartialJson } from './index';

describe('@angular-helpers/ai public partial JSON exports', () => {
  it('exports parsePartialJson from the primary entry point', () => {
    expect(parsePartialJson<{ title: string; count: number }>('{"title":"Ang')).toEqual({
      title: 'Ang',
    });
    expect(
      parsePartialJson<{ title: string; count: number }>('{"title":"Angular","count":22}'),
    ).toEqual({
      title: 'Angular',
      count: 22,
    });
  });

  it('exports createPartialJsonStreamParser for progressive structured streaming', () => {
    const parser = createPartialJsonStreamParser<{ title?: string; tags?: string[] }>();

    expect(parser.push('{"title":"Hel')).toEqual({ title: 'Hel' });
    expect(parser.push('lo","tags":["ai"')).toEqual({ title: 'Hello', tags: ['ai'] });
    expect(parser.push(',"signals"]}')).toEqual({ title: 'Hello', tags: ['ai', 'signals'] });
  });
});
