import { describe, it, expect } from 'vitest';
import { rankSearchResults, type SearchResult } from './search-ranking';

describe('rankSearchResults', () => {
  const sampleIndex: SearchResult[] = [
    {
      type: 'demo',
      title: 'Storage & Entity Management',
      description: 'Reactive storage demo',
      url: '/demo/storage',
      icon: '💾',
      tags: ['storage'],
    },
    {
      type: 'blog',
      title: 'Deep dive into client storage',
      description: 'How storage works in browsers',
      url: '/blog/storage',
      icon: '📄',
      tags: ['persistence'],
    },
    {
      type: 'docs',
      title: 'StorageTransport',
      description: 'Storage — Transports & Tokens',
      url: '/docs/storage/transport',
      icon: '💾',
      tags: ['storage', 'transports'],
    },
    {
      type: 'docs',
      title: 'storage',
      description: 'High-performance reactive storage primitives',
      url: '/docs/storage',
      icon: '💾',
      tags: ['injectStorageSignal'],
    },
    {
      type: 'docs',
      title: 'Cache Guide',
      description: 'Uses storage under the hood',
      url: '/docs/cache',
      icon: '📘',
      tags: ['cache'],
    },
  ];

  it('returns empty array for blank or whitespace queries', () => {
    expect(rankSearchResults(sampleIndex, '')).toEqual([]);
    expect(rankSearchResults(sampleIndex, '   ')).toEqual([]);
  });

  it('ranks exact title matches ahead of prefix, substring, tag, and description matches', () => {
    const ranked = rankSearchResults(sampleIndex, 'storage');
    expect(ranked.map((r) => r.title)).toEqual([
      'storage',
      'StorageTransport',
      'Storage & Entity Management',
      'Deep dive into client storage',
      'Cache Guide',
    ]);
  });

  it('prioritizes docs over non-docs when match weights are otherwise equal', () => {
    const tiedIndex: SearchResult[] = [
      {
        type: 'blog',
        title: 'Security Overview',
        description: 'Overview',
        url: '/blog/security',
        icon: '📄',
      },
      {
        type: 'docs',
        title: 'Security Overview',
        description: 'Overview',
        url: '/docs/security-overview',
        icon: '🛡️',
      },
    ];

    const ranked = rankSearchResults(tiedIndex, 'security overview');
    expect(ranked[0].type).toBe('docs');
    expect(ranked[1].type).toBe('blog');
  });

  it('caps results at 10 by default and respects custom limits', () => {
    const manyItems: SearchResult[] = Array.from({ length: 15 }, (_, i) => ({
      type: 'docs',
      title: `storage item ${i}`,
      description: 'desc',
      url: `/docs/item-${i}`,
      icon: '📘',
    }));

    expect(rankSearchResults(manyItems, 'storage')).toHaveLength(10);
    expect(rankSearchResults(manyItems, 'storage', 5)).toHaveLength(5);
  });
});
