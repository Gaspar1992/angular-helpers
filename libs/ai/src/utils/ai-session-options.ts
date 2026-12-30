import type {
  AiAvailabilityOptions,
  AiPromptMessage,
  AiSessionOptions,
  AnyAiToolDescriptor,
  LanguageModelOptions,
} from '../models/ai.types';
import type { AiToolRegistry } from '../services/ai-tool-registry.service';
import { markValidatedToolExecutor, wrapValidatedToolExecutor } from './ai-tool-execution';

export interface BuildSessionOptionsOverrides {
  readonly signal?: AbortSignal;
  readonly initialPrompts?: readonly AiPromptMessage[];
}

/**
 * Extracts capability-probing options (`samplingMode`, `expectedInputs`, `expectedOutputs`, `model`)
 * for `AiProvider.availability()`, returning `undefined` when none are configured.
 */
export function buildAvailabilityOptions(
  options: LanguageModelOptions,
): AiAvailabilityOptions | undefined {
  if (
    options.samplingMode === undefined &&
    options.expectedInputs === undefined &&
    options.expectedOutputs === undefined &&
    options.model === undefined
  ) {
    return undefined;
  }

  return {
    ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
    ...(options.expectedInputs !== undefined ? { expectedInputs: options.expectedInputs } : {}),
    ...(options.expectedOutputs !== undefined ? { expectedOutputs: options.expectedOutputs } : {}),
    ...(options.model !== undefined ? { model: options.model } : {}),
  };
}

export function resolveSessionTools(
  options: LanguageModelOptions,
  toolRegistry: AiToolRegistry | null,
): readonly AnyAiToolDescriptor[] | undefined {
  if (options.tools === 'registered') {
    if (!toolRegistry) {
      return [];
    }
    return toolRegistry.tools().map((tool) => ({
      ...tool,
      execute: markValidatedToolExecutor((args: never, client?: unknown) =>
        toolRegistry.execute(tool.name, args, client),
      ),
    }));
  }

  if (!options.tools) {
    return undefined;
  }

  return options.tools.map((tool) => ({
    ...tool,
    execute: wrapValidatedToolExecutor(tool),
  }));
}

/**
 * Builds the full `AiSessionOptions` payload forwarded to `AiProvider.createSession()`,
 * preserving `LanguageModelOptions` fields plus optional overrides (`signal`, `initialPrompts`).
 */
export function buildSessionOptions(
  options: LanguageModelOptions,
  toolRegistry: AiToolRegistry | null,
  overrides?: BuildSessionOptionsOverrides,
): AiSessionOptions {
  const resolvedTools = resolveSessionTools(options, toolRegistry);
  const initialPrompts =
    overrides && 'initialPrompts' in overrides ? overrides.initialPrompts : options.initialPrompts;

  return {
    ...(options.systemPrompt ? { systemPrompt: options.systemPrompt } : {}),
    ...(initialPrompts && initialPrompts.length > 0 ? { initialPrompts } : {}),
    ...(options.samplingMode !== undefined ? { samplingMode: options.samplingMode } : {}),
    ...(options.expectedInputs ? { expectedInputs: options.expectedInputs } : {}),
    ...(options.expectedOutputs ? { expectedOutputs: options.expectedOutputs } : {}),
    ...(options.provider !== undefined ? { provider: options.provider } : {}),
    ...(options.model !== undefined ? { model: options.model } : {}),
    ...(options.routingPolicy !== undefined ? { routingPolicy: options.routingPolicy } : {}),
    ...(resolvedTools ? { tools: resolvedTools } : {}),
    ...(overrides?.signal ? { signal: overrides.signal } : {}),
  };
}
