import type {
  AiChatMessage,
  AiCitation,
  AiFinishReason,
  AiPromptMessage,
  AiProvider,
  AiToolCall,
} from '@angular-helpers/ai';
import { trimTrailingSlash } from '../http-utils';
import { createAiProvider, defineAiProviderDriver } from '../provider-factory';
import type {
  AiWireChunk,
  AiWireStreamError,
  AiWireToolCallDelta,
  AiWireUsage,
  OpenAiResponsesProviderConfig,
} from '../providers.types';
import { promptInputToText } from '../session-history';
import { parseToolArgs, resolveJsonSchemaConstraint, resolveToolInputSchema } from '../tool-utils';
import { buildWireChunk, buildWireUsage, isPlainRecord } from './driver-utils';

function serializeResponsesChatMessages(
  chatMessages: readonly AiChatMessage[],
  instructionParts: string[],
): Record<string, unknown>[] {
  const input: Record<string, unknown>[] = [];

  for (const msg of chatMessages) {
    if (msg.role === 'system') {
      if (msg.content.trim().length > 0) {
        instructionParts.push(msg.content);
      }
      continue;
    }

    if (msg.role === 'tool') {
      input.push({
        type: 'function_call_output',
        call_id: msg.toolResult?.toolCallId ?? msg.id,
        output: msg.content,
      });
      continue;
    }

    if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
      if (msg.content.length > 0) {
        input.push({
          role: 'assistant',
          content: msg.content,
        });
      }
      for (const call of msg.toolCalls) {
        input.push({
          type: 'function_call',
          call_id: call.id,
          name: call.name,
          arguments: JSON.stringify(call.args ?? {}),
        });
      }
      continue;
    }

    input.push({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    });
  }

  return input;
}

function parseResponsesUsage(
  rawUsage: unknown,
  contextWindow: number | undefined,
): AiWireUsage | undefined {
  if (!isPlainRecord(rawUsage)) {
    return undefined;
  }

  return buildWireUsage({
    inputTokens:
      typeof rawUsage['input_tokens'] === 'number' ? rawUsage['input_tokens'] : undefined,
    outputTokens:
      typeof rawUsage['output_tokens'] === 'number' ? rawUsage['output_tokens'] : undefined,
    contextUsage:
      typeof rawUsage['total_tokens'] === 'number' ? rawUsage['total_tokens'] : undefined,
    contextWindow,
  });
}

function parseFunctionCallItem(item: unknown): AiToolCall | null {
  if (!isPlainRecord(item) || item['type'] !== 'function_call') {
    return null;
  }
  const name = typeof item['name'] === 'string' ? item['name'] : undefined;
  if (!name) {
    return null;
  }
  const id =
    typeof item['call_id'] === 'string' && item['call_id'].length > 0
      ? item['call_id']
      : typeof item['id'] === 'string'
        ? item['id']
        : '';
  return {
    id,
    name,
    args: parseToolArgs(item['arguments']),
  };
}

function parseResponsesError(
  raw: unknown,
  fallbackMessage = 'OpenAI Responses stream failed.',
): AiWireStreamError {
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return { message: raw.trim(), raw };
  }
  if (isPlainRecord(raw)) {
    const message =
      typeof raw['message'] === 'string' && raw['message'].trim().length > 0
        ? raw['message'].trim()
        : fallbackMessage;
    const code =
      typeof raw['code'] === 'string' && raw['code'].length > 0 ? raw['code'] : undefined;
    const type =
      typeof raw['type'] === 'string' && raw['type'].length > 0 && raw['type'] !== 'response.failed'
        ? raw['type']
        : undefined;
    return {
      message,
      ...(code !== undefined ? { code } : {}),
      ...(type !== undefined ? { type } : {}),
      raw,
    };
  }
  return { message: fallbackMessage, raw };
}

function mapResponsesIncompleteReason(rawDetails: unknown): AiFinishReason {
  const reason = isPlainRecord(rawDetails) ? rawDetails['reason'] : undefined;
  if (reason === 'max_output_tokens') {
    return 'length';
  }
  if (reason === 'content_filter') {
    return 'content-filter';
  }
  if (typeof reason === 'string' && reason.length > 0) {
    return 'other';
  }
  return 'length';
}

function hasOutputFunctionCall(output: unknown): boolean {
  return (
    Array.isArray(output) &&
    output.some((entry) => isPlainRecord(entry) && entry['type'] === 'function_call')
  );
}

