import { describe, expect, it, vi } from 'vitest';
import { createPartialJsonStreamParser, parsePartialJson } from './parse-partial-json';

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

  it('handles root primitives, empty containers, and __proto__ keys safely', () => {
    expect(parsePartialJson('{}')).toEqual({});
    expect(parsePartialJson('[]')).toEqual([]);
    expect(parsePartialJson('"hello"')).toBe('hello');
    expect(parsePartialJson('42')).toBe(42);
    expect(parsePartialJson('-0')).toBe(-0);
    expect(parsePartialJson('true')).toBe(true);
    expect(parsePartialJson('false')).toBe(false);
    expect(parsePartialJson('null')).toBeNull();

    const parsedProto = parsePartialJson<Record<string, unknown>>('{"__proto__":123,"ok":true}');
    expect(parsedProto).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(parsedProto, '__proto__')).toBe(true);
    expect(parsedProto?.['__proto__']).toBe(123);
    expect(parsedProto?.['ok']).toBe(true);
  });

  it('rejects RFC 8259 syntax violations cleanly', () => {
    expect(parsePartialJson('{"s":"raw\nnewline"}')).toBeUndefined();
    expect(parsePartialJson('{"s":"\\x20"}')).toBeUndefined();
    expect(parsePartialJson('{"s":"\\u00GG"}')).toBeUndefined();
    expect(parsePartialJson('{"n":01}')).toBeUndefined();
    expect(parsePartialJson('{"n":12.}')).toBeUndefined();
    expect(parsePartialJson('{"n":1e+}')).toBeUndefined();
    expect(parsePartialJson('{"n":-}')).toBeUndefined();
    expect(parsePartialJson('{"a":1,}')).toBeUndefined();
    expect(parsePartialJson('[1,]')).toBeUndefined();
    expect(parsePartialJson('{"a":1}}')).toBeUndefined();
    expect(parsePartialJson('{"a":1} trailing')).toBeUndefined();
    expect(parsePartialJson('truX')).toBeUndefined();
    expect(parsePartialJson('{123:1}')).toBeUndefined();
    expect(parsePartialJson('{"a" 1}')).toBeUndefined();
    expect(parsePartialJson('{"a":1 "b":2}')).toBeUndefined();
    expect(parsePartialJson('{"a":1, 2}')).toBeUndefined();
    expect(parsePartialJson('[1 2]')).toBeUndefined();
  });

  it('handles valid and invalid JSON value prefixes cleanly', () => {
    expect(parsePartialJson('{')).toEqual({});
    expect(parsePartialJson('[')).toEqual([]);
    expect(parsePartialJson('"hello')).toBe('hello');
    expect(parsePartialJson('-42')).toBe(-42);
    expect(parsePartialJson('123')).toBe(123);
    expect(parsePartialJson('true')).toBe(true);
    expect(parsePartialJson('false')).toBe(false);
    expect(parsePartialJson('null')).toBeNull();
    expect(parsePartialJson('t')).toBeUndefined();
    expect(parsePartialJson('tru')).toBeUndefined();
    expect(parsePartialJson('fal')).toBeUndefined();
    expect(parsePartialJson('nu')).toBeUndefined();

    expect(parsePartialJson('')).toBeUndefined();
    expect(parsePartialJson('```json\n{"a":1}')).toBeUndefined();
    expect(parsePartialJson('Here is your JSON:')).toBeUndefined();
    expect(parsePartialJson('}')).toBeUndefined();
    expect(parsePartialJson('truee')).toBeUndefined();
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
});

