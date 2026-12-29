import type {
  AiAvailabilityOptions,
  AiSessionOptions,
  AnyAiToolDescriptor,
  LanguageModelOptions,
} from '../models/ai.types';
import type { AiToolRegistry } from '../services/ai-tool-registry.service';

/**
 * Extracts capability-probing options (`samplingMode`, `expectedInputs`, `expectedOutputs`)
 * for `AiProvider.availability()`, returning `undefined` when none are configured.
 */
export function buildAvailabilityOptions(
  options: LanguageModelOptions,
): AiAvailabilityOptions | undefined {
  if (
    options.samplingMode === undefined &&
    options.expectedInputs === undefined &&
    options.expectedOutputs === undefined
  ) {
    return undefined;
  }

  return {
    ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
    ...(options.expectedInputs !== undefined ? { expectedInputs: options.expectedInputs } : {}),
    ...(options.expectedOutputs !== undefined ? { expectedOutputs: options.expectedOutputs } : {}),
  };
}

function resolveSessionTools(
  options: LanguageModelOptions,
  toolRegistry: AiToolRegistry | null,
): readonly AnyAiToolDescriptor[] | undefined {
  if (options.tools === 'registered') {
    if (!toolRegistry) {
      return [];
    }
    return toolRegistry.tools().map((tool) => ({
      ...tool,
      execute: (args: never, client?: unknown) => toolRegistry.execute(tool.name, args, client),
    }));
  }

  return options.tools;
}

/**
 * Builds the full `AiSessionOptions` payload forwarded to `AiProvider.createSession()`,
 * preserving all six `LanguageModelOptions` fields plus an optional `AbortSignal`.
 */
export function buildSessionOptions(
  options: LanguageModelOptions,
  toolRegistry: AiToolRegistry | null,
  signal?: AbortSignal,
): AiSessionOptions {
  const resolvedTools = resolveSessionTools(options, toolRegistry);
  return {
    ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
    ...(options.initialPrompts ? { initialPrompts: options.initialPrompts } : {}),
    ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
    ...(options.expectedInputs ? { expectedInputs: options.expectedInputs } : {}),
    ...(options.expectedOutputs ? { expectedOutputs: options.expectedOutputs } : {}),
    ...(resolvedTools ? { tools: resolvedTools } : {}),
    ...(signal ? { signal } : {}),
  };
}
