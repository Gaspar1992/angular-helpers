import { FunctionTool, type ToolInputParameters } from '@google/adk';
import type {
  AiSchema,
  AiToolDescriptor,
  AnyAiToolDescriptor,
  StandardSchemaV1,
  StandardSchemaV1Props,
} from '@angular-helpers/ai';

/** Gemini `Schema` shape accepted by Google ADK's `FunctionTool` parameters. */
export type AdkToolParametersSchema = Exclude<
  ToolInputParameters,
  undefined | { _def: unknown } | { _zod: unknown }
>;

interface StandardJsonSchemaConverter {
  readonly output?: (options: { readonly target: string }) => Record<string, unknown>;
  readonly input?: (options: { readonly target: string }) => Record<string, unknown>;
}

function isStandardSchema(value: unknown): value is StandardSchemaV1 {
  if (typeof value !== 'object' || value === null || !('~standard' in value)) {
    return false;
  }
  const standard = (value as { '~standard': unknown })['~standard'];
  return (
    typeof standard === 'object' &&
    standard !== null &&
    (standard as { version?: unknown }).version === 1 &&
    typeof (standard as { validate?: unknown }).validate === 'function'
  );
}

function resolveToolJsonSchema(schema: object): object {
  if (!isStandardSchema(schema)) {
    return schema;
  }

  const jsonSchema = (
    schema['~standard'] as StandardSchemaV1Props & {
      readonly jsonSchema?: StandardJsonSchemaConverter;
    }
  ).jsonSchema;

  const converter =
    typeof jsonSchema?.output === 'function'
      ? jsonSchema.output
      : typeof jsonSchema?.input === 'function'
        ? jsonSchema.input
        : undefined;

  if (converter) {
    const converted = converter({ target: 'draft-2020-12' });
    if (converted && typeof converted === 'object') {
      return converted;
    }
  }

  return { type: 'object' };
}

function matchesJsonType(expectedType: string, value: unknown): boolean {
  switch (expectedType) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    case 'array':
      return Array.isArray(value);
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    default:
      return true;
  }
}

interface JsonSchemaNode {
  readonly type?: string | readonly string[];
  readonly enum?: readonly unknown[];
  readonly properties?: Record<string, object>;
  readonly required?: readonly string[];
  readonly items?: object;
}

function validateJsonSchemaNode(
  schema: JsonSchemaNode,
  value: unknown,
  path: readonly PropertyKey[],
  issues: string[],
): void {
  const formatIssue = (msg: string, issuePath: readonly PropertyKey[] = path): string =>
    issuePath.length > 0 ? `${issuePath.map(String).join('.')}: ${msg}` : msg;

  if (Array.isArray(schema.enum) && !schema.enum.some((allowed) => Object.is(allowed, value))) {
    issues.push(
      formatIssue(`Expected one of [${schema.enum.map((v) => JSON.stringify(v)).join(', ')}]`),
    );
    return;
  }

  if (schema.type !== undefined) {
    const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowedTypes.some((t) => matchesJsonType(t, value))) {
      issues.push(formatIssue(`Expected ${allowedTypes.join(' | ')}`));
      return;
    }
  }

  if (Array.isArray(value) && schema.items && typeof schema.items === 'object') {
    for (let i = 0; i < value.length; i += 1) {
      validateJsonSchemaNode(schema.items as JsonSchemaNode, value[i], [...path, i], issues);
    }
    return;
  }

  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(record, key) || record[key] === undefined) {
          issues.push(formatIssue(`Missing required property "${key}"`, [...path, key]));
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object') {
      for (const [key, propSchema] of Object.entries(schema.properties)) {
        if (
          Object.prototype.hasOwnProperty.call(record, key) &&
          record[key] !== undefined &&
          propSchema &&
          typeof propSchema === 'object'
        ) {
          validateJsonSchemaNode(propSchema as JsonSchemaNode, record[key], [...path, key], issues);
        }
      }
    }
  }
}

async function validateToolInput(schema: object, value: unknown): Promise<unknown> {
  if (isStandardSchema(schema)) {
    const result = await schema['~standard'].validate(value);
    if (result.issues) {
      const details = result.issues.map((issue) => issue.message).join('; ');
      throw new Error(`AI schema validation failed: ${details || 'value does not match schema'}`);
    }
    return result.value;
  }

  const issues: string[] = [];
  validateJsonSchemaNode(schema as JsonSchemaNode, value, [], issues);
  if (issues.length > 0) {
    throw new Error(`AI schema validation failed: ${issues.join('; ')}`);
  }
  return value;
}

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
    ? resolveToolJsonSchema(descriptor.inputSchema)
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
              ? await validateToolInput(descriptor.inputSchema, input)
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
        ? await validateToolInput(descriptor.inputSchema, input)
        : input;
      const fn = descriptor.execute as (args: unknown, client?: unknown) => unknown;
      return fn(validatedArgs, toolContext);
    },
  });
}
