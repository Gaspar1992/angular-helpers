import {
  getFunctionCalls,
  getFunctionResponses,
  StreamingMode,
  type Event,
  type RunConfig,
} from '@google/adk';
import type { AiCitation, AiToolCall } from '@angular-helpers/ai';
import {
  AdkRequestValidationError,
  buildAdkUserContent,
  resolveMaxBodyBytes,
  sanitizeSessionId,
  validateAdkRequest,
} from './adk-request-validation';
import {
  ADK_SSE_DONE_FRAME,
  createAdkStreamTranslationState,
  formatSseDataFrame,
  getAdkCitationDedupKey,
  translateAdkEventToFrames,
} from './adk-sse-translator';
import type {
  AdkHandlerConfig,
  AdkRunnerLike,
  AdkSseToolResult,
  AdkSseUsage,
  AdkWebHandler,
} from './adk.types';

const DEFAULT_MAX_LLM_CALLS = 10;

function jsonErrorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function resolveMaxLlmCalls(configured: number | undefined): number {
  const value = configured ?? DEFAULT_MAX_LLM_CALLS;
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(
      `Invalid "maxLlmCalls": expected a positive integer, received ${String(value)}.`,
    );
  }
  return value;
}

function linkAbortController(source: AbortSignal | undefined): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  if (!source) {
    return { controller, cleanup: () => undefined };
  }
  if (source.aborted) {
    controller.abort(source.reason);
    return { controller, cleanup: () => undefined };
  }
  const onAbort = (): void => {
    controller.abort(source.reason);
  };
  source.addEventListener('abort', onAbort, { once: true });
  return {
    controller,
    cleanup: () => {
      source.removeEventListener('abort', onAbort);
    },
  };
}

function extractSubmittedFunctionResponses(
  newMessage: ReturnType<typeof buildAdkUserContent>,
): Array<{ readonly id: string; readonly name: string }> {
  const parts = newMessage?.parts;
  if (!Array.isArray(parts)) {
    return [];
  }
  const responses: Array<{ readonly id: string; readonly name: string }> = [];
  for (const part of parts) {
    if ('functionResponse' in part && part.functionResponse) {
      responses.push({
        id: typeof part.functionResponse.id === 'string' ? part.functionResponse.id : '',
        name: typeof part.functionResponse.name === 'string' ? part.functionResponse.name : '',
      });
    }
  }
  return responses;
}

function collectPendingFunctionCalls(session: unknown): Map<string, string> {
  const pending = new Map<string, string>();
  if (typeof session !== 'object' || session === null) {
    return pending;
  }
  const events = (session as { events?: unknown }).events;
  if (!Array.isArray(events)) {
    return pending;
  }

  for (const rawEvent of events) {
    if (typeof rawEvent !== 'object' || rawEvent === null) {
      continue;
    }
    const event = rawEvent as Event;
    if (event.author !== 'user') {
      for (const call of getFunctionCalls(event)) {
        if (
          typeof call.id === 'string' &&
          call.id.length > 0 &&
          typeof call.name === 'string' &&
          call.name.length > 0
        ) {
          pending.set(call.id, call.name);
        }
      }
    }
    for (const response of getFunctionResponses(event)) {
      if (typeof response.id === 'string' && response.id.length > 0) {
        pending.delete(response.id);
      }
    }
  }

  return pending;
}

async function verifyPendingFunctionCalls(
  runner: AdkRunnerLike,
  userId: string,
  sessionId: string,
  submittedResponses: readonly { readonly id: string; readonly name: string }[],
): Promise<Response | undefined> {
  const sessionService = runner.sessionService;
  const appName = runner.appName;
  if (
    !sessionService ||
    typeof sessionService.getSession !== 'function' ||
    typeof appName !== 'string' ||
    appName.length === 0
  ) {
    return jsonErrorResponse(
      409,
      'Cannot verify pending tool calls without a runner sessionService and appName.',
    );
  }

  const session = await sessionService.getSession({ appName, userId, sessionId });
  if (!session) {
    return jsonErrorResponse(409, 'No active ADK session found for pending tool result.');
  }

  const pendingCalls = collectPendingFunctionCalls(session);
  const seenIds = new Set<string>();
  for (const submitted of submittedResponses) {
    if (
      submitted.id.length === 0 ||
      submitted.name.length === 0 ||
      seenIds.has(submitted.id) ||
      pendingCalls.get(submitted.id) !== submitted.name
    ) {
      return jsonErrorResponse(
        409,
        `Tool result "${submitted.name}" (${submitted.id}) does not match an unanswered pending tool call in this session.`,
      );
    }
    seenIds.add(submitted.id);
  }

  return undefined;
}

