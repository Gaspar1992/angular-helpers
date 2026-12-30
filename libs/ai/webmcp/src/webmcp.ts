import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  EnvironmentInjector,
  type EnvironmentProviders,
  Injector,
  PLATFORM_ID,
  type WebMcpToolDescriptor,
  assertInInjectionContext,
  computed,
  createEnvironmentInjector,
  declareExperimentalWebMcpTool,
  effect,
  inject,
  makeEnvironmentProviders,
  provideEnvironmentInitializer,
  provideExperimentalWebMcpTools,
  signal,
  untracked,
} from '@angular/core';
import {
  AiToolRegistry,
  resolveJsonSchemaConstraint,
  wrapValidatedToolExecutor,
  type AiFeature,
  type AiSchema,
  type AiToolDescriptor,
  type AnyAiToolDescriptor,
  type ExposeSignalAsToolOptions,
  provideAiTools as coreProvideAiTools,
  registerAiTool as coreRegisterAiTool,
} from '@angular-helpers/ai';
import type { WebMcpSupportHandle } from './webmcp.types';

interface BridgedToolEntry {
  readonly descriptor: AnyAiToolDescriptor;
  readonly injector: EnvironmentInjector;
  readonly cleanup: unknown;
  released: boolean;
}

const nativelyDeclaredByRegistry = new WeakMap<AiToolRegistry, WeakSet<AnyAiToolDescriptor>>();

function getNativelyDeclaredSet(registry: AiToolRegistry): WeakSet<AnyAiToolDescriptor> {
  let set = nativelyDeclaredByRegistry.get(registry);
  if (!set) {
    set = new WeakSet<AnyAiToolDescriptor>();
    nativelyDeclaredByRegistry.set(registry, set);
  }
  return set;
}

function releaseBridgedTool(entry: BridgedToolEntry): void {
  if (entry.released) {
    return;
  }
  entry.released = true;
  entry.injector.destroy();
  if (typeof entry.cleanup === 'function') {
    entry.cleanup();
  }
}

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

function toWebMcpToolDescriptor(
  tool: AnyAiToolDescriptor,
  executor?: (args: never, client?: unknown) => unknown,
): WebMcpToolDescriptor {
  return {
    name: tool.name,
    description: tool.description,
    ...(tool.inputSchema ? { inputSchema: resolveJsonSchemaConstraint(tool.inputSchema) } : {}),
    ...(tool.outputSchema ? { outputSchema: resolveJsonSchemaConstraint(tool.outputSchema) } : {}),
    execute: (executor ?? wrapValidatedToolExecutor(tool)) as WebMcpToolDescriptor['execute'],
  };
}

/**
 * Enables bridging registered `AiToolRegistry` tools to Angular 22's experimental
 * WebMCP runtime (`declareExperimentalWebMcpTool`) on browser platforms.
 * Reactively syncs additions, replacements, and removals regardless of feature order
 * or registration timing, including tools registered via core `@angular-helpers/ai`
 * (`provideAiTools`, `registerAiTool`, `exposeSignalAsTool`).
 * Safe no-op during SSR or in browsers without WebMCP support.
 */
export function withWebMcpBridge(): AiFeature {
  return {
    kind: 'webmcp',
    providers: [
      provideEnvironmentInitializer(() => {
        const platformId = inject(PLATFORM_ID);
        if (!hasNativeWebMcp(platformId)) {
          return;
        }

        const registry = inject(AiToolRegistry);
        const environmentInjector = inject(EnvironmentInjector);
        const destroyRef = inject(DestroyRef);
        const bridgedTools = new Map<string, BridgedToolEntry>();

        const effectRef = effect(
          () => {
            const tools = registry.tools();
            untracked(() => {
              const activeTools = new Map<string, AnyAiToolDescriptor>();
              for (const tool of tools) {
                activeTools.set(tool.name, tool);
              }

              for (const [name, entry] of bridgedTools) {
                if (activeTools.get(name) !== entry.descriptor) {
                  bridgedTools.delete(name);
                  releaseBridgedTool(entry);
                }
              }

              const nativelyDeclared = nativelyDeclaredByRegistry.get(registry);
              for (const tool of tools) {
                if (bridgedTools.has(tool.name) || nativelyDeclared?.has(tool)) {
                  continue;
                }
                const toolInjector = createEnvironmentInjector([], environmentInjector);
                const cleanup: unknown = declareExperimentalWebMcpTool(
                  toWebMcpToolDescriptor(tool, (args, client) =>
                    registry.execute(tool.name, args, client),
                  ),
                  toolInjector,
                );
                bridgedTools.set(tool.name, {
                  descriptor: tool,
                  injector: toolInjector,
                  cleanup,
                  released: false,
                });
              }
            });
          },
          { injector: environmentInjector },
        );

        destroyRef.onDestroy(() => {
          effectRef.destroy();
          for (const entry of bridgedTools.values()) {
            releaseBridgedTool(entry);
          }
          bridgedTools.clear();
        });
      }),
    ],
  };
}

/**
 * Provides a list of AI tools tied to the lifecycle of the associated `Injector`.
 * Delegates `AiToolRegistry` registration and cleanup to `@angular-helpers/ai` and
 * exposes them via Angular 22's `provideExperimentalWebMcpTools()` when WebMCP is
 * available in the browser (preventing duplicate declarations when `withWebMcpBridge()` is active).
 */
export function provideAiTools(tools: readonly AnyAiToolDescriptor[]): EnvironmentProviders {
  if (tools.length === 0) {
    return makeEnvironmentProviders([]);
  }

  const webMcpDescriptors = tools.map((tool) => toWebMcpToolDescriptor(tool));

  return makeEnvironmentProviders([
    provideEnvironmentInitializer(() => {
      const platformId = inject(PLATFORM_ID);
      if (!hasNativeWebMcp(platformId)) {
        return;
      }

      const registry = inject(AiToolRegistry);
      const destroyRef = inject(DestroyRef);
      const nativelyDeclared = getNativelyDeclaredSet(registry);

      for (const tool of tools) {
        nativelyDeclared.add(tool);
      }

      destroyRef.onDestroy(() => {
        for (const tool of tools) {
          nativelyDeclared.delete(tool);
        }
      });
    }),
    coreProvideAiTools(tools),
    provideExperimentalWebMcpTools(webMcpDescriptors),
  ]);
}

/**
 * Registers an AI tool scoped to the current injection context.
 * Delegates `AiToolRegistry` registration and `DestroyRef` cleanup to `@angular-helpers/ai`
 * and registers with Angular 22's `declareExperimentalWebMcpTool()` on WebMCP-capable browsers
 * (preventing duplicate declarations when `withWebMcpBridge()` is active).
 */
export function registerAiTool<
  const InputSchema extends AiSchema = object,
  const OutputSchema extends AiSchema = object,
>(tool: AiToolDescriptor<InputSchema, OutputSchema>): void {
  assertInInjectionContext(registerAiTool);

  const platformId = inject(PLATFORM_ID);
  const native = hasNativeWebMcp(platformId);

  if (native) {
    const registry = inject(AiToolRegistry);
    const injector = inject(Injector);
    const destroyRef = inject(DestroyRef);
    const erased = tool as unknown as AnyAiToolDescriptor;
    const nativelyDeclared = getNativelyDeclaredSet(registry);

    nativelyDeclared.add(erased);
    coreRegisterAiTool(tool);
    void declareExperimentalWebMcpTool(toWebMcpToolDescriptor(erased), injector);

    destroyRef.onDestroy(() => {
      nativelyDeclared.delete(erased);
    });
    return;
  }

  coreRegisterAiTool(tool);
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
