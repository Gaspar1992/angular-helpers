import { describe, expect, expectTypeOf, it } from 'vitest';
import { defineAiTool } from './define-ai-tool';

describe('defineAiTool', () => {
  it('preserves const JSON Schema inference on execute(args)', () => {
    const tool = defineAiTool({
      name: 'search_products',
      description: 'Search catalog products by query and optional limit.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          limit: { type: 'integer' },
          mode: { enum: ['fast', 'accurate'] },
          includeOutOfStock: { type: 'boolean' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['query'],
      } as const,
      execute: (args) => {
        expectTypeOf(args.query).toEqualTypeOf<string>();
        expectTypeOf(args.limit).toEqualTypeOf<number | undefined>();
        expectTypeOf(args.mode).toEqualTypeOf<'fast' | 'accurate' | undefined>();
        expectTypeOf(args.includeOutOfStock).toEqualTypeOf<boolean | undefined>();
        expectTypeOf(args.tags).toEqualTypeOf<string[] | undefined>();
        return { matched: args.query, limit: args.limit ?? 10 };
      },
    });

    expect(tool.name).toBe('search_products');
    expect(tool.execute({ query: 'angular', limit: 5 })).toEqual({ matched: 'angular', limit: 5 });
  });

  it('throws when name is empty or whitespace', () => {
    expect(() =>
      defineAiTool({
        name: '   ',
        description: 'Valid description',
        execute: () => null,
      }),
    ).toThrow(/name/);
  });

  it('throws when description is empty or whitespace', () => {
    expect(() =>
      defineAiTool({
        name: 'valid_tool',
        description: '',
        execute: () => null,
      }),
    ).toThrow(/description/);
  });
});
