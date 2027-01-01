import { StreamingMode, type Event, type RunConfig } from '@google/adk';
import type { AiToolCall } from '@angular-helpers/ai';
import {
  AdkRequestValidationError,
  buildAdkUserContent,
  sanitizeSessionId,
  validateAdkRequest,
} from './adk-request-validation';
import {
  ADK_SSE_DONE_FRAME,
  createAdkStreamTranslationState,
  formatSseDataFrame,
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
  const hasResolveUserId = typeof config.resolveUserId === 'function';

  return async (req: Request): Promise<Response> => {
    let payload;
    try {
      payload = await validateAdkRequest(req, {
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
      try {
        await ensureAdkSession(config, runner, userId, resolvedSessionId, req, resolvedStateDelta);
      } catch (error: unknown) {
        config.onError?.(error, req);
        return jsonErrorResponse(500, 'ADK session initialization failed.');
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
    let activeIterator: AsyncGenerator<Event, void, undefined> | undefined;

    const stream = new ReadableStream<Uint8Array>({
      async start(streamController) {
        const translationState = createAdkStreamTranslationState();
        try {
          activeIterator = createEventStream();
          for await (const event of activeIterator) {
            if (controller.signal.aborted) {
              await activeIterator.return?.();
              break;
            }
            const frames = translateAdkEventToFrames(event, config, translationState);
            for (const frame of frames) {
              if (controller.signal.aborted) {
                break;
              }
              streamController.enqueue(encoder.encode(formatSseDataFrame(frame)));
            }
          }
          if (!controller.signal.aborted) {
            streamController.enqueue(encoder.encode(ADK_SSE_DONE_FRAME));
          }
          streamController.close();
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
              streamController.close();
            } catch {
              // Stream already closed or cancelled by consumer.
            }
          }
        } finally {
          cleanup();
        }
      },
      async cancel() {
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
