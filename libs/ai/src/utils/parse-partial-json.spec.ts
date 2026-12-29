import { describe, expect, it } from 'vitest';
import { hasValidJsonPrefix, parsePartialJson } from './parse-partial-json';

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
    expect(parsePartialJson('{"nested":{"a":1,"b":tr')).toEqual({ nested: { a: 1 } });
    expect(parsePartialJson('{"count":12.')).toEqual({ count: 12 });
    expect(parsePartialJson('{"ok":tr')).toEqual({});
  });

  it('returns undefined for structurally invalid closing tokens', () => {
    expect(parsePartialJson('}')).toBeUndefined();
    expect(parsePartialJson('{]')).toBeUndefined();
  });

  it('validates JSON value prefixes in O(1) time', () => {
    expect(hasValidJsonPrefix('{')).toBe(true);
    expect(hasValidJsonPrefix('[')).toBe(true);
    expect(hasValidJsonPrefix('"hello')).toBe(true);
    expect(hasValidJsonPrefix('-42')).toBe(true);
    expect(hasValidJsonPrefix('123')).toBe(true);
    expect(hasValidJsonPrefix('t')).toBe(true);
    expect(hasValidJsonPrefix('tru')).toBe(true);
    expect(hasValidJsonPrefix('true')).toBe(true);
    expect(hasValidJsonPrefix('fal')).toBe(true);
    expect(hasValidJsonPrefix('nu')).toBe(true);

    expect(hasValidJsonPrefix('')).toBe(false);
    expect(hasValidJsonPrefix('```json\n{"a":1}')).toBe(false);
    expect(hasValidJsonPrefix('Here is your JSON:')).toBe(false);
    expect(hasValidJsonPrefix('}')).toBe(false);
    expect(hasValidJsonPrefix('truee')).toBe(false);
  });

  it('rejects large markdown-fenced and prose payloads in linear time', () => {
    const markdownPayload = '```json\n{"text":"' + 'hello world '.repeat(500) + '"}';
    const prosePayload = 'Sure! Here is the result: ' + 'abc '.repeat(1500);

    const start = performance.now();
    expect(parsePartialJson(markdownPayload)).toBeUndefined();
    expect(parsePartialJson(prosePayload)).toBeUndefined();
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(50);
  });

  it('bounds backtracking on malformed payloads that begin with a valid JSON token', () => {
    const malformedGarbage = '{"a": 1 invalid ' + 'garbage '.repeat(800);
    const malformedManyCommas = '{"a": 1 invalid' + ', bad'.repeat(1200);

    const start = performance.now();
    expect(parsePartialJson(malformedGarbage)).toEqual({});
    expect(parsePartialJson(malformedManyCommas)).toBeUndefined();
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(50);
  });
});
