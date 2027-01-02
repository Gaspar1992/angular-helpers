import { describe, expect, it } from 'vitest';
import {
  AiSchemaValidationError,
  type StandardSchemaV1,
  isStandardSchema,
  resolveJsonSchemaConstraint,
  validateAiSchema,
  validateJsonSchema,
} from './ai-schema';

function createMockStandardSchema<Input, Output>(
  vendor: string,
  validate: StandardSchemaV1<Input, Output>['~standard']['validate'],
  jsonSchema?: {
    output?: (opts: { target: string }) => Record<string, unknown>;
    input?: (opts: { target: string }) => Record<string, unknown>;
  },
): StandardSchemaV1<Input, Output> {
  return {
    '~standard': {
      version: 1,
      vendor,
      validate,
      ...(jsonSchema ? { jsonSchema } : {}),
    },
  };
}

describe('ai-schema utilities', () => {
  describe('isStandardSchema', () => {
    it('detects Standard Schema v1 objects and rejects non-standard values', () => {
      const schema = createMockStandardSchema('zod', (value) => ({ value }));
      expect(isStandardSchema(schema)).toBe(true);
      expect(isStandardSchema({ type: 'object', properties: {} })).toBe(false);
      expect(isStandardSchema(null)).toBe(false);
      expect(isStandardSchema('string')).toBe(false);
      expect(isStandardSchema({ '~standard': { version: 2, validate: () => ({}) } })).toBe(false);
      expect(isStandardSchema({ '~standard': { version: 1 } })).toBe(false);
    });
  });

  describe('resolveJsonSchemaConstraint', () => {
    it('returns raw JSON Schema objects unchanged by reference', () => {
      const raw = { type: 'object', properties: { title: { type: 'string' } } } as const;
      expect(resolveJsonSchemaConstraint(raw)).toBe(raw);
    });

    it('extracts Standard JSON Schema via output() or input() converters when present', () => {
      const outputJson = { type: 'object', properties: { id: { type: 'number' } } };
      const withOutput = createMockStandardSchema('zod', (value) => ({ value }), {
        output: () => outputJson,
      });
      expect(resolveJsonSchemaConstraint(withOutput)).toBe(outputJson);

      const inputJson = { type: 'object', properties: { name: { type: 'string' } } };
      const withInput = createMockStandardSchema('valibot', (value) => ({ value }), {
        output: () => {
          throw new Error('unsupported target');
        },
        input: () => inputJson,
      });
      expect(resolveJsonSchemaConstraint(withInput)).toBe(inputJson);
    });

    it('falls back to { type: "object" } when Standard Schema has no JSON Schema converter', () => {
      const plain = createMockStandardSchema('arktype', (value) => ({ value }));
      expect(resolveJsonSchemaConstraint(plain)).toEqual({ type: 'object' });

      const throwing = createMockStandardSchema('zod', (value) => ({ value }), {
        input: () => {
          throw new Error('fail');
        },
      });
      expect(resolveJsonSchemaConstraint(throwing)).toEqual({ type: 'object' });
    });
  });

  describe('validateJsonSchema', () => {
    const schema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        rating: { type: 'integer' },
        score: { type: 'number' },
        published: { type: 'boolean' },
        status: { enum: ['draft', 'published'] },
        note: { type: 'null' },
        tags: { type: 'array', items: { type: 'string' } },
        author: {
          type: 'object',
          properties: { name: { type: 'string' } },
          required: ['name'],
        },
      },
      required: ['title', 'rating'],
    } as const;

    it('accepts valid payloads matching all JSON Schema keywords', () => {
      expect(
        validateJsonSchema(schema, {
          title: 'Angular AI',
          rating: 5,
          score: 4.5,
          published: true,
          status: 'published',
          note: null,
          tags: ['angular', 'ai'],
          author: { name: 'Ada' },
        }),
      ).toEqual([]);
    });

    it('accepts any value for an empty schema {}', () => {
      expect(validateJsonSchema({}, { anything: 123 })).toEqual([]);
      expect(validateJsonSchema({}, 'hello')).toEqual([]);
    });

    it('reports missing required fields, wrong primitive types, invalid enums, and array item mismatches', () => {
      const issues = validateJsonSchema(schema, {
        rating: 4.5,
        score: Number.NaN,
        published: 'yes',
        status: 'archived',
        note: 'not-null',
        tags: ['ok', 42],
        author: {},
      });

      expect(issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ['title'],
            message: expect.stringMatching(/Missing required/),
          }),
          expect.objectContaining({ path: ['rating'], message: expect.stringMatching(/integer/) }),
          expect.objectContaining({ path: ['score'], message: expect.stringMatching(/number/) }),
          expect.objectContaining({
            path: ['published'],
            message: expect.stringMatching(/boolean/),
          }),
          expect.objectContaining({
            path: ['status'],
            message: expect.stringMatching(/Expected one of/),
          }),
          expect.objectContaining({ path: ['note'], message: expect.stringMatching(/null/) }),
          expect.objectContaining({ path: ['tags', 1], message: expect.stringMatching(/string/) }),
          expect.objectContaining({
            path: ['author', 'name'],
            message: expect.stringMatching(/Missing required/),
          }),
        ]),
      );
    });

    it('rejects null or arrays when object is expected and supports union type arrays', () => {
      expect(validateJsonSchema({ type: 'object' }, null)).toHaveLength(1);
      expect(validateJsonSchema({ type: 'object' }, [])).toHaveLength(1);
      expect(validateJsonSchema({ type: 'array' }, {})).toHaveLength(1);
      expect(validateJsonSchema({ type: ['string', 'null'] }, null)).toEqual([]);
      expect(validateJsonSchema({ type: ['string', 'null'] }, 'hi')).toEqual([]);
      expect(validateJsonSchema({ type: ['string', 'null'] }, 123)).toHaveLength(1);
    });
  });

  describe('validateAiSchema & AiSchemaValidationError', () => {
    it('validates and transforms values with synchronous and asynchronous Standard Schema v1 validators', async () => {
      const syncZodLike = createMockStandardSchema<{ count: string }, { count: number }>(
        'zod',
        (value) => {
          if (typeof value === 'object' && value !== null && 'count' in value) {
            const num = Number((value as { count: unknown }).count);
            if (Number.isFinite(num)) {
              return { value: { count: num } };
            }
          }
          return {
            issues: [{ message: 'Invalid count', path: [{ key: 'count' }] }],
          };
        },
      );

      await expect(validateAiSchema(syncZodLike, { count: '42' })).resolves.toEqual({ count: 42 });

      const asyncValibotLike = createMockStandardSchema<{ email: string }, { email: string }>(
        'valibot',
        async (value) => {
          await Promise.resolve();
          if (
            typeof value === 'object' &&
            value !== null &&
            typeof (value as { email?: unknown }).email === 'string' &&
            (value as { email: string }).email.includes('@')
          ) {
            return { value: { email: (value as { email: string }).email.toLowerCase() } };
          }
          return {
            issues: [{ message: 'Must be an email', path: ['email'] }],
          };
        },
      );

      await expect(
        validateAiSchema(asyncValibotLike, { email: 'ADA@EXAMPLE.COM' }),
      ).resolves.toEqual({
        email: 'ada@example.com',
      });
    });

    it('throws AiSchemaValidationError with rawValue and normalized issues on failure', async () => {
      const schema = createMockStandardSchema('zod', () => ({
        issues: [{ message: 'Expected string', path: [{ key: 'user' }, 'name'] }],
      }));

      const raw = { user: { name: 123 } };
      let caught: unknown;
      try {
        await validateAiSchema(schema, raw);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(AiSchemaValidationError);
      const validationErr = caught as AiSchemaValidationError;
      expect(validationErr.name).toBe('AiSchemaValidationError');
      expect(validationErr.rawValue).toBe(raw);
      expect(validationErr.issues).toEqual([
        { message: 'Expected string', path: ['user', 'name'] },
      ]);
      expect(validationErr.message).toContain('user.name: Expected string');
    });

    it('throws AiSchemaValidationError for raw JSON Schema validation failures', async () => {
      const jsonSchema = {
        type: 'object',
        properties: { title: { type: 'string' } },
        required: ['title'],
      } as const;

      const raw = { title: 99 };
      await expect(validateAiSchema(jsonSchema, raw)).rejects.toMatchObject({
        name: 'AiSchemaValidationError',
        rawValue: raw,
        issues: [{ path: ['title'], message: expect.stringMatching(/string/) }],
      });
    });
  });
});