describe('createPartialJsonStreamParser', () => {
  it('handles chunk-boundary splits inside escape sequences and Unicode escapes', () => {
    const parser = createPartialJsonStreamParser<{ text: string; all: string }>();

    expect(parser.push('{"text":"Hello \\')).toEqual({ text: 'Hello ' });
    expect(parser.push('"world\\')).toEqual({ text: 'Hello "world' });
    expect(parser.push('\\path\\u00')).toEqual({ text: 'Hello "world\\path' });
    expect(parser.push('41","all":"\\')).toEqual({ text: 'Hello "world\\pathA', all: '' });
    expect(parser.push('/\\b\\f\\n\\r\\t"}')).toEqual({
      text: 'Hello "world\\pathA',
      all: '/\b\f\n\r\t',
    });
  });

  it('preserves UTF-16 surrogate pairs split across chunk boundaries', () => {
    const escapedParser = createPartialJsonStreamParser<{ emoji: string }>();
    expect(escapedParser.push('{"emoji":"\\uD83')).toEqual({ emoji: '' });
    expect(escapedParser.push('D\\uDE')).toEqual({ emoji: '\uD83D' });
    expect(escapedParser.push('00"}')).toEqual({ emoji: '😀' });

    const rawParser = createPartialJsonStreamParser<{ emoji: string }>();
    const emoji = '😀';
    expect(rawParser.push(`{"emoji":"${emoji[0]}`)).toEqual({ emoji: emoji[0] });
    expect(rawParser.push(`${emoji[1]}"}`)).toEqual({ emoji: '😀' });
  });

  it('handles partial numbers (-, 12., 1e+, 1e-2) across chunk boundaries', () => {
    const parser = createPartialJsonStreamParser<{
      neg: number;
      dec: number;
      exp: number;
      negExp: number;
      zero: number;
    }>();

    expect(parser.push('{"neg":-')).toEqual({});
    expect(parser.push('42,"dec":12.')).toEqual({ neg: -42, dec: 12 });
    expect(parser.push('5,"exp":1e+')).toEqual({ neg: -42, dec: 12.5, exp: 1 });
    expect(parser.push('2,"negExp":5E-')).toEqual({ neg: -42, dec: 12.5, exp: 100, negExp: 5 });
    expect(parser.push('1,"zero":0.')).toEqual({
      neg: -42,
      dec: 12.5,
      exp: 100,
      negExp: 0.5,
      zero: 0,
    });
    expect(parser.push('25}')).toEqual({
      neg: -42,
      dec: 12.5,
      exp: 100,
      negExp: 0.5,
      zero: 0.25,
    });
  });

  it('handles partial literals (t, tr, nul, fal) across chunk boundaries', () => {
    const parser = createPartialJsonStreamParser<{
      a: boolean;
      b: boolean;
      c: null;
    }>();

    expect(parser.push('{"a":t')).toEqual({});
    expect(parser.push('r')).toEqual({});
    expect(parser.push('ue,"b":fa')).toEqual({ a: true });
    expect(parser.push('lse,"c":nul')).toEqual({ a: true, b: false });
    expect(parser.push('l}')).toEqual({ a: true, b: false, c: null });
  });

  it('handles dangling keys, incomplete colons, and nested arrays incrementally', () => {
    const parser = createPartialJsonStreamParser<{
      title: string;
      nested: { items: Array<number | { name: string }> };
    }>();

    const s1 = parser.push('{"title":"A",');
    expect(s1).toEqual({ title: 'A' });
    // Dangling key and colon do not change the snapshot reference.
    expect(parser.push('"nest')).toBe(s1);
    expect(parser.push('ed":')).toBe(s1);

    const s2 = parser.push('{"items":[1, ');
    expect(s2).toEqual({ title: 'A', nested: { items: [1] } });
    expect(s2).not.toBe(s1);

    const s3 = parser.push('{"name":"Ada');
    expect(s3).toEqual({ title: 'A', nested: { items: [1, { name: 'Ada' }] } });

    const s4 = parser.push('"}]}}');
    expect(s4).toEqual({ title: 'A', nested: { items: [1, { name: 'Ada' }] } });
    expect(s4).toBe(s3);
  });

  it('enters a permanent fail-fast invalid state on markdown fences and mismatched brackets', () => {
    const fenced = createPartialJsonStreamParser<Record<string, unknown>>();
    expect(fenced.push('```json\n')).toBeUndefined();
    expect(fenced.push('{"title":"Angular"}')).toBeUndefined();
    expect(fenced.push('\n```')).toBeUndefined();

    const mismatched = createPartialJsonStreamParser<Record<string, unknown>>();
    expect(mismatched.push('{"a":1')).toEqual({ a: 1 });
    expect(mismatched.push(']')).toBeUndefined();
    expect(mismatched.push('}')).toBeUndefined();
  });

  it('returns fresh references on changes without mutating previously yielded snapshots', () => {
    const parser = createPartialJsonStreamParser<{
      title: string;
      items: Array<{ id: number; name: string }>;
    }>();

    const snap1 = parser.push('{"title":"Ang');
    const snap2 = parser.push('ular","items":[{"id":1,"name":"Al');
    const snap3 = parser.push('ice"},{"id":2,"name":"Bo');
    const snap4 = parser.push('b"}]}');
    const snap5 = parser.push('   ');

    expect(snap1).toEqual({ title: 'Ang' });
    expect(snap2).toEqual({ title: 'Angular', items: [{ id: 1, name: 'Al' }] });
    expect(snap3).toEqual({
      title: 'Angular',
      items: [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bo' },
      ],
    });
    expect(snap4).toEqual({
      title: 'Angular',
      items: [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ],
    });

    expect(snap1).not.toBe(snap2);
    expect(snap2).not.toBe(snap3);
    expect(snap3).not.toBe(snap4);
    expect(snap2?.items).not.toBe(snap3?.items);
    expect(snap3?.items).not.toBe(snap4?.items);
    // Completed sibling subtrees are structurally shared, never mutated.
    expect(snap3?.items[0]).toBe(snap4?.items[0]);
    // Unchanged trailing whitespace returns the exact same snapshot reference.
    expect(snap5).toBe(snap4);
  });

  it('streams a 24 KB JSON payload and a 4 KB markdown-fenced payload with zero JSON.parse calls', () => {
    const items: Array<{ id: number; title: string; tags: string[]; ok: boolean }> = [];
    let i = 0;
    while (JSON.stringify({ items }).length < 24 * 1024) {
      items.push({
        id: i,
        title: `Structured item #${i} with "quotes" and \\u0041`,
        tags: ['angular', 'signals', `tag-${i}`],
        ok: i % 2 === 0,
      });
      i++;
    }
    const largePayload = JSON.stringify({ items });
    const fencedPayload = '```json\n' + largePayload.slice(0, 4000);

    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      const parser = createPartialJsonStreamParser<{ items: typeof items }>();
      let last: { items: typeof items } | undefined;
      for (let offset = 0; offset < largePayload.length; offset += 8) {
        last = parser.push(largePayload.slice(offset, offset + 8));
      }

      expect(parseSpy).not.toHaveBeenCalled();
      expect(last).toEqual({ items });

      const fencedParser = createPartialJsonStreamParser<Record<string, unknown>>();
      for (let offset = 0; offset < fencedPayload.length; offset += 8) {
        expect(fencedParser.push(fencedPayload.slice(offset, offset + 8))).toBeUndefined();
      }
      expect(fencedParser.push(fencedPayload)).toBeUndefined();
      expect(parseSpy).not.toHaveBeenCalled();
    } finally {
      parseSpy.mockRestore();
    }
  });
});
