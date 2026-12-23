import type { AiToolDescriptor } from '../models/ai.types';

/**
 * Defines a strongly-typed AI tool descriptor once so it can be reused by
 * both `AiToolRegistry` (in-page prompting) and `@angular-helpers/ai/webmcp`.
 *
 * Preserves literal `const` JSON Schema types so `execute(args)` receives
 * inferred argument types matching Angular 22's `ToolDescriptor`.
 */
export function defineAiTool<
  const InputSchema extends object = object,
  const OutputSchema extends object = object,
>(tool: AiToolDescriptor<InputSchema, OutputSchema>): AiToolDescriptor<InputSchema, OutputSchema> {
  if (!tool.name || !tool.name.trim()) {
    throw new Error('defineAiTool: tool "name" must be a non-empty string.');
  }
  if (!tool.description || !tool.description.trim()) {
    throw new Error(`defineAiTool: tool "${tool.name}" must have a non-empty "description".`);
  }
  return tool;
}
