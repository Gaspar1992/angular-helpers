import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk';
import type { AiCitation, AiToolCall } from '@angular-helpers/ai';
import {
  parseWireStream,
  type AiBaseHttpProviderConfig,
  type AiWireDriver,
  type AiWireRequest,
} from '@angular-helpers/ai/providers';
import {
  accumulateWireUsage,
  applyGenerationConfigToWireBody,
  buildLlmGroundingMetadata,
  buildLlmUsageMetadata,
  translateLlmRequestToWireContext,
  type AdkPart,
} from './adk-llm-translation';
import { getAdkCitationDedupKey } from './adk-sse-translator';

/** Constructor parameters for `AdkWireDriverLlm`. */
export interface AdkWireDriverLlmParams<TConfig extends AiBaseHttpProviderConfig> {
  /** Model identifier exposed on `BaseLlm.model` (e.g. `'claude-sonnet-4-5'`, `'openai/gpt-4o'`). */
  readonly model: string;
  /** Wire protocol driver from `@angular-helpers/ai/providers` (or a custom `AiWireDriver`). */
  readonly driver: AiWireDriver<TConfig>;
  /** Provider HTTP configuration (baseUrl, apiKey, headers, fetch, model, etc.). */
  readonly config: TConfig;
  /**
   * Optional model name forwarded in the wire request body when `model` carries a registry prefix
   * (for example `model: 'openai/gpt-4o'` with `wireModel: 'gpt-4o'`).
   */
  readonly wireModel?: string;
}

interface PendingOpenAiToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

