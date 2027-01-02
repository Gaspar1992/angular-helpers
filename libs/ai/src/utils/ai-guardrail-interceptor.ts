import type { AiInterceptorFn, AiInterceptorRequest } from '../models/ai.types';
import {
  extractInterceptorInputText,
  isAsyncIterableValue,
  isStreamingAiOperation,
  isThenableValue,
} from './ai-interceptor-helpers';

/** Phase during which a guardrail rejected an AI turn. */
export type AiGuardrailPhase = 'input' | 'output';

/**
 * Error thrown by `createAiGuardrailInterceptor()` when a prompt or model output
 * violates a configured guardrail rule.
 *
 * Always carries a clear, plain-text `message` suitable for rendering in WCAG 2.2
 * compliant alert regions (`role="alert"`).
 */
export class AiGuardrailError extends Error {
  readonly phase: AiGuardrailPhase;
  readonly code: string;
  readonly reason: string;

  constructor(phase: AiGuardrailPhase, code: string, reason: string) {
    super(reason);
    this.name = 'AiGuardrailError';
    this.phase = phase;
    this.code = code;
    this.reason = reason;
  }
}

/** Result returned by custom input or output guardrail validators. */
export type AiGuardrailDecision =
  | boolean
  | void
  | {
      readonly allowed: boolean;
      readonly reason?: string;
      readonly code?: string;
    };

/** Context passed to `AiGuardrailInterceptorOptions.validateInput`. */
export interface AiGuardrailInputContext {
  readonly request: AiInterceptorRequest;
  readonly text: string;
}

/** Context passed to `AiGuardrailInterceptorOptions.validateOutput`. */
export interface AiGuardrailOutputContext {
  readonly request: AiInterceptorRequest;
  readonly text: string;
  readonly output: unknown;
}

/** Event emitted to `AiGuardrailInterceptorOptions.onBlocked` when a guardrail blocks a turn. */
export interface AiGuardrailBlockedEvent {
  readonly phase: AiGuardrailPhase;
  readonly code: string;
  readonly reason: string;
  readonly request: AiInterceptorRequest;
}

/** Options for `createAiGuardrailInterceptor()`. */
export interface AiGuardrailInterceptorOptions {
  /** Disallowed substrings (case-insensitive) or regular expressions checked against prompt input. */
  readonly blockedInputPatterns?: readonly (string | RegExp)[];
  /** Disallowed substrings (case-insensitive) or regular expressions checked against model output. */
  readonly blockedOutputPatterns?: readonly (string | RegExp)[];
  /** Maximum permitted character length of extracted prompt input text. */
  readonly maxInputLength?: number;
  /** Custom synchronous or async validator executed before forwarding the request. */
  readonly validateInput?: (
    context: AiGuardrailInputContext,
  ) => AiGuardrailDecision | Promise<AiGuardrailDecision>;
  /** Custom synchronous or async validator executed against unary or streaming model output. */
  readonly validateOutput?: (
    context: AiGuardrailOutputContext,
  ) => AiGuardrailDecision | Promise<AiGuardrailDecision>;
  /** Observer callback invoked whenever an input or output guardrail blocks a turn. */
  readonly onBlocked?: (event: AiGuardrailBlockedEvent) => void;
}

function matchesPattern(text: string, pattern: string | RegExp): boolean {
  if (typeof pattern === 'string') {
    return pattern.length > 0 && text.toLowerCase().includes(pattern.toLowerCase());
  }
  if (pattern.global || pattern.sticky) {
    pattern.lastIndex = 0;
  }
  return pattern.test(text);
}

function findBlockedPattern(
  text: string,
  patterns: readonly (string | RegExp)[] | undefined,
): string | RegExp | undefined {
  if (!patterns || patterns.length === 0) {
    return undefined;
  }
  for (const pattern of patterns) {
    if (matchesPattern(text, pattern)) {
      return pattern;
    }
  }
  return undefined;
}

function normalizeDecision(
  decision: AiGuardrailDecision,
  phase: AiGuardrailPhase,
): { readonly allowed: boolean; readonly code: string; readonly reason: string } {
  if (decision === undefined || decision === true) {
    return { allowed: true, code: '', reason: '' };
  }
  if (decision === false) {
    return {
      allowed: false,
      code: phase === 'input' ? 'input-validation-failed' : 'output-validation-failed',
      reason:
        phase === 'input'
          ? 'Your request was blocked by a safety guardrail.'
          : 'The model response was blocked by a safety guardrail.',
    };
  }
  if (decision.allowed) {
    return { allowed: true, code: '', reason: '' };
  }
  return {
    allowed: false,
    code:
      decision.code ?? (phase === 'input' ? 'input-validation-failed' : 'output-validation-failed'),
    reason:
      decision.reason ??
      (phase === 'input'
        ? 'Your request was blocked by a safety guardrail.'
        : 'The model response was blocked by a safety guardrail.'),
  };
}