function extractResponseId(obj: Record<string, unknown> | undefined): string | undefined {
  return typeof obj?.['id'] === 'string' && obj['id'].trim().length > 0 ? obj['id'] : undefined;
}

function parseResponsesAnnotation(raw: unknown): AiCitation | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  const id =
    typeof raw['file_id'] === 'string' && raw['file_id'].length > 0
      ? raw['file_id']
      : typeof raw['id'] === 'string' && raw['id'].length > 0
        ? raw['id']
        : undefined;
  const title =
    typeof raw['title'] === 'string' && raw['title'].length > 0
      ? raw['title']
      : typeof raw['filename'] === 'string' && raw['filename'].length > 0
        ? raw['filename']
        : undefined;
  const url = typeof raw['url'] === 'string' && raw['url'].length > 0 ? raw['url'] : undefined;
  const startIndex = typeof raw['start_index'] === 'number' ? raw['start_index'] : undefined;
  const endIndex = typeof raw['end_index'] === 'number' ? raw['end_index'] : undefined;

  const metaEntries: Record<string, unknown> = {};
  if (typeof raw['type'] === 'string' && raw['type'].length > 0) {
    metaEntries['type'] = raw['type'];
  }
  if (typeof raw['container_id'] === 'string' && raw['container_id'].length > 0) {
    metaEntries['containerId'] = raw['container_id'];
  }
  const hasMetadata = Object.keys(metaEntries).length > 0;

  if (
    id === undefined &&
    title === undefined &&
    url === undefined &&
    startIndex === undefined &&
    endIndex === undefined
  ) {
    return null;
  }

  return {
    ...(id !== undefined ? { id } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(startIndex !== undefined ? { startIndex } : {}),
    ...(endIndex !== undefined ? { endIndex } : {}),
    ...(hasMetadata ? { metadata: metaEntries } : {}),
  };
}

function extractResponsesReasoningText(entry: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ['summary', 'content'] as const) {
    const items = entry[key];
    if (!Array.isArray(items)) {
      continue;
    }
    for (const item of items) {
      if (isPlainRecord(item) && typeof item['text'] === 'string' && item['text'].length > 0) {
        parts.push(item['text']);
      }
    }
  }
  return parts.join('');
}

const OPENAI_RESPONSES_SESSION_STATE = Symbol('openAiResponsesSessionState');

interface OpenAiResponsesSessionState {
  readonly [OPENAI_RESPONSES_SESSION_STATE]: true;
  lastResponseId: string | undefined;
  syncedMessageCount: number;
  lastExplicitPreviousResponseId: string | undefined;
  pendingSyncedMessageCount: number | undefined;
  pendingExplicitPreviousResponseId: string | undefined;
}

function createOpenAiResponsesSessionState(): OpenAiResponsesSessionState {
  return {
    [OPENAI_RESPONSES_SESSION_STATE]: true,
    lastResponseId: undefined,
    syncedMessageCount: 0,
    lastExplicitPreviousResponseId: undefined,
    pendingSyncedMessageCount: undefined,
    pendingExplicitPreviousResponseId: undefined,
  };
}

function isOpenAiResponsesSessionState(value: unknown): value is OpenAiResponsesSessionState {
  return (
    typeof value === 'object' &&
    value !== null &&
    OPENAI_RESPONSES_SESSION_STATE in value &&
    (value as { [OPENAI_RESPONSES_SESSION_STATE]?: unknown })[OPENAI_RESPONSES_SESSION_STATE] ===
      true
  );
}