async function ensureAdkSession(
  config: AdkHandlerConfig,
  runner: AdkRunnerLike,
  userId: string,
  sessionId: string,
  req: Request,
  stateDelta?: Record<string, unknown>,
): Promise<void> {
  if (config.ensureSession === false) {
    return;
  }
  if (typeof config.ensureSession === 'function') {
    await config.ensureSession({ runner, userId, sessionId, req, stateDelta });
    return;
  }

  const sessionService = runner.sessionService;
  const appName = runner.appName;
  if (
    !sessionService ||
    typeof sessionService.getSession !== 'function' ||
    typeof sessionService.createSession !== 'function' ||
    typeof appName !== 'string' ||
    appName.length === 0
  ) {
    return;
  }

  const existing = await sessionService.getSession({ appName, userId, sessionId });
  if (existing) {
    return;
  }

  try {
    await sessionService.createSession({ appName, userId, sessionId });
  } catch (error: unknown) {
    const raced = await sessionService.getSession({ appName, userId, sessionId });
    if (!raced) {
      throw error;
    }
  }
}

/**
 * Creates a standards-based Web Fetch handler `(req: Request) => Promise<Response>` backed by
 * a Google ADK `Runner`.
 *
 * - Stateful requests (with a `sessionId`) require a configured `resolveUserId` callback and
 *   dispatch to `runner.runAsync()` with `StreamingMode.SSE`. Unauthenticated stateful requests
 *   fail closed with HTTP 401.
 * - Stateless requests (without a `sessionId`, or with `stateless: true`) dispatch to `runner.runEphemeral()`.
 * - Translates ADK `Event` objects via `toStructuredEvents()` into SSE frames compatible with
 *   `httpProxyWireDriver` / `createAdkProxyProvider()`.
 * - Propagates `AbortSignal` on client disconnect and enforces server-side `userId` resolution
 *   and `maxLlmCalls` guardrails.
 */
