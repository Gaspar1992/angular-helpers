import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  type EnvironmentProviders,
  InjectionToken,
  Injector,
  PLATFORM_ID,
  type WebMcpToolDescriptor,
  assertInInjectionContext,
  computed,
  declareExperimentalWebMcpTool,
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
  signal,
} from '@angular/core';
import {
  AiToolRegistry,
  type AiFeature,
  type AiToolDescriptor,
  type AnyAiToolDescriptor,
  type ExposeSignalAsToolOptions,
  provideAiTools as coreProvideAiTools,
  registerAiTool as coreRegisterAiTool,
} from '@angular-helpers/ai';
import type { WebMcpSupportHandle } from './webmcp.types';

const WEBMCP_BRIDGE_ACTIVE = new InjectionToken<boolean>('WEBMCP_BRIDGE_ACTIVE');

function hasNativeWebMcp(platformId: object): boolean {
  if (!isPlatformBrowser(platformId)) {
    return false;
  }

  const g = globalThis as unknown as {
    document?: { modelContext?: unknown };
    window?: { toolManager?: unknown };
    navigator?: { modelContext?: unknown };
  };

  return Boolean(g.document?.modelContext ?? g.window?.toolManager ?? g.navigator?.modelContext);
}

function toWebMcpToolDescriptor(tool: AnyAiToolDescriptor): WebMcpToolDescriptor {
  return {
    name: tool.name,
    description: tool.description,
    ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
    ...(tool.outputSchema ? { outputSchema: tool.outputSchema } : {}),
    execute: tool.execute as WebMcpToolDescriptor['execute'],
  };
}

/**
 * Enables bridging registered `AiToolRegistry` tools to Angular 22's experimental
 * WebMCP runtime (`declareExperimentalWebMcpTool`) on browser platforms.
 * Automatically bridges both pre-registered tools and tools registered later via
 * `@angular-helpers/ai` (`provideAiTools`, `registerAiTool`, `exposeSignalAsTool`).
 * Safe no-op during SSR or in browsers without WebMCP support.
 */
export function withWebMcpBridge(): AiFeature {
  return {
    kind: 'webmcp',
    providers: [
      { provide: WEBMCP_BRIDGE_ACTIVE, useValue: true },
      provideEnvironmentInitializer(() => {
        const platformId = inject(PLATFORM_ID);
        if (!hasNativeWebMcp(platformId)) {
          return;
        }
        const registry = inject(AiToolRegistry);
        const bridgeInjector = inject(Injector);
        const destroyRef = inject(DestroyRef);

        const unsubscribe = registry.onRegister((tool, toolInjector) => {
          void declareExperimentalWebMcpTool(
            toWebMcpToolDescriptor(tool),
            toolInjector ?? bridgeInjector,
          );
        });

        destroyRef.onDestroy(unsubscribe);
      }),
    ],
  };
}

/**
 * Provides a list of AI tools tied to the lifecycle of the associated `Injector`.
 * Delegates `AiToolRegistry` registration and cleanup to `@angular-helpers/ai` and
 * exposes them via Angular 22's `declareExperimentalWebMcpTool()` when WebMCP is
 * available in the browser (skipping duplicate declarations when `withWebMcpBridge()` is active).
 */
export function provideAiTools(tools: readonly AnyAiToolDescriptor[]): EnvironmentProviders {
  if (tools.length === 0) {
    return makeEnvironmentProviders([]);
  }

  return makeEnvironmentProviders([
    coreProvideAiTools(tools),
    provideEnvironmentInitializer(() => {
      if (inject(WEBMCP_BRIDGE_ACTIVE, { optional: true })) {
        return;
      }

      const platformId = inject(PLATFORM_ID);
      if (!hasNativeWebMcp(platformId)) {
        return;
      }

      const injector = inject(Injector);
      for (const tool of tools) {
        void declareExperimentalWebMcpTool(toWebMcpToolDescriptor(tool), injector);
      }
    }),
  ]);
}

/**
 * Registers an AI tool scoped to the current injection context.
 * Delegates `AiToolRegistry` registration and `DestroyRef` cleanup to `@angular-helpers/ai`
 * and registers with Angular 22's `declareExperimentalWebMcpTool()` on WebMCP-capable browsers
 * (skipping duplicate declarations when `withWebMcpBridge()` is active).
 */
export function registerAiTool<
  const InputSchema extends object = object,
  const OutputSchema extends object = object,
>(tool: AiToolDescriptor<InputSchema, OutputSchema>): void {
  assertInInjectionContext(registerAiTool);

  coreRegisterAiTool(tool);

  if (inject(WEBMCP_BRIDGE_ACTIVE, { optional: true })) {
    return;
  }

  const platformId = inject(PLATFORM_ID);
  if (hasNativeWebMcp(platformId)) {
    const injector = inject(Injector);
    const erased = tool as unknown as AnyAiToolDescriptor;
    void declareExperimentalWebMcpTool(toWebMcpToolDescriptor(erased), injector);
  }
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

/**
 * SSR-safe runtime capability probe for browser WebMCP support and
 * reactive list of currently registered tool names.
 */
export function injectWebMcpSupport(): WebMcpSupportHandle {
  assertInInjectionContext(injectWebMcpSupport);

  const platformId = inject(PLATFORM_ID);
  const registry = inject(AiToolRegistry, { optional: true });
  const isSupported = signal(hasNativeWebMcp(platformId));
  const registeredTools = computed<readonly string[]>(
    () => registry?.tools().map((tool) => tool.name) ?? [],
  );

  return {
    isSupported: isSupported.asReadonly(),
    registeredTools,
  };
}
