import {
  DestroyRef,
  type EnvironmentProviders,
  Injector,
  assertInInjectionContext,
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
} from '@angular/core';
import type {
  AiToolDescriptor,
  AnyAiToolDescriptor,
  ExposeSignalAsToolOptions,
} from '../models/ai.types';
import { AiToolRegistry } from '../services/ai-tool-registry.service';

/**
 * Provides a list of AI tools tied to the lifecycle of the associated `Injector`.
 * Registers tools in `AiToolRegistry` with the active injector and automatically
 * unregisters them when the injector is destroyed.
 */
export function provideAiTools(tools: readonly AnyAiToolDescriptor[]): EnvironmentProviders {
  if (tools.length === 0) {
    return makeEnvironmentProviders([]);
  }

  return makeEnvironmentProviders([
    provideEnvironmentInitializer(() => {
      const registry = inject(AiToolRegistry);
      const injector = inject(Injector);
      const destroyRef = inject(DestroyRef);

      for (const tool of tools) {
        registry.register(tool, injector);
      }

      destroyRef.onDestroy(() => {
        for (const tool of tools) {
          registry.unregister(tool.name);
        }
      });
    }),
  ]);
}

/**
 * Registers an AI tool scoped to the current injection context.
 * Auto-unregisters from `AiToolRegistry` on `DestroyRef.onDestroy()`.
 */
export function registerAiTool<
  const InputSchema extends object = object,
  const OutputSchema extends object = object,
>(tool: AiToolDescriptor<InputSchema, OutputSchema>): void {
  assertInInjectionContext(registerAiTool);

  const registry = inject(AiToolRegistry);
  const injector = inject(Injector);
  const destroyRef = inject(DestroyRef);

  const erased = tool as unknown as AnyAiToolDescriptor;
  registry.register(erased, injector);

  destroyRef.onDestroy(() => {
    registry.unregister(tool.name);
  });
}

/**
 * Exposes a readonly Angular `Signal<T>` as a zero-input snapshot AI tool
 * scoped to the current injection context.
 */
export function exposeSignalAsTool<T>(options: ExposeSignalAsToolOptions<T>): void {
  assertInInjectionContext(exposeSignalAsTool);

  registerAiTool({
    name: options.name,
    description: options.description,
    inputSchema: {
      type: 'object',
      properties: {},
    } as const,
    ...(options.outputSchema ? { outputSchema: options.outputSchema } : {}),
    execute: () => options.source(),
  });
}
