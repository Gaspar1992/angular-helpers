import { describe, expect, expectTypeOf, it } from 'vitest';
import type { StandardSchemaV1 } from '@angular-helpers/ai/utils';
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

  it('infers execute(args) types from a Standard Schema v1 validator', () => {
    const standardSchema: StandardSchemaV1<
      { query: string; limit?: number },
      { query: string; limit: number }
    > = {
      '~standard': {
        version: 1,
        vendor: 'zod',
        validate: (value) => ({ value: value as { query: string; limit: number } }),
      },
    };

    const tool = defineAiTool({
      name: 'search_standard',
      description: 'Search using a Standard Schema validator',
      inputSchema: standardSchema,
      execute: (args) => {
        expectTypeOf(args).toEqualTypeOf<{ query: string; limit: number }>();
        return `${args.query}:${args.limit}`;
      },
    });

    expect(tool.execute({ query: 'signals', limit: 5 })).toBe('signals:5');
  });
});
