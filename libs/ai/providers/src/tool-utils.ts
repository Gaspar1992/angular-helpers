import {
  resolveJsonSchemaConstraint,
  type AiToolCall,
  type AnyAiToolDescriptor,
} from '@angular-helpers/ai';

const DEFAULT_TOOL_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
};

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