function normalizeResponseId(value: string | undefined): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function parseResponsesFrame(
  frame: string | Record<string, unknown>,
  config: OpenAiResponsesProviderConfig,
): AiWireChunk | null {
  if (typeof frame === 'string') {
    return null;
  }

  let eventType: string | undefined =
    typeof frame['event'] === 'string' ? frame['event'] : undefined;
  let payload: Record<string, unknown>;
  if ('data' in frame && isPlainRecord(frame['data'])) {
    payload = frame['data'];
  } else if (eventType === 'error' && typeof frame['data'] === 'string') {
    return {
      error: parseResponsesError(frame['data']),
      finishReason: 'error',
    };
  } else {
    payload = frame;
  }

  if (!eventType && typeof payload['type'] === 'string') {
    eventType = payload['type'];
  }

  if (eventType === 'response.failed' || eventType === 'error') {
    const responseObj = isPlainRecord(payload['response']) ? payload['response'] : undefined;
    const rawError = responseObj?.['error'] ?? payload['error'] ?? payload;
    return {
      error: parseResponsesError(rawError),
      finishReason: 'error',
    };
  }

  if (eventType === 'response.output_text.delta') {
    const delta = payload['delta'];
    return typeof delta === 'string' && delta.length > 0 ? { text: delta } : null;
  }

  if (eventType === 'response.function_call_arguments.delta') {
    const delta = payload['delta'];
    if (typeof delta !== 'string' || delta.length === 0) {
      return null;
    }
    const index =
      typeof payload['output_index'] === 'number'
        ? payload['output_index']
        : typeof payload['index'] === 'number'
          ? payload['index']
          : 0;
    const id =
      typeof payload['call_id'] === 'string' && payload['call_id'].length > 0
        ? payload['call_id']
        : typeof payload['item_id'] === 'string' && payload['item_id'].length > 0
          ? payload['item_id']
          : typeof payload['id'] === 'string' && payload['id'].length > 0
            ? payload['id']
            : undefined;
    const name =
      typeof payload['name'] === 'string' && payload['name'].length > 0
        ? payload['name']
        : undefined;
    const toolCallDelta: AiWireToolCallDelta = {
      index,
      ...(id !== undefined ? { id } : {}),
      ...(name !== undefined ? { name } : {}),
      argumentsDelta: delta,
    };
    return { toolCallDeltas: [toolCallDelta] };
  }

  if (
    eventType === 'response.reasoning_summary_text.delta' ||
    eventType === 'response.reasoning_text.delta' ||
    eventType === 'response.reasoning.delta'
  ) {
    const delta = payload['delta'];
    return typeof delta === 'string' && delta.length > 0 ? { reasoning: delta } : null;
  }

  if (eventType === 'response.output_text.annotation.added') {
    const citation = parseResponsesAnnotation(payload['annotation']);
    return citation ? { citations: [citation] } : null;
  }

  if (eventType === 'response.output_item.done') {
    const call = parseFunctionCallItem(payload['item']);
    return call ? { toolCalls: [call] } : null;
  }

  if (eventType === 'response.completed' || eventType === 'response.incomplete') {
    const responseObj = isPlainRecord(payload['response']) ? payload['response'] : undefined;
    if (responseObj?.['status'] === 'failed') {
      return {
        error: parseResponsesError(responseObj['error'] ?? responseObj),
        finishReason: 'error',
      };
    }
    const usage = parseResponsesUsage(
      responseObj?.['usage'] ?? payload['usage'],
      config.contextWindow,
    );
    const isIncomplete =
      eventType === 'response.incomplete' || responseObj?.['status'] === 'incomplete';
    const finishReason: AiFinishReason = isIncomplete
      ? mapResponsesIncompleteReason(
          responseObj?.['incomplete_details'] ?? payload['incomplete_details'],
        )
      : hasOutputFunctionCall(responseObj?.['output'] ?? payload['output'])
        ? 'tool-calls'
        : 'stop';
    const responseId = !isIncomplete
      ? (extractResponseId(responseObj) ?? extractResponseId(payload))
      : undefined;
    return {
      ...(usage !== undefined ? { usage } : {}),
      finishReason,
      ...(responseId !== undefined ? { responseId } : {}),
    };
  }

  if (eventType && eventType.startsWith('response.')) {
    return null;
  }

  if (
    payload['status'] === 'failed' ||
    (payload['error'] !== undefined && payload['error'] !== null)
  ) {
    return {
      error: parseResponsesError(payload['error'] ?? payload),
      finishReason: 'error',
    };
  }

  const textParts: string[] = [];
  const reasoningParts: string[] = [];
  const citations: AiCitation[] = [];
  const toolCalls: AiToolCall[] = [];

  if (Array.isArray(payload['output'])) {
    for (const entry of payload['output']) {
      if (!isPlainRecord(entry)) {
        continue;
      }
      if (entry['type'] === 'function_call') {
        const call = parseFunctionCallItem(entry);
        if (call) {
          toolCalls.push(call);
        }
      } else if (entry['type'] === 'reasoning') {
        const reasoningText = extractResponsesReasoningText(entry);
        if (reasoningText.length > 0) {
          reasoningParts.push(reasoningText);
        }
      } else if (entry['type'] === 'message' && Array.isArray(entry['content'])) {
        for (const part of entry['content']) {
          if (!isPlainRecord(part)) {
            continue;
          }
          if (
            (part['type'] === 'output_text' || part['type'] === 'text') &&
            typeof part['text'] === 'string' &&
            part['text'].length > 0
          ) {
            textParts.push(part['text']);
          }
          if (Array.isArray(part['annotations'])) {
            for (const rawAnnotation of part['annotations']) {
              const parsed = parseResponsesAnnotation(rawAnnotation);
              if (parsed) {
                citations.push(parsed);
              }
            }
          }
        }
      }
    }
  }

  if (
    textParts.length === 0 &&
    typeof payload['output_text'] === 'string' &&
    payload['output_text'].length > 0
  ) {
    textParts.push(payload['output_text']);
  }

  const text = textParts.length > 0 ? textParts.join('') : undefined;
  const reasoning = reasoningParts.length > 0 ? reasoningParts.join('') : undefined;
  const usage = parseResponsesUsage(payload['usage'], config.contextWindow);
  const rawStatus = typeof payload['status'] === 'string' ? payload['status'] : undefined;
  let finishReason: AiFinishReason | undefined;
  if (rawStatus === 'completed') {
    finishReason = toolCalls.length > 0 ? 'tool-calls' : 'stop';
  } else if (rawStatus === 'incomplete' || isPlainRecord(payload['incomplete_details'])) {
    finishReason = mapResponsesIncompleteReason(payload['incomplete_details']);
  } else if (rawStatus === 'cancelled') {
    finishReason = 'other';
  }
  const responseId = extractResponseId(payload);

  const chunk = buildWireChunk(text, toolCalls, usage, finishReason, [], reasoning, citations);
  if (!chunk && responseId === undefined) {
    return null;
  }

  return {
    ...chunk,
    ...(responseId !== undefined ? { responseId } : {}),
  };
}

