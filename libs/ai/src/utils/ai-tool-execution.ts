import { Injector, inject, runInInjectionContext } from '@angular/core';
import type { AnyAiToolDescriptor } from '../models/ai.types';
import { validateAiSchema } from '@angular-helpers/ai/utils';

type ToolExecutor = (args: never, client?: unknown) => unknown;

const validatedToolExecutors = new WeakSet<ToolExecutor>();

function resolveActiveInjector(injector?: Injector): Injector | undefined {
  if (injector) {
    return injector;
  }
  try {
    return inject(Injector);
  } catch {
    return undefined;
  }
}

/**
 * Marks a tool executor function as already enforcing `inputSchema` validation
 * (for example, an executor delegating to `AiToolRegistry.execute()`), avoiding
 * redundant double-validation when passed through multiple boundaries.
 */
export function markValidatedToolExecutor<T extends ToolExecutor>(executor: T): T {
  validatedToolExecutors.add(executor);
  return executor;
}

/**
 * Validates `args` against `descriptor.inputSchema` (when defined) via
 * `validateAiSchema()` and invokes `descriptor.execute(validatedArgs, client)`
 * inside the provided or current Angular DI injection context.
 *
 * Skips re-validating when `descriptor.execute` is already wrapped or marked as
 * validated to prevent duplicate validation or double Standard Schema transforms.
 */
export async function executeAiTool(
  descriptor: AnyAiToolDescriptor,
  args: unknown,
  client?: unknown,
  injector?: Injector,
): Promise<unknown> {
  const activeInjector = resolveActiveInjector(injector);
  const validatedArgs =
    descriptor.inputSchema && !validatedToolExecutors.has(descriptor.execute)
      ? await validateAiSchema(descriptor.inputSchema, args)
      : args;

  const invoke = () => descriptor.execute(validatedArgs as never, client);
  return activeInjector ? await runInInjectionContext(activeInjector, invoke) : await invoke();
}

/**
 * Returns a tool executor function that validates arguments through
 * `executeAiTool()` before invoking `descriptor.execute`.
 *
 * Returns `descriptor.execute` unchanged when it is already validated or when
 * `descriptor.inputSchema` is undefined and no explicit `injector` is provided.
 */
export function wrapValidatedToolExecutor(
  descriptor: AnyAiToolDescriptor,
  injector?: Injector,
): ToolExecutor {
  if (validatedToolExecutors.has(descriptor.execute) && !injector) {
    return descriptor.execute;
  }

  if (!descriptor.inputSchema && !injector) {
    return descriptor.execute;
  }

  const wrapped: ToolExecutor = (args: never, client?: unknown) =>
    executeAiTool(descriptor, args, client, injector);
  return markValidatedToolExecutor(wrapped);
}
