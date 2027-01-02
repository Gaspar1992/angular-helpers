import { FunctionTool, type ToolInputParameters } from '@google/adk';
import type { AiSchema, AiToolDescriptor, AnyAiToolDescriptor } from '@angular-helpers/ai';
import { resolveJsonSchemaConstraint, validateAiSchema } from '@angular-helpers/ai/utils';

/** Gemini `Schema` shape accepted by Google ADK's `FunctionTool` parameters. */
export type AdkToolParametersSchema = Exclude<
  ToolInputParameters,
  undefined | { _def: unknown } | { _zod: unknown }
>;

const JSON_TYPE_TO_GEMINI_TYPE: Record<string, string> = {
  object: 'OBJECT',
  string: 'STRING',
  number: 'NUMBER',
  integer: 'INTEGER',
  boolean: 'BOOLEAN',
  array: 'ARRAY',
  null: 'NULL',
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursively converts a standard JSON Schema object into a `@google/genai` `Schema`
 * (using uppercase Gemini type names such as `'OBJECT'`, `'STRING'`, `'ARRAY'`).
 */
export function jsonSchemaToGeminiSchema(rawSchema: unknown): AdkToolParametersSchema {
  if (!isPlainRecord(rawSchema)) {
    return { type: 'OBJECT', properties: {} } as AdkToolParametersSchema;
  }

  const result: Record<string, unknown> = {};

  if (typeof rawSchema['type'] === 'string') {
    const mapped = JSON_TYPE_TO_GEMINI_TYPE[rawSchema['type'].toLowerCase()];
    result['type'] = mapped ?? rawSchema['type'].toUpperCase();
  } else if (Array.isArray(rawSchema['type'])) {
    const types = rawSchema['type'].filter((t): t is string => typeof t === 'string');
    const nonNull = types.filter((t) => t.toLowerCase() !== 'null');
    if (types.some((t) => t.toLowerCase() === 'null')) {
      result['nullable'] = true;
    }
    if (nonNull.length === 1) {
      const mapped = JSON_TYPE_TO_GEMINI_TYPE[nonNull[0].toLowerCase()];
      result['type'] = mapped ?? nonNull[0].toUpperCase();
    } else if (nonNull.length > 1) {
      result['anyOf'] = nonNull.map((t) => ({
        type: JSON_TYPE_TO_GEMINI_TYPE[t.toLowerCase()] ?? t.toUpperCase(),
      }));
    }
  }

  if (typeof rawSchema['description'] === 'string') {
    result['description'] = rawSchema['description'];
  }
  if (typeof rawSchema['title'] === 'string') {
    result['title'] = rawSchema['title'];
  }
  if (typeof rawSchema['format'] === 'string') {
    result['format'] = rawSchema['format'];
  }
  if (typeof rawSchema['nullable'] === 'boolean') {
    result['nullable'] = rawSchema['nullable'];
  }
  if (Array.isArray(rawSchema['enum'])) {
    result['enum'] = rawSchema['enum'].map((v) => String(v));
  }
  if (Array.isArray(rawSchema['required'])) {
    result['required'] = rawSchema['required'].filter((r): r is string => typeof r === 'string');
  }
  if (isPlainRecord(rawSchema['properties'])) {
    const props: Record<string, AdkToolParametersSchema> = {};
    for (const [key, value] of Object.entries(rawSchema['properties'])) {
      props[key] = jsonSchemaToGeminiSchema(value);
    }
    result['properties'] = props;
  }
  if (rawSchema['items'] !== undefined) {
    result['items'] = jsonSchemaToGeminiSchema(rawSchema['items']);
  }
  if (Array.isArray(rawSchema['anyOf'])) {
    result['anyOf'] = rawSchema['anyOf'].map((entry) => jsonSchemaToGeminiSchema(entry));
  }
  if (typeof rawSchema['minimum'] === 'number') {
    result['minimum'] = rawSchema['minimum'];
  }
  if (typeof rawSchema['maximum'] === 'number') {
    result['maximum'] = rawSchema['maximum'];
  }
  if (typeof rawSchema['pattern'] === 'string') {
    result['pattern'] = rawSchema['pattern'];
  }
  if (rawSchema['default'] !== undefined) {
    result['default'] = rawSchema['default'];
  }

  if (!result['type'] && !result['anyOf']) {
    result['type'] = 'OBJECT';
    if (!result['properties']) {
      result['properties'] = {};
    }
  }

  return result as AdkToolParametersSchema;
}

/**
 * Adapts an `@angular-helpers/ai` `AiToolDescriptor` (supporting both raw JSON Schema
 * and Standard Schema v1 validators such as Zod, Valibot, or ArkType) into a Google ADK
 * `FunctionTool`.
 *
 * Incoming LLM arguments are validated at runtime against `descriptor.inputSchema`
 * before `descriptor.execute` is invoked.
 */
export function toAdkFunctionTool<
  TInput extends AiSchema = object,
  TOutput extends AiSchema = object,
>(
  descriptor: AiToolDescriptor<TInput, TOutput> | AnyAiToolDescriptor,
): FunctionTool<AdkToolParametersSchema> {
  const resolvedJsonSchema = descriptor.inputSchema
    ? resolveJsonSchemaConstraint(descriptor.inputSchema)
    : undefined;

  const parameters: AdkToolParametersSchema = resolvedJsonSchema
    ? jsonSchemaToGeminiSchema(resolvedJsonSchema)
    : ({ type: 'OBJECT', properties: {} } as AdkToolParametersSchema);

  const requireConfirmation =
    descriptor.needsApproval === undefined
      ? undefined
      : typeof descriptor.needsApproval === 'boolean'
        ? descriptor.needsApproval
        : async (input: unknown) => {
            const predicate = descriptor.needsApproval as (
              args: unknown,
            ) => boolean | Promise<boolean>;
            const validated = descriptor.inputSchema
              ? await validateAiSchema(descriptor.inputSchema, input)
              : input;
            return predicate(validated);
          };

  return new FunctionTool<AdkToolParametersSchema>({
    name: descriptor.name,
    description: descriptor.description,
    parameters,
    ...(requireConfirmation !== undefined ? { requireConfirmation } : {}),
    execute: async (input, toolContext) => {
      const validatedArgs = descriptor.inputSchema
        ? await validateAiSchema(descriptor.inputSchema, input)
        : input;
      const fn = descriptor.execute as (args: unknown, client?: unknown) => unknown;
      return fn(validatedArgs, toolContext);
    },
  });
}
