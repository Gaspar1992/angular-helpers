import { describe, it, expect } from 'vitest';
import { buildCanonicalRequestUrl } from './canonical-request-url';

describe('buildCanonicalRequestUrl', () => {
  it('returns url unchanged when no query string or params exist', () => {
    expect(buildCanonicalRequestUrl('https://api.example.com/users')).toBe(
      'https://api.example.com/users',
    );
    expect(buildCanonicalRequestUrl('/api/users', {})).toBe('/api/users');
  });

  it('normalizes trailing question mark without params', () => {
    expect(buildCanonicalRequestUrl('https://api.example.com/users?')).toBe(
      'https://api.example.com/users',
    );
    expect(buildCanonicalRequestUrl('/api/users?#top')).toBe('/api/users#top');
  });

  it('appends and sorts req.params deterministically', () => {
    expect(
      buildCanonicalRequestUrl('https://api.example.com/users', {
        sort: ['desc'],
        page: ['2'],
        filter: ['active'],
      }),
    ).toBe('https://api.example.com/users?filter=active&page=2&sort=desc');
  });

  it('normalizes equivalent query parameters regardless of order', () => {
    const a = buildCanonicalRequestUrl('https://api.example.com/users?b=2&a=1');
    const b = buildCanonicalRequestUrl('https://api.example.com/users?a=1&b=2');
    const c = buildCanonicalRequestUrl('https://api.example.com/users', {
      b: ['2'],
      a: ['1'],
    });
    const d = buildCanonicalRequestUrl('https://api.example.com/users', {
      a: ['1'],
      b: ['2'],
    });

    expect(a).toBe('https://api.example.com/users?a=1&b=2');
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(d).toBe(a);
  });

  it('merges inline query string in url with req.params', () => {
    const merged = buildCanonicalRequestUrl('/api/items?b=2&tag=z', {
      a: ['1'],
      tag: ['a'],
    });
    const direct = buildCanonicalRequestUrl('/api/items?a=1&b=2&tag=a&tag=z');

    expect(merged).toBe('/api/items?a=1&b=2&tag=a&tag=z');
    expect(merged).toBe(direct);
  });

  it('sorts multi-value parameters deterministically by key and value', () => {
    const first = buildCanonicalRequestUrl('/api/items', { tag: ['beta', 'alpha'] });
    const second = buildCanonicalRequestUrl('/api/items', { tag: ['alpha', 'beta'] });

    expect(first).toBe('/api/items?tag=alpha&tag=beta');
    expect(second).toBe(first);
  });

  it('preserves hash fragments separately from query parameters', () => {
    const canonical = buildCanonicalRequestUrl('https://api.example.com/docs?b=2&a=1#section-2', {
      c: ['3'],
    });

    expect(canonical).toBe('https://api.example.com/docs?a=1&b=2&c=3#section-2');
  });

  it('does not mutate input params object or arrays', () => {
    const params = { b: ['2', '1'], a: ['0'] };
    buildCanonicalRequestUrl('/api/test', params);

    expect(params).toEqual({ b: ['2', '1'], a: ['0'] });
  });
});