function extractOutputText(output: unknown): string {
  if (typeof output === 'string') {
    return output;
  }
  if (output !== null && typeof output === 'object') {
    const textField = (output as Record<string, unknown>)['text'];
    if (typeof textField === 'string') {
      return textField;
    }
    try {
      return JSON.stringify(output);
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Creates a tree-shakable functional `AiInterceptorFn` that enforces input and output
 * guardrails across unary and streaming AI operations, throwing plain-text `AiGuardrailError`
 * instances suitable for accessible UI error alerts.
 */
export function createAiGuardrailInterceptor(
  options: AiGuardrailInterceptorOptions,
): AiInterceptorFn {
  const rejectWithGuardrail = (
    phase: AiGuardrailPhase,
    code: string,
    reason: string,
    request: AiInterceptorRequest,
  ): never => {
    options.onBlocked?.({ phase, code, reason, request });
    throw new AiGuardrailError(phase, code, reason);
  };

  const checkInput = async (request: AiInterceptorRequest): Promise<void> => {
    const text = extractInterceptorInputText(request.input);

    if (options.maxInputLength !== undefined && text.length > options.maxInputLength) {
      rejectWithGuardrail(
        'input',
        'max-input-length',
        `Your request exceeds the maximum allowed length of ${options.maxInputLength} characters.`,
        request,
      );
    }

    if (findBlockedPattern(text, options.blockedInputPatterns) !== undefined) {
      rejectWithGuardrail(
        'input',
        'blocked-input-pattern',
        'Your request contains disallowed content and was blocked by a safety guardrail.',
        request,
      );
    }

    if (options.validateInput) {
      const decision = await options.validateInput({ request, text });
      const normalized = normalizeDecision(decision, 'input');
      if (!normalized.allowed) {
        rejectWithGuardrail('input', normalized.code, normalized.reason, request);
      }
    }
  };

  const checkOutput = async (
    request: AiInterceptorRequest,
    text: string,
    output: unknown,
  ): Promise<void> => {
    if (findBlockedPattern(text, options.blockedOutputPatterns) !== undefined) {
      rejectWithGuardrail(
        'output',
        'blocked-output-pattern',
        'The model response contained disallowed content and was blocked by a safety guardrail.',
        request,
      );
    }

    if (options.validateOutput) {
      const decision = await options.validateOutput({ request, text, output });
      const normalized = normalizeDecision(decision, 'output');
      if (!normalized.allowed) {
        rejectWithGuardrail('output', normalized.code, normalized.reason, request);
      }
    }
  };

  const hasOutputGuard =
    (options.blockedOutputPatterns !== undefined && options.blockedOutputPatterns.length > 0) ||
    options.validateOutput !== undefined;

  return (request, next) => {
    if (!isStreamingAiOperation(request.operation)) {
      return (async (): Promise<unknown> => {
        await checkInput(request);
        const result = await Promise.resolve(next(request));
        if (hasOutputGuard) {
          await checkOutput(request, extractOutputText(result), result);
        }
        return result;
      })();
    }

    return {
      async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
        await checkInput(request);

        const raw = next(request);
        const resolved = isThenableValue(raw) ? await raw : raw;

        if (!isAsyncIterableValue(resolved)) {
          if (resolved !== undefined) {
            if (hasOutputGuard) {
              await checkOutput(request, extractOutputText(resolved), resolved);
            }
            yield resolved;
          }
          return;
        }

        const iterator = resolved[Symbol.asyncIterator]();
        let accumulatedText = '';
        try {
          while (true) {
            const step = await iterator.next();
            if (step.done) {
              return;
            }
            if (hasOutputGuard) {
              const chunkText = extractOutputText(step.value);
              accumulatedText =
                typeof step.value === 'string' ? accumulatedText + chunkText : chunkText;
              await checkOutput(request, accumulatedText, step.value);
            }
            yield step.value;
          }
        } finally {
          if (typeof iterator.return === 'function') {
            await iterator.return();
          }
        }
      },
    };
  };
}