interface PendingAnthropicToolBlock {
  id: string;
  name: string;
  partialJson: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

function createAbortError(reason?: unknown): Error {
  if (reason instanceof Error) {
    return reason;
  }
  const err = new Error(
    typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted.',
  );
  err.name = 'AbortError';
  return err;
}

function parseJsonObjectSafe(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isPlainRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function mergeWireRequestHeaders(
  config: AiBaseHttpProviderConfig,
  driverHeaders: Record<string, string> | undefined,
  hasBody: boolean,
): Promise<Record<string, string>> {
  const dynamicHeaders = config.getAuthHeaders ? await config.getAuthHeaders() : undefined;
  return {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...driverHeaders,
    ...config.headers,
    ...dynamicHeaders,
  };
}

function extractOpenAiUsageFromFrame(
  frame: Record<string, unknown>,
  usageState: {
    inputTokens: number | undefined;
    outputTokens: number | undefined;
    totalTokens: number | undefined;
  },
): void {
  const usageRaw = frame['usage'];
  if (!isPlainRecord(usageRaw)) {
    return;
  }
  if (typeof usageRaw['prompt_tokens'] === 'number') {
    usageState.inputTokens = usageRaw['prompt_tokens'];
  }
  if (typeof usageRaw['completion_tokens'] === 'number') {
    usageState.outputTokens = usageRaw['completion_tokens'];
  }
  if (typeof usageRaw['total_tokens'] === 'number') {
    usageState.totalTokens = usageRaw['total_tokens'];
  }
}

function extractOllamaUsageFromFrame(
  frame: Record<string, unknown>,
  usageState: {
    inputTokens: number | undefined;
    outputTokens: number | undefined;
    totalTokens: number | undefined;
  },
): void {
  const promptEval =
    typeof frame['prompt_eval_count'] === 'number' ? frame['prompt_eval_count'] : undefined;
  const evalCount = typeof frame['eval_count'] === 'number' ? frame['eval_count'] : undefined;
  if (promptEval !== undefined) {
    usageState.inputTokens = promptEval;
  }
  if (evalCount !== undefined) {
    usageState.outputTokens = evalCount;
  }
  if (promptEval !== undefined || evalCount !== undefined) {
    usageState.totalTokens = (promptEval ?? 0) + (evalCount ?? 0);
  }
}

/**
 * Google ADK `BaseLlm` adapter backed by any `@angular-helpers/ai/providers` `AiWireDriver`
 * (Anthropic, OpenAI / OpenAI-compatible, Ollama, or custom wire drivers).
 *
 * Translates ADK `LlmRequest` (contents, system instructions, tool declarations, multi-turn
 * `functionCall` / `functionResponse`, and generation config) into wire HTTP requests and
 * streams ADK `LlmResponse` chunks with `AbortSignal` propagation.
 */
export class AdkWireDriverLlm<
  TConfig extends AiBaseHttpProviderConfig = AiBaseHttpProviderConfig,
> extends BaseLlm {
  static override readonly supportedModels: Array<string | RegExp> = [];

  private readonly driver: AiWireDriver<TConfig>;
  private readonly config: TConfig;
  private readonly wireModel: string;

  constructor(params: AdkWireDriverLlmParams<TConfig>) {
    super({ model: params.model });
    this.driver = params.driver;
    this.config = params.config;
    this.wireModel = params.wireModel ?? params.config.model ?? params.model;
  }

  override async *generateContentAsync(
    llmRequest: LlmRequest,
    stream = false,
    abortSignal?: AbortSignal,
  ): AsyncGenerator<LlmResponse, void> {
    if (abortSignal?.aborted) {
      throw createAbortError(abortSignal.reason);
    }

    const fetchImpl = this.config.fetch ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      yield {
        errorCode: 'NO_FETCH',
        errorMessage: 'No fetch implementation available for AdkWireDriverLlm.',
      };
      return;
    }

    const effectiveConfig: TConfig = {
      ...this.config,
      model: this.wireModel,
    };

    const wireContext = translateLlmRequestToWireContext(llmRequest, effectiveConfig, stream);
    const builtRequest: AiWireRequest = await this.driver.buildRequest(wireContext);
    const bodyWithConfig = applyGenerationConfigToWireBody(
      builtRequest.body,
      this.driver.id,
      llmRequest.config,
    );

    const method = builtRequest.method ?? 'POST';
    const hasBody = method !== 'GET' && bodyWithConfig !== undefined;
    const headers = await mergeWireRequestHeaders(effectiveConfig, builtRequest.headers, hasBody);

    if (abortSignal?.aborted) {
      throw createAbortError(abortSignal.reason);
    }

    let response: Response;
    try {
      response = await fetchImpl(builtRequest.url, {
        method,
        headers,
        ...(hasBody ? { body: JSON.stringify(bodyWithConfig) } : {}),
        ...(effectiveConfig.credentials ? { credentials: effectiveConfig.credentials } : {}),
        ...(abortSignal ? { signal: abortSignal } : {}),
      });
    } catch (error: unknown) {
      if (abortSignal?.aborted || isAbortError(error)) {
        throw error;
      }
      yield {
        errorCode: 'NETWORK_ERROR',
        errorMessage: error instanceof Error ? error.message : String(error),
      };
      return;
    }

    if (!response.ok) {
      let errorBody = '';
      try {
        errorBody = await response.text();
      } catch {
        errorBody = '';
      }
      const suffix = errorBody.trim().length > 0 ? `: ${errorBody.trim()}` : '';
      yield {
        errorCode: String(response.status),
        errorMessage:
          `Model request (${this.driver.id}) failed with HTTP ${response.status} ${response.statusText}${suffix}`.trim(),
      };
      return;
    }

    const format =
      this.driver.resolveStreamFormat?.(response, effectiveConfig, stream) ??
      (stream ? this.driver.streamFormat : 'json');
    let accumulatedText = '';
    let accumulatedThought = '';
    let callSeq = 0;
    const collectedToolCalls: AiToolCall[] = [];
    const collectedCitations: AiCitation[] = [];
    const seenCitationKeys = new Set<string>();
    const pendingOpenAiCalls = new Map<number, PendingOpenAiToolCall>();
    const pendingAnthropicBlocks = new Map<number, PendingAnthropicToolBlock>();
    const usageState: {
      inputTokens: number | undefined;
      outputTokens: number | undefined;
      totalTokens: number | undefined;
    } = {
      inputTokens: undefined,
      outputTokens: undefined,
      totalTokens: undefined,
    };

    const nextCallId = (): string => `${this.driver.id}-call-${++callSeq}`;

    try {
      for await (const frame of parseWireStream(response, format, abortSignal)) {
        if (abortSignal?.aborted) {
          throw createAbortError(abortSignal.reason);
        }

        if (isPlainRecord(frame)) {
          extractOpenAiUsageFromFrame(frame, usageState);
          extractOllamaUsageFromFrame(frame, usageState);

          // Handle OpenAI streaming tool_calls deltas (choices[0].delta.tool_calls).
          if (stream && this.consumeOpenAiStreamingToolCallDeltas(frame, pendingOpenAiCalls)) {
            // Continue to also check for any text delta on the same frame.
          }

          // Handle Anthropic streaming tool_use blocks without leaking partial_json as text.
          if (
            stream &&
            this.consumeAnthropicStreamingToolFrame(
              frame,
              pendingAnthropicBlocks,
              collectedToolCalls,
              nextCallId,
            )
          ) {
            continue;
          }
        }

        const chunk = this.driver.parseFrame(frame, effectiveConfig);
        if (!chunk) {
          continue;
        }

        if (chunk.error) {
          yield {
            errorCode: chunk.error.code ?? 'STREAM_ERROR',
            errorMessage: chunk.error.message,
          };
          return;
        }

        if (chunk.usage) {
          accumulateWireUsage(chunk.usage, usageState);
        }

        if (chunk.toolCalls && chunk.toolCalls.length > 0) {
          for (const call of chunk.toolCalls) {
            collectedToolCalls.push({
              id: call.id.trim().length > 0 ? call.id : nextCallId(),
              name: call.name,
              args: call.args ?? {},
            });
          }
        }

        if (chunk.citations && chunk.citations.length > 0) {
          for (const citation of chunk.citations) {
            const key = getAdkCitationDedupKey(citation);
            if (key.length > 0 && seenCitationKeys.has(key)) {
              continue;
            }
            if (key.length > 0) {
              seenCitationKeys.add(key);
            }
            collectedCitations.push(citation);
          }
        }

        const partialParts: AdkPart[] = [];
        if (chunk.reasoning && chunk.reasoning.length > 0) {
          accumulatedThought += chunk.reasoning;
          if (stream) {
            partialParts.push({ text: chunk.reasoning, thought: true });
          }
        }

        if (chunk.text && chunk.text.length > 0) {
          accumulatedText += chunk.text;
          if (stream) {
            partialParts.push({ text: chunk.text });
          }
        }

        if (stream && partialParts.length > 0) {
          yield {
            content: {
              role: 'model',
              parts: partialParts,
            },
            partial: true,
          };
        }
      }
    } catch (error: unknown) {
      if (abortSignal?.aborted || isAbortError(error)) {
        throw error;
      }
      yield {
        errorCode: 'STREAM_ERROR',
        errorMessage: error instanceof Error ? error.message : String(error),
      };
      return;
    }

    if (abortSignal?.aborted) {
      throw createAbortError(abortSignal.reason);
    }

    // Flush any pending OpenAI streaming tool calls ordered by index.
    if (pendingOpenAiCalls.size > 0) {
      const sortedIndices = [...pendingOpenAiCalls.keys()].sort((a, b) => a - b);
      for (const index of sortedIndices) {
        const pending = pendingOpenAiCalls.get(index);
        if (pending && pending.name.length > 0) {
          collectedToolCalls.push({
            id: pending.id.trim().length > 0 ? pending.id : nextCallId(),
            name: pending.name,
            args: parseJsonObjectSafe(pending.argumentsJson),
          });
        }
      }
    }

    // Flush any unclosed Anthropic streaming tool blocks.
    if (pendingAnthropicBlocks.size > 0) {
      const sortedIndices = [...pendingAnthropicBlocks.keys()].sort((a, b) => a - b);
      for (const index of sortedIndices) {
        const block = pendingAnthropicBlocks.get(index);
        if (block && block.name.length > 0) {
          collectedToolCalls.push({
            id: block.id.trim().length > 0 ? block.id : nextCallId(),
            name: block.name,
            args: parseJsonObjectSafe(block.partialJson),
          });
        }
      }
    }

    const parts: AdkPart[] = [];
    if (accumulatedThought.length > 0) {
      parts.push({ text: accumulatedThought, thought: true });
    }
    if (accumulatedText.length > 0) {
      parts.push({ text: accumulatedText });
    }
    for (const call of collectedToolCalls) {
      parts.push({
        functionCall: {
          id: call.id,
          name: call.name,
          args: call.args,
        },
      });
    }

    const usageMetadata = buildLlmUsageMetadata(
      usageState.inputTokens,
      usageState.outputTokens,
      usageState.totalTokens,
    );
    const groundingMetadata = buildLlmGroundingMetadata(collectedCitations);

    if (parts.length === 0 && !usageMetadata && !groundingMetadata) {
      yield {
        content: { role: 'model', parts: [] },
        partial: false,
        turnComplete: true,
      };
      return;
    }

    yield {
      ...(parts.length > 0 ? { content: { role: 'model', parts } } : {}),
      partial: false,
      turnComplete: true,
      ...(usageMetadata ? { usageMetadata } : {}),
      ...(groundingMetadata ? { groundingMetadata } : {}),
    };
  }

  override async connect(_llmRequest: LlmRequest): Promise<BaseLlmConnection> {
    throw new Error(
      `Bidirectional live connections via connect() are not supported by AdkWireDriverLlm (${this.driver.id}). Use generateContentAsync() instead.`,
    );
  }

  private consumeOpenAiStreamingToolCallDeltas(
    frame: Record<string, unknown>,
    pending: Map<number, PendingOpenAiToolCall>,
  ): boolean {
    const choices = Array.isArray(frame['choices']) ? frame['choices'] : [];
    const firstChoice = isPlainRecord(choices[0]) ? choices[0] : undefined;
    const delta = isPlainRecord(firstChoice?.['delta']) ? firstChoice['delta'] : undefined;
    const rawToolCalls = delta?.['tool_calls'];
    if (!Array.isArray(rawToolCalls) || rawToolCalls.length === 0) {
      return false;
    }

    for (const rawEntry of rawToolCalls) {
      if (!isPlainRecord(rawEntry)) {
        continue;
      }
      const index = typeof rawEntry['index'] === 'number' ? rawEntry['index'] : pending.size;
      const existing = pending.get(index) ?? { id: '', name: '', argumentsJson: '' };
      if (typeof rawEntry['id'] === 'string' && rawEntry['id'].length > 0) {
        existing.id = rawEntry['id'];
      }
      const fn = isPlainRecord(rawEntry['function']) ? rawEntry['function'] : undefined;
      if (typeof fn?.['name'] === 'string' && fn['name'].length > 0) {
        existing.name += fn['name'];
      }
      if (typeof fn?.['arguments'] === 'string') {
        existing.argumentsJson += fn['arguments'];
      }
      pending.set(index, existing);
    }

    return true;
  }

  private consumeAnthropicStreamingToolFrame(
    frame: Record<string, unknown>,
    pending: Map<number, PendingAnthropicToolBlock>,
    collectedToolCalls: AiToolCall[],
    nextCallId: () => string,
  ): boolean {
    const type = frame['type'];
    if (type === 'content_block_start') {
      const block = isPlainRecord(frame['content_block']) ? frame['content_block'] : undefined;
      if (block?.['type'] === 'tool_use' && typeof block['name'] === 'string') {
        const index = typeof frame['index'] === 'number' ? frame['index'] : pending.size;
        const rawInput = isPlainRecord(block['input']) ? block['input'] : undefined;
        const initialJson =
          rawInput && Object.keys(rawInput).length > 0 ? JSON.stringify(rawInput) : '';
        pending.set(index, {
          id: typeof block['id'] === 'string' ? block['id'] : '',
          name: block['name'],
          partialJson: initialJson,
        });
        return true;
      }
      return false;
    }

    if (type === 'content_block_delta') {
      const index = typeof frame['index'] === 'number' ? frame['index'] : -1;
      const activeBlock = pending.get(index);
      const delta = isPlainRecord(frame['delta']) ? frame['delta'] : undefined;
      if (activeBlock && delta?.['type'] === 'input_json_delta') {
        if (typeof delta['partial_json'] === 'string') {
          activeBlock.partialJson += delta['partial_json'];
        }
        return true;
      }
      return false;
    }

    if (type === 'content_block_stop') {
      const index = typeof frame['index'] === 'number' ? frame['index'] : -1;
      const finished = pending.get(index);
      if (finished) {
        pending.delete(index);
        collectedToolCalls.push({
          id: finished.id.trim().length > 0 ? finished.id : nextCallId(),
          name: finished.name,
          args: parseJsonObjectSafe(finished.partialJson),
        });
        return true;
      }
      return false;
    }

    return false;
  }
}
