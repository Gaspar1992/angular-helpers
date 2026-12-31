import type {
  AiToolCall,
  AnyAiToolDescriptor,
  StandardSchemaV1,
  StandardSchemaV1Props,
} from '@angular-helpers/ai';
import type { AiWireToolCallDelta } from './providers.types';

const DEFAULT_TOOL_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
};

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

export function resolveJsonSchemaConstraint(schema: object): object {
  if (!isStandardSchema(schema)) {
    return schema;
  }

  const jsonSchema = (
    schema['~standard'] as StandardSchemaV1Props & {
      readonly jsonSchema?: StandardJsonSchemaConverter;
    }
  ).jsonSchema;

  for (const convert of [jsonSchema?.output, jsonSchema?.input]) {
    if (typeof convert !== 'function') {
      continue;
    }
    try {
      const converted = convert({ target: 'draft-2020-12' });
      if (converted && typeof converted === 'object') {
        return converted;
      }
    } catch {
      // Fall through to next converter or generic object constraint.
    }
  }

  return { type: 'object' };
}

/**
 * Resolves a tool descriptor's `inputSchema` (raw JSON Schema or Standard Schema v1)
 * into a JSON Schema object suitable for native provider tool definitions.
 */
export function resolveToolInputSchema(tool: AnyAiToolDescriptor): Record<string, unknown> {
  if (!tool.inputSchema) {
    return DEFAULT_TOOL_INPUT_SCHEMA;
  }
  const resolved = resolveJsonSchemaConstraint(tool.inputSchema);
  if (typeof resolved === 'object' && resolved !== null && !Array.isArray(resolved)) {
    return resolved as Record<string, unknown>;
  }
  return DEFAULT_TOOL_INPUT_SCHEMA;
}

/**
 * Normalizes tool call arguments from either a JSON string (OpenAI) or a plain object
 * (Anthropic, Gemini, Ollama, HTTP proxy) into a `Record<string, unknown>`.
 */
export function parseToolArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
    return {};
  }

  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }

  return {};
}

/**
 * Ensures each tool call carries a non-empty `id` and plain object `args`,
 * so providers that omit call IDs (such as Gemini or Ollama) round-trip tool results cleanly.
 */
export function normalizeDriverToolCalls(
  calls: readonly AiToolCall[],
  driverId: string,
  nextIndex: () => number,
): AiToolCall[] {
  return calls.map((call) => ({
    id:
      typeof call.id === 'string' && call.id.trim().length > 0
        ? call.id
        : `${driverId}-call-${nextIndex()}`,
    name: call.name,
    args: parseToolArgs(call.args),
  }));
}

interface PendingToolCallEntry {
  id: string;
  name: string;
  argumentsJson: string;
}

/** Stateful per-turn accumulator that reassembles indexed `AiWireToolCallDelta` fragments. */
export interface ToolCallAccumulator {
  push(deltas: readonly AiWireToolCallDelta[]): void;
  finalize(driverId: string, nextIndex: () => number): AiToolCall[];
}

/**
 * Creates a pure, per-turn tool-call stream accumulator that merges indexed
 * `AiWireToolCallDelta` fragments and parses/normalizes final `AiToolCall` objects.
 */
export function createToolCallAccumulator(): ToolCallAccumulator {
  const entries = new Map<number, PendingToolCallEntry>();

  return {
    push(deltas: readonly AiWireToolCallDelta[]): void {
      for (const delta of deltas) {
        let entry = entries.get(delta.index);
        if (!entry) {
          entry = { id: '', name: '', argumentsJson: '' };
          entries.set(delta.index, entry);
        }
        if (typeof delta.id === 'string' && delta.id.length > 0 && entry.id.length === 0) {
          entry.id = delta.id;
        }
        if (typeof delta.name === 'string' && delta.name.length > 0 && entry.name.length === 0) {
          entry.name = delta.name;
        }
        if (typeof delta.argumentsDelta === 'string' && delta.argumentsDelta.length > 0) {
          entry.argumentsJson += delta.argumentsDelta;
        }
      }
    },
    finalize(driverId: string, nextIndex: () => number): AiToolCall[] {
      if (entries.size === 0) {
        return [];
      }
      const ordered = [...entries.entries()].sort(([a], [b]) => a - b);
      const rawCalls: AiToolCall[] = [];
      for (const [, entry] of ordered) {
        if (entry.name.trim().length === 0) {
          continue;
        }
        rawCalls.push({
          id: entry.id,
          name: entry.name,
          args: parseToolArgs(entry.argumentsJson),
        });
      }
      return normalizeDriverToolCalls(rawCalls, driverId, nextIndex);
    },
  };
}

/**
 * Parses OpenAI-style function tool call entries (`{ id?, function: { name, arguments } }`)
 * into normalized `AiToolCall` objects.
 */
export function parseFunctionToolCalls(rawToolCalls: unknown): AiToolCall[] {
  if (!Array.isArray(rawToolCalls)) {
    return [];
  }
  const calls: AiToolCall[] = [];
  for (const entry of rawToolCalls) {
    const tc = entry as Record<string, unknown> | undefined;
    const fn = tc?.['function'] as Record<string, unknown> | undefined;
    const name = typeof fn?.['name'] === 'string' ? fn['name'] : undefined;
    if (!name) {
      continue;
    }
    calls.push({
      id: typeof tc?.['id'] === 'string' ? tc['id'] : '',
      name,
      args: parseToolArgs(fn?.['arguments']),
    });
  }
  return calls;
}

/**
 * Serializes tool descriptors into OpenAI-style function tool definitions.
 */
export function serializeFunctionTools(
  tools: readonly AnyAiToolDescriptor[],
): Record<string, unknown>[] {
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: resolveToolInputSchema(tool),
    },
  }));
}
