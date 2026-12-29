import type { AiSchema, AiToolDescriptor } from '../models/ai.types';

/**
 * Defines a strongly-typed AI tool descriptor once so it can be reused by
 * both `AiToolRegistry` (in-page prompting) and `@angular-helpers/ai/webmcp`.
 *
 * Accepts either `const` JSON Schema objects or Standard Schema v1 validators
 * (Zod, Valibot, ArkType) and infers `execute(args)` types automatically.
 */
export function defineAiTool<
  const InputSchema extends AiSchema = object,
  const OutputSchema extends AiSchema = object,
>(tool: AiToolDescriptor<InputSchema, OutputSchema>): AiToolDescriptor<InputSchema, OutputSchema> {
  if (!tool.name || !tool.name.trim()) {
    throw new Error('defineAiTool: tool "name" must be a non-empty string.');
  }
  if (!tool.description || !tool.description.trim()) {
    throw new Error(`defineAiTool: tool "${tool.name}" must have a non-empty "description".`);
  }
  return tool;
}
