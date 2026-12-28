import { describe, expect, it } from 'vitest';
import { parsePartialJson } from './parse-partial-json';

describe('parsePartialJson', () => {
  it('returns undefined for empty or whitespace input', () => {
    expect(parsePartialJson('')).toBeUndefined();
    expect(parsePartialJson('   \n\t  ')).toBeUndefined();
  });

  it('parses complete JSON directly', () => {
    expect(parsePartialJson('{"title":"Angular","stars":100,"tags":["ai","signals"]}')).toEqual({
      title: 'Angular',
      stars: 100,
      tags: ['ai', 'signals'],
    });
  });

  it('repairs truncated strings and unclosed objects', () => {
    expect(parsePartialJson('{"title":"Hel')).toEqual({ title: 'Hel' });
    expect(parsePartialJson('{"title":"Hello \\"wor')).toEqual({ title: 'Hello "wor' });
    expect(parsePartialJson('{"title":"Hello\\')).toEqual({ title: 'Hello' });
    expect(parsePartialJson('{"title":"Hello\\\\')).toEqual({ title: 'Hello\\' });
    expect(parsePartialJson('{"title":"Hi\\u00')).toEqual({ title: 'Hi' });
  });

  it('drops trailing commas, dangling keys, and incomplete colons', () => {
    expect(parsePartialJson('{"title":"A",')).toEqual({ title: 'A' });
    expect(parsePartialJson('{"title":"A","sub')).toEqual({ title: 'A' });
    expect(parsePartialJson('{"title":"A","sub":')).toEqual({ title: 'A' });
    expect(parsePartialJson('{"title":')).toEqual({});
  });

  it('handles nested arrays and incomplete primitives cleanly', () => {
    expect(parsePartialJson('{"items":["a","b')).toEqual({ items: ['a', 'b'] });
    expect(parsePartialJson('{"items":[1, 2,')).toEqual({ items: [1, 2] });
    expect(parsePartialJson('{"nested":{"ok":true,"list":[1,{"name":"Ada')).toEqual({
      nested: { ok: true, list: [1, { name: 'Ada' }] },
    });
    expect(parsePartialJson('{"count":12.')).toEqual({ count: 12 });
    expect(parsePartialJson('{"ok":tr')).toEqual({});
  });

  it('returns undefined for structurally invalid closing tokens', () => {
    expect(parsePartialJson('}')).toBeUndefined();
    expect(parsePartialJson('{]')).toBeUndefined();
  });
});