export function createAdkWebHandler(config: AdkHandlerConfig): AdkWebHandler {
  const maxLlmCalls = resolveMaxLlmCalls(config.maxLlmCalls);
  const maxBodyBytes = resolveMaxBodyBytes(config.maxBodyBytes);
  const hasResolveUserId = typeof config.resolveUserId === 'function';

  return async (req: Request): Promise<Response> => {
    let payload;
    try {
      payload = await validateAdkRequest(req, {
        maxBodyBytes,
        maxMessages: config.maxMessages,
        maxMessageLength: config.maxMessageLength,
        maxPartsPerMessage: config.maxPartsPerMessage,
        maxMediaPartBytes: config.maxMediaPartBytes,
        maxTotalMediaBytes: config.maxTotalMediaBytes,
        allowedImageMimeTypes: config.allowedImageMimeTypes,
        allowedAudioMimeTypes: config.allowedAudioMimeTypes,
        allowedStateDeltaKeys:
          config.allowedStateDeltaKeys ?? (config.resolveStateDelta ? undefined : []),
        maxStateDeltaKeys: config.maxStateDeltaKeys,
        maxStateDeltaDepth: config.maxStateDeltaDepth,
        maxStateDeltaBytes: config.maxStateDeltaBytes,
        allowedClientToolNames: config.allowedClientToolNames,
      });
    } catch (error: unknown) {
      if (error instanceof AdkRequestValidationError) {
        return jsonErrorResponse(error.status, error.message);
      }
      return jsonErrorResponse(400, 'Invalid request payload.');
    }

    const userId = config.resolveUserId ? await config.resolveUserId(req) : 'anonymous';
    if (typeof userId !== 'string' || userId.trim().length === 0) {
      return jsonErrorResponse(401, 'Unauthorized: unable to resolve user identity.');
    }

    let resolvedSessionId: string | undefined;
    try {
      const rawSession = config.resolveSessionId
        ? await config.resolveSessionId(req, payload)
        : payload.sessionId;
      resolvedSessionId = sanitizeSessionId(rawSession);
    } catch (error: unknown) {
      if (error instanceof AdkRequestValidationError) {
        return jsonErrorResponse(error.status, error.message);
      }
      return jsonErrorResponse(400, 'Invalid session identifier.');
    }

    const useStateless =
      payload.stateless ||
      (config.defaultMode === 'stateless' && resolvedSessionId === undefined) ||
      resolvedSessionId === undefined;

    if (
      useStateless &&
      payload.messages.some((msg) => msg.role === 'tool' || msg.toolResult !== undefined)
    ) {
      return jsonErrorResponse(400, 'Tool results are not supported in stateless mode.');
    }

    if (!useStateless && resolvedSessionId !== undefined && !hasResolveUserId) {
      return jsonErrorResponse(
        401,
        'Unauthorized: stateful ADK sessions require a configured resolveUserId.',
      );
    }

    let resolvedStateDelta: Record<string, unknown> | undefined;
    if (config.resolveStateDelta) {
      try {
        const rawResolved = await config.resolveStateDelta(req, payload);
        if (rawResolved !== undefined) {
          if (
            typeof rawResolved !== 'object' ||
            rawResolved === null ||
            Array.isArray(rawResolved)
          ) {
            throw new TypeError('"resolveStateDelta" must return a plain object or undefined.');
          }
          resolvedStateDelta = Object.keys(rawResolved).length > 0 ? rawResolved : undefined;
        }
      } catch (error: unknown) {
        if (error instanceof AdkRequestValidationError) {
          return jsonErrorResponse(error.status, error.message);
        }
        config.onError?.(error, req);
        return jsonErrorResponse(500, 'ADK state resolution failed.');
      }
    } else if (config.allowedStateDeltaKeys) {
      resolvedStateDelta = payload.stateDelta;
    }

    const runner = typeof config.runner === 'function' ? await config.runner(req) : config.runner;

    const runConfig: RunConfig = {
      ...config.runConfig,
      streamingMode: payload.stream ? StreamingMode.SSE : StreamingMode.NONE,
      maxLlmCalls,
    };

    const newMessage = buildAdkUserContent(payload.messages, useStateless);

    if (!useStateless && resolvedSessionId !== undefined) {
      const submittedResponses = extractSubmittedFunctionResponses(newMessage);
      if (submittedResponses.length > 0) {
        try {
          const verificationError = await verifyPendingFunctionCalls(
            runner,
            userId,
            resolvedSessionId,
            submittedResponses,
          );
          if (verificationError) {
            return verificationError;
          }
        } catch (error: unknown) {
          config.onError?.(error, req);
          return jsonErrorResponse(500, 'ADK session verification failed.');
        }
      } else {
        try {
          await ensureAdkSession(
            config,
            runner,
            userId,
            resolvedSessionId,
            req,
            resolvedStateDelta,
          );
        } catch (error: unknown) {
          config.onError?.(error, req);
          return jsonErrorResponse(500, 'ADK session initialization failed.');
        }
      }
    }

    const { controller, cleanup } = linkAbortController(req.signal);

    const createEventStream = (): AsyncGenerator<Event, void, undefined> => {
      if (useStateless || resolvedSessionId === undefined) {
        return runner.runEphemeral({
          userId,
          newMessage,
          ...(resolvedStateDelta ? { stateDelta: resolvedStateDelta } : {}),
          runConfig,
        });
      }
      return runner.runAsync({
        userId,
        sessionId: resolvedSessionId,
        newMessage,
        ...(resolvedStateDelta ? { stateDelta: resolvedStateDelta } : {}),
        runConfig,
        abortSignal: controller.signal,
      });
    };

    if (!payload.stream) {
      const iterator = createEventStream();
      const translationState = createAdkStreamTranslationState();
      let text = '';
      let thought = '';
      const citations: AiCitation[] = [];
      const seenCitationKeys = new Set<string>();
      const toolCalls: AiToolCall[] = [];
      const toolResults: AdkSseToolResult[] = [];
      let usage: AdkSseUsage | undefined;
      let streamError: { readonly message: string } | undefined;

      try {
        for await (const event of iterator) {
          if (controller.signal.aborted) {
            await iterator.return?.();
            return new Response(null, { status: 499 });
          }
          const frames = translateAdkEventToFrames(event, config, translationState);
          for (const frame of frames) {
            if (frame.error) {
              streamError = frame.error;
              break;
            }
            if (frame.text) {
              text += frame.text;
            }
            if (frame.thought) {
              thought += frame.thought;
            }
            if (frame.citations && frame.citations.length > 0) {
              for (const citation of frame.citations) {
                const key = getAdkCitationDedupKey(citation);
                if (key.length > 0 && seenCitationKeys.has(key)) {
                  continue;
                }
                if (key.length > 0) {
                  seenCitationKeys.add(key);
                }
                citations.push(citation);
              }
            }
            if (frame.toolCalls && frame.toolCalls.length > 0) {
              toolCalls.push(...frame.toolCalls);
            }
            if (frame.toolResult) {
              toolResults.push(frame.toolResult);
            }
            if (frame.usage) {
              usage = frame.usage;
            }
          }
          if (streamError) {
            await iterator.return?.();
            break;
          }
        }
      } catch (error: unknown) {
        config.onError?.(error, req);
        return jsonErrorResponse(500, 'ADK agent execution failed.');
      } finally {
        cleanup();
      }

      if (streamError) {
        return jsonErrorResponse(502, streamError.message);
      }

      return new Response(
        JSON.stringify({
          text,
          ...(thought.length > 0 ? { thought } : {}),
          ...(citations.length > 0 ? { citations } : {}),
          ...(toolCalls.length > 0 ? { toolCalls } : {}),
          ...(toolResults.length > 0 ? { toolResults } : {}),
          ...(usage ? { usage } : {}),
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        },
      );
    }

    const encoder = new TextEncoder();
    const translationState = createAdkStreamTranslationState();
    let activeIterator: AsyncGenerator<Event, void, undefined> | undefined;
    let finished = false;

    const finishStream = (streamController: ReadableStreamDefaultController<Uint8Array>): void => {
      if (finished) {
        return;
      }
      finished = true;
      cleanup();
      try {
        streamController.close();
      } catch {
        // Stream already closed or cancelled by consumer.
      }
    };

    const stream = new ReadableStream<Uint8Array>({
      async pull(streamController) {
        if (finished) {
          return;
        }
        try {
          if (controller.signal.aborted) {
            await activeIterator?.return?.();
            finishStream(streamController);
            return;
          }

          activeIterator ??= createEventStream();

          while (!finished) {
            if (controller.signal.aborted) {
              await activeIterator.return?.();
              finishStream(streamController);
              return;
            }

            const result = await activeIterator.next();
            if (result.done) {
              if (!controller.signal.aborted) {
                streamController.enqueue(encoder.encode(ADK_SSE_DONE_FRAME));
              }
              finishStream(streamController);
              return;
            }

            if (controller.signal.aborted) {
              await activeIterator.return?.();
              finishStream(streamController);
              return;
            }

            const frames = translateAdkEventToFrames(result.value, config, translationState);
            let enqueued = 0;
            for (const frame of frames) {
              if (controller.signal.aborted) {
                await activeIterator.return?.();
                finishStream(streamController);
                return;
              }
              streamController.enqueue(encoder.encode(formatSseDataFrame(frame)));
              enqueued += 1;
            }

            if (enqueued > 0) {
              return;
            }
          }
        } catch (error: unknown) {
          if (!controller.signal.aborted) {
            config.onError?.(error, req);
            try {
              streamController.enqueue(
                encoder.encode(
                  formatSseDataFrame({ error: { message: 'ADK agent execution failed.' } }),
                ),
              );
              streamController.enqueue(encoder.encode(ADK_SSE_DONE_FRAME));
            } catch {
              // Stream already closed or cancelled by consumer.
            }
          }
          finishStream(streamController);
        }
      },
      async cancel() {
        finished = true;
        controller.abort();
        cleanup();
        try {
          await activeIterator?.return?.();
        } catch {
          // Ignore generator cleanup errors on disconnect.
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  };
}