/**
 * Protocol driver for the OpenAI Responses API (`/v1/responses`) supporting
 * event-typed SSE streaming (`response.output_text.delta`, `response.output_item.done`,
 * `response.completed`) and non-streaming JSON `output` responses.
 */
export const openAiResponsesWireDriver = defineAiProviderDriver<OpenAiResponsesProviderConfig>({
  id: 'openai-responses',
  streamFormat: 'sse-events',
  supportsToolCalling: true,
  createSessionState(config) {
    if (config.autoChainResponses !== true) {
      return undefined;
    }
    return createOpenAiResponsesSessionState();
  },
  cloneSessionState(state) {
    if (!isOpenAiResponsesSessionState(state)) {
      return undefined;
    }
    return {
      [OPENAI_RESPONSES_SESSION_STATE]: true,
      lastResponseId: state.lastResponseId,
      syncedMessageCount: state.syncedMessageCount,
      lastExplicitPreviousResponseId: state.lastExplicitPreviousResponseId,
      pendingSyncedMessageCount: undefined,
      pendingExplicitPreviousResponseId: undefined,
    };
  },
  buildRequest({
    config,
    messages,
    chatMessages,
    tools,
    responseConstraint,
    stream,
    sessionState,
  }) {
    const baseUrl = trimTrailingSlash(config.baseUrl ?? 'https://api.openai.com/v1');
    const instructionParts: string[] = [];

    if (typeof config.instructions === 'string' && config.instructions.trim().length > 0) {
      instructionParts.push(config.instructions);
    }

    const explicitPreviousResponseId = normalizeResponseId(
      typeof config.previousResponseId === 'function'
        ? config.previousResponseId()
        : config.previousResponseId,
    );

    const chainState =
      config.autoChainResponses === true && isOpenAiResponsesSessionState(sessionState)
        ? sessionState
        : undefined;

    let nonSystemChatMessages: AiChatMessage[] | undefined;
    let nonSystemMessages: AiPromptMessage[] | undefined;

    if (chatMessages) {
      nonSystemChatMessages = [];
      for (const msg of chatMessages) {
        if (msg.role === 'system') {
          if (msg.content.trim().length > 0) {
            instructionParts.push(msg.content);
          }
        } else {
          nonSystemChatMessages.push(msg);
        }
      }
    } else {
      nonSystemMessages = [];
      for (const msg of messages) {
        if (msg.role === 'system') {
          const text = promptInputToText(msg);
          if (text.trim().length > 0) {
            instructionParts.push(text);
          }
        } else {
          nonSystemMessages.push(msg);
        }
      }
    }

    const nonSystemCount = nonSystemChatMessages
      ? nonSystemChatMessages.length
      : nonSystemMessages!.length;

    let previousResponseId = explicitPreviousResponseId;
    let sliceStart = 0;

    if (chainState) {
      const historyShrunk = nonSystemCount < chainState.syncedMessageCount;
      const explicitOverrideActive = explicitPreviousResponseId !== undefined;
      const explicitOverrideChanged =
        explicitPreviousResponseId !== chainState.lastExplicitPreviousResponseId;

      if (explicitOverrideActive) {
        previousResponseId = explicitPreviousResponseId;
        if (
          !historyShrunk &&
          !explicitOverrideChanged &&
          explicitPreviousResponseId === chainState.lastResponseId &&
          chainState.syncedMessageCount > 0
        ) {
          sliceStart = chainState.syncedMessageCount;
        }
      } else if (!historyShrunk && chainState.lastResponseId !== undefined) {
        previousResponseId = chainState.lastResponseId;
        if (chainState.syncedMessageCount > 0) {
          sliceStart = chainState.syncedMessageCount;
        }
      } else {
        previousResponseId = undefined;
      }

      chainState.pendingSyncedMessageCount = nonSystemCount + 1;
      chainState.pendingExplicitPreviousResponseId = explicitPreviousResponseId;
    }

    let input: Record<string, unknown>[];
    if (nonSystemChatMessages) {
      const deltaChatMessages =
        sliceStart > 0 ? nonSystemChatMessages.slice(sliceStart) : nonSystemChatMessages;
      input = serializeResponsesChatMessages(deltaChatMessages, instructionParts);
    } else {
      const deltaMessages =
        sliceStart > 0 ? nonSystemMessages!.slice(sliceStart) : nonSystemMessages!;
      input = deltaMessages.map((msg) => ({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: promptInputToText(msg),
      }));
    }

    const body: Record<string, unknown> = {
      model: config.model,
      input,
      stream,
      ...(instructionParts.length > 0 ? { instructions: instructionParts.join('\n\n') } : {}),
      ...(previousResponseId !== undefined ? { previous_response_id: previousResponseId } : {}),
      ...(typeof config.store === 'boolean' ? { store: config.store } : {}),
      ...(typeof config.maxOutputTokens === 'number'
        ? { max_output_tokens: config.maxOutputTokens }
        : {}),
    };

    if (tools && tools.length > 0) {
      body['tools'] = tools.map((tool) => ({
        type: 'function',
        name: tool.name,
        description: tool.description,
        parameters: resolveToolInputSchema(tool),
      }));
    }

    if (responseConstraint) {
      body['text'] = {
        format: {
          type: 'json_schema',
          name: config.structuredOutputName ?? 'response',
          schema: resolveJsonSchemaConstraint(responseConstraint),
          ...(config.structuredOutputStrict !== undefined
            ? { strict: config.structuredOutputStrict }
            : {}),
        },
      };
    }

    return {
      url: `${baseUrl}/responses`,
      method: 'POST',
      headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
      body,
    };
  },
  parseFrame(frame, config, sessionState) {
    const chunk = parseResponsesFrame(frame, config);
    if (
      chunk?.responseId &&
      !chunk.error &&
      config.autoChainResponses === true &&
      isOpenAiResponsesSessionState(sessionState)
    ) {
      sessionState.lastResponseId = chunk.responseId;
      if (sessionState.pendingSyncedMessageCount !== undefined) {
        sessionState.syncedMessageCount = sessionState.pendingSyncedMessageCount;
      }
      sessionState.lastExplicitPreviousResponseId = sessionState.pendingExplicitPreviousResponseId;
      sessionState.pendingSyncedMessageCount = undefined;
      sessionState.pendingExplicitPreviousResponseId = undefined;
    }
    return chunk;
  },
});

/**
 * Creates an `AiProvider` targeting the OpenAI Responses API (`/v1/responses`).
 */
export function createOpenAiResponsesProvider(config: OpenAiResponsesProviderConfig): AiProvider {
  return createAiProvider(openAiResponsesWireDriver, config);
}
