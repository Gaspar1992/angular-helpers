/** Path segment format used by Standard Schema v1 issues. */
export interface StandardSchemaV1PathSegment {
  readonly key: PropertyKey;
}

/** Validation issue format defined by Standard Schema v1. */
export interface StandardSchemaV1Issue {
  readonly message: string;
  readonly path?: readonly (PropertyKey | StandardSchemaV1PathSegment)[] | undefined;
}

/** Successful validation result defined by Standard Schema v1. */
export interface StandardSchemaV1SuccessResult<Output> {
  readonly value: Output;
  readonly issues?: undefined;
}

/** Failed validation result defined by Standard Schema v1. */
export interface StandardSchemaV1FailureResult {
  readonly issues: readonly StandardSchemaV1Issue[];
}

/** Validation result union defined by Standard Schema v1. */
export type StandardSchemaV1Result<Output> =
  | StandardSchemaV1SuccessResult<Output>
  | StandardSchemaV1FailureResult;

/** Compile-time input/output type carrier defined by Standard Schema v1. */
export interface StandardSchemaV1Types<Input = unknown, Output = Input> {
  readonly input: Input;
  readonly output: Output;
}

/** Properties exposed on the `'~standard'` key by Standard Schema v1 validators. */
export interface StandardSchemaV1Props<Input = unknown, Output = Input> {
  readonly version: 1;
  readonly vendor: string;
  readonly validate: (
    value: unknown,
  ) => StandardSchemaV1Result<Output> | Promise<StandardSchemaV1Result<Output>>;
  readonly types?: StandardSchemaV1Types<Input, Output> | undefined;
}

/**
 * Zero-dependency Standard Schema v1 interface compatible with
 * Zod (v3.24+/v4), Valibot (v1+), ArkType (v2+), and any other compliant library.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly '~standard': StandardSchemaV1Props<Input, Output>;
}

/** Normalized validation issue stored on `AiSchemaValidationError`. */
export interface AiSchemaValidationIssue {
  readonly message: string;
  readonly path?: readonly PropertyKey[];
}

function formatIssue(issue: AiSchemaValidationIssue): string {
  if (issue.path && issue.path.length > 0) {
    return `${issue.path.map(String).join('.')}: ${issue.message}`;
  }
  return issue.message;
}

/**
 * Typed error thrown and stored by `@angular-helpers/ai` primitives when a
 * structured model output or tool argument payload fails runtime schema validation.
 */
export class AiSchemaValidationError extends Error {
  readonly rawValue: unknown;
  readonly issues: readonly AiSchemaValidationIssue[];

  constructor(rawValue: unknown, issues: readonly AiSchemaValidationIssue[], message?: string) {
    const details = issues.map(formatIssue).join('; ');
    super(message ?? `AI schema validation failed: ${details || 'value does not match schema'}`);
    this.name = 'AiSchemaValidationError';
    this.rawValue = rawValue;
    this.issues = issues;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Runtime type guard detecting whether a schema object implements Standard Schema v1 (`~standard`).
 */
export function isStandardSchema(value: unknown): value is StandardSchemaV1 {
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

interface StandardJsonSchemaConverter {
  readonly output?: (options: { readonly target: string }) => Record<string, unknown>;
  readonly input?: (options: { readonly target: string }) => Record<string, unknown>;
}

/**
 * Resolves a JSON Schema object suitable for browser Prompt API `responseConstraint`
 * or tool `inputSchema` from either a raw JSON Schema object or a Standard Schema v1 validator.
 */
export function resolveJsonSchemaConstraint(schema: object): object {
  if (!isStandardSchema(schema)) {
    return schema;
  }

  const jsonSchema = (
    schema['~standard'] as StandardSchemaV1Props & {
      readonly jsonSchema?: StandardJsonSchemaConverter;
    }
  ).jsonSchema;

  if (typeof jsonSchema?.output === 'function') {
    try {
      const converted = jsonSchema.output({ target: 'draft-2020-12' });
      if (converted && typeof converted === 'object') {
        return converted;
      }
    } catch {
      // Fall through to input converter or generic object constraint.
    }
  }

  if (typeof jsonSchema?.input === 'function') {
    try {
      const converted = jsonSchema.input({ target: 'draft-2020-12' });
      if (converted && typeof converted === 'object') {
        return converted;
      }
    } catch {
      // Fall through to generic object constraint.
    }
  }

  return { type: 'object' };
}

function normalizeStandardIssues(
  issues: readonly StandardSchemaV1Issue[],
): AiSchemaValidationIssue[] {
  return issues.map((issue) => {
    const path = issue.path?.map((segment) =>
      typeof segment === 'object' && segment !== null && 'key' in segment ? segment.key : segment,
    );
    return path && path.length > 0 ? { message: issue.message, path } : { message: issue.message };
  });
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

function describeValueType(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return String(value);
  }
  return typeof value;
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
  issues: AiSchemaValidationIssue[],
): void {
  const pushIssue = (message: string, issuePath: readonly PropertyKey[] = path): void => {
    issues.push(issuePath.length > 0 ? { message, path: issuePath } : { message });
  };

  if (Array.isArray(schema.enum)) {
    const matched = schema.enum.some((allowed) => Object.is(allowed, value));
    if (!matched) {
      pushIssue(`Expected one of [${schema.enum.map((v) => JSON.stringify(v)).join(', ')}]`);
      return;
    }
  }

  if (schema.type !== undefined) {
    const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
    const typeMatched = allowedTypes.some((t) => matchesJsonType(t, value));
    if (!typeMatched) {
      pushIssue(`Expected ${allowedTypes.join(' | ')}, received ${describeValueType(value)}`);
      return;
    }
  }

  if (Array.isArray(value)) {
    if (schema.items && typeof schema.items === 'object') {
      for (let i = 0; i < value.length; i += 1) {
        validateJsonSchemaNode(schema.items as JsonSchemaNode, value[i], [...path, i], issues);
      }
    }
    return;
  }

  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;

    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(record, key) || record[key] === undefined) {
          pushIssue(`Missing required property "${key}"`, [...path, key]);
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

/**
 * Lightweight zero-dependency JSON Schema runtime validator supporting
 * `type`, `properties`, `required`, `enum`, and `items`.
 */
export function validateJsonSchema(schema: object, value: unknown): AiSchemaValidationIssue[] {
  const issues: AiSchemaValidationIssue[] = [];
  validateJsonSchemaNode(schema as JsonSchemaNode, value, [], issues);
  return issues;
}

/**
 * Validates `value` against either a Standard Schema v1 validator (`~standard`)
 * or a `const` JSON Schema object.
 *
 * Returns the validated (and potentially transformed) output, or throws
 * `AiSchemaValidationError` containing `rawValue` and structured `issues`.
 */
export async function validateAiSchema<T = unknown>(schema: object, value: unknown): Promise<T> {
  if (isStandardSchema(schema)) {
    const result = await schema['~standard'].validate(value);
    if (result.issues) {
      throw new AiSchemaValidationError(value, normalizeStandardIssues(result.issues));
    }
    return result.value as T;
  }

  const issues = validateJsonSchema(schema, value);
  if (issues.length > 0) {
    throw new AiSchemaValidationError(value, issues);
  }
  return value as T;
}
