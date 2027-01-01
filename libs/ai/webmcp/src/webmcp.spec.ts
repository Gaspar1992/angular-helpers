import {
  EnvironmentInjector,
  PLATFORM_ID,
  createEnvironmentInjector,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  AiSchemaValidationError,
  AiToolRegistry,
  defineAiTool,
  exposeSignalAsTool as coreExposeSignalAsTool,
  provideAi,
  provideAiTools as coreProvideAiTools,
  registerAiTool as coreRegisterAiTool,
  withToolRegistry,
} from '@angular-helpers/ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  exposeSignalAsTool,
  injectWebMcpSupport,
  provideAiTools,
  registerAiTool,
  withWebMcpBridge,
} from './webmcp';

function setModelContext(value: unknown): void {
  Object.defineProperty(document, 'modelContext', {
    value,
    configurable: true,
    writable: true,
  });
}

function getAbortSignal(registerTool: ReturnType<typeof vi.fn>, callIndex: number): AbortSignal {
  const options = registerTool.mock.calls[callIndex]?.[1] as { signal?: AbortSignal } | undefined;
  expect(options?.signal).toBeInstanceOf(AbortSignal);
  return options!.signal!;
}

describe('@angular-helpers/ai/webmcp', () => {
  afterEach(() => {
    setModelContext(undefined);
  });

  it('reports unsupported on SSR and skips native WebMCP registration', () => {
    setModelContext({ registerTool: vi.fn(), unregisterTool: vi.fn() });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(withToolRegistry(), withWebMcpBridge()),
      ],
    });

    const support = TestBed.runInInjectionContext(() => injectWebMcpSupport());
    expect(support.isSupported()).toBe(false);
    expect(support.registeredTools()).toEqual([]);
  });

  it('registers and auto-unregisters tools via registerAiTool and exposeSignalAsTool', async () => {
    setModelContext({ registerTool: vi.fn(), unregisterTool: vi.fn() });

    TestBed.configureTestingModule({
      providers: [provideAi(withToolRegistry(), withWebMcpBridge())],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const cartSummary = signal({ items: 2, total: 99 });

    const support = TestBed.runInInjectionContext(() => {
      registerAiTool(
        defineAiTool({
          name: 'add_item',
          description: 'Adds an item to the cart',
          inputSchema: {
            type: 'object',
            properties: { sku: { type: 'string' } },
            required: ['sku'],
          } as const,
          execute: ({ sku }) => ({ added: sku }),
        }),
      );

      exposeSignalAsTool({
        name: 'get_cart_summary',
        description: 'Returns the current cart summary',
        source: cartSummary,
      });

      return injectWebMcpSupport();
    });

    expect(support.isSupported()).toBe(true);
    expect(support.registeredTools()).toEqual(['add_item', 'get_cart_summary']);
    await expect(registry.execute('add_item', { sku: 'ABC' })).resolves.toEqual({ added: 'ABC' });
    await expect(registry.execute('get_cart_summary', {})).resolves.toEqual({
      items: 2,
      total: 99,
    });

    TestBed.resetTestingModule();
    expect(registry.has('add_item')).toBe(false);
    expect(registry.has('get_cart_summary')).toBe(false);
  });

  it('registers tools via provideAiTools and cleans up on injector destroy', async () => {
    const tool = defineAiTool({
      name: 'ping',
      description: 'Responds with pong',
      outputSchema: { type: 'string' } as const,
      execute: () => 'pong',
    });

    TestBed.configureTestingModule({
      providers: [provideAiTools([tool])],
    });

    const registry = TestBed.inject(AiToolRegistry);
    expect(registry.has('ping')).toBe(true);
    await expect(registry.execute('ping', {})).resolves.toBe('pong');

    TestBed.resetTestingModule();
    expect(registry.has('ping')).toBe(false);
  });

  it('bridges pre-registered tools on WebMCP browsers and handles empty/unsupported cases cleanly', () => {
    // Unsupported browser (no document.modelContext / window.toolManager / navigator.modelContext)
    TestBed.configureTestingModule({
      providers: [provideAi(withToolRegistry(), withWebMcpBridge()), provideAiTools([])],
    });
    const unsupported = TestBed.runInInjectionContext(() => injectWebMcpSupport());
    expect(unsupported.isSupported()).toBe(false);
    TestBed.resetTestingModule();

    // Supported via window.toolManager with a pre-registered tool + exposeSignalAsTool outputSchema
    Object.defineProperty(globalThis, 'toolManager', {
      value: { registerTool: vi.fn(), unregisterTool: vi.fn() },
      configurable: true,
      writable: true,
    });
    try {
      const preTool = defineAiTool({
        name: 'pre_tool',
        description: 'Pre-registered tool',
        execute: () => 42,
      });
      TestBed.configureTestingModule({
        providers: [provideAi(withToolRegistry([preTool]), withWebMcpBridge())],
      });

      const status = signal('idle');
      const support = TestBed.runInInjectionContext(() => {
        exposeSignalAsTool({
          name: 'get_status',
          description: 'Returns status',
          source: status,
          outputSchema: { type: 'string' },
        });
        return injectWebMcpSupport();
      });

      expect(support.isSupported()).toBe(true);
      expect(support.registeredTools()).toContain('pre_tool');
      expect(support.registeredTools()).toContain('get_status');
    } finally {
      Object.defineProperty(globalThis, 'toolManager', {
        value: undefined,
        configurable: true,
        writable: true,
      });
    }
  });

  it('automatically bridges tools registered via core @angular-helpers/ai helpers when withWebMcpBridge() is enabled', async () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    TestBed.configureTestingModule({
      providers: [provideAi(withToolRegistry(), withWebMcpBridge())],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const parentInjector = TestBed.inject(EnvironmentInjector);

    const routeTool = defineAiTool({
      name: 'route_search',
      description: 'Route-scoped tool from core @angular-helpers/ai',
      execute: () => ['a', 'b'],
    });

    const routeInjector = createEnvironmentInjector(
      [coreProvideAiTools([routeTool])],
      parentInjector,
    );

    const activeTab = signal('overview');
    TestBed.runInInjectionContext(() => {
      coreRegisterAiTool(
        defineAiTool({
          name: 'core_action',
          description: 'Component-scoped tool from core @angular-helpers/ai',
          execute: () => 'done',
        }),
      );
      coreExposeSignalAsTool({
        name: 'get_active_tab',
        description: 'Reads active tab signal',
        source: activeTab,
      });
    });

    TestBed.tick();

    expect(registry.has('route_search')).toBe(true);
    expect(registry.has('core_action')).toBe(true);
    expect(registry.has('get_active_tab')).toBe(true);

    const registeredNames = registerTool.mock.calls.map(
      ([tool]) => (tool as { name: string }).name,
    );
    expect(registeredNames).toEqual(['route_search', 'core_action', 'get_active_tab']);

    const routeSignal = getAbortSignal(registerTool, 0);
    expect(routeSignal.aborted).toBe(false);

    routeInjector.destroy();
    TestBed.tick();
    expect(registry.has('route_search')).toBe(false);
    expect(routeSignal.aborted).toBe(true);
    await expect(registry.execute('get_active_tab', {})).resolves.toBe('overview');
  });

  it('bridges initial tools even when withWebMcpBridge() is listed before withToolRegistry()', () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    const initialTool = defineAiTool({
      name: 'initial_tool',
      description: 'Registered via withToolRegistry after withWebMcpBridge',
      execute: () => 'ok',
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withWebMcpBridge(), withToolRegistry([initialTool]))],
    });

    TestBed.inject(AiToolRegistry);
    TestBed.tick();

    expect(registerTool).toHaveBeenCalledTimes(1);
    expect(registerTool).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'initial_tool',
        description: 'Registered via withToolRegistry after withWebMcpBridge',
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('reactively bridges post-bootstrap register, replacement, and unregister updates without duplicates', () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    TestBed.configureTestingModule({
      providers: [provideAi(withWebMcpBridge(), withToolRegistry())],
    });

    const registry = TestBed.inject(AiToolRegistry);
    TestBed.tick();
    expect(registerTool).not.toHaveBeenCalled();

    const searchV1 = defineAiTool({
      name: 'search_catalog',
      description: 'Search v1',
      execute: () => ['a'],
    });

    // Dynamic post-bootstrap registration
    registry.register(searchV1);
    TestBed.tick();
    expect(registerTool).toHaveBeenCalledTimes(1);
    const v1Signal = getAbortSignal(registerTool, 0);
    expect(v1Signal.aborted).toBe(false);

    // Re-registering the exact same descriptor reference should not re-declare
    registry.register(searchV1);
    TestBed.tick();
    expect(registerTool).toHaveBeenCalledTimes(1);
    expect(v1Signal.aborted).toBe(false);

    // Replacing with a new descriptor aborts the previous tool and declares the replacement
    const searchV2 = defineAiTool({
      name: 'search_catalog',
      description: 'Search v2',
      execute: () => ['a', 'b'],
    });
    registry.register(searchV2);
    TestBed.tick();
    expect(v1Signal.aborted).toBe(true);
    expect(registerTool).toHaveBeenCalledTimes(2);
    expect(registerTool.mock.calls[1]?.[0]).toMatchObject({
      name: 'search_catalog',
      description: 'Search v2',
    });
    const v2Signal = getAbortSignal(registerTool, 1);
    expect(v2Signal.aborted).toBe(false);

    // Unregistering aborts the active tool signal
    registry.unregister('search_catalog');
    TestBed.tick();
    expect(v2Signal.aborted).toBe(true);
    expect(registerTool).toHaveBeenCalledTimes(2);
  });

  it('avoids duplicate native declarations when registerAiTool() and provideAiTools() run with withWebMcpBridge()', () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    const providedTool = defineAiTool({
      name: 'provided_tool',
      description: 'Provided via provideAiTools',
      execute: () => 'provided',
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(withWebMcpBridge(), withToolRegistry()),
        provideAiTools([providedTool]),
      ],
    });

    TestBed.inject(AiToolRegistry);
    const count = signal(3);
    TestBed.runInInjectionContext(() => {
      registerAiTool(
        defineAiTool({
          name: 'registered_tool',
          description: 'Registered via registerAiTool',
          execute: () => 'registered',
        }),
      );
      exposeSignalAsTool({
        name: 'count_snapshot',
        description: 'Reads count signal',
        source: count,
      });
    });

    TestBed.tick();

    const registeredNames = registerTool.mock.calls.map(
      (call) => (call[0] as { name: string }).name,
    );
    expect(registeredNames).toEqual(['provided_tool', 'registered_tool', 'count_snapshot']);
  });

  it('registers with native WebMCP directly when webmcp helpers are used without withWebMcpBridge()', () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool });

    const standaloneTool = defineAiTool({
      name: 'standalone_provided',
      description: 'Provided via webmcp without bridge',
      execute: () => true,
    });

    TestBed.configureTestingModule({
      providers: [provideAiTools([standaloneTool])],
    });

    const value = signal('live');
    TestBed.runInInjectionContext(() => {
      registerAiTool(
        defineAiTool({
          name: 'standalone_registered',
          description: 'Registered via webmcp without bridge',
          execute: () => true,
        }),
      );
      exposeSignalAsTool({
        name: 'standalone_signal',
        description: 'Exposed via webmcp without bridge',
        source: value,
      });
    });

    const registeredNames = registerTool.mock.calls.map(
      ([tool]) => (tool as { name: string }).name,
    );
    expect(registeredNames).toEqual([
      'standalone_provided',
      'standalone_registered',
      'standalone_signal',
    ]);
  });

  it('is a no-op on SSR for both initial and post-bootstrap tool registrations', () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    const initialTool = defineAiTool({
      name: 'ssr_initial',
      description: 'Initial SSR tool',
      execute: () => 'noop',
    });

    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideAi(withWebMcpBridge(), withToolRegistry([initialTool])),
      ],
    });

    const registry = TestBed.inject(AiToolRegistry);
    registry.register(
      defineAiTool({
        name: 'ssr_dynamic',
        description: 'Dynamic SSR tool',
        execute: () => 'noop',
      }),
    );
    TestBed.tick();

    expect(registerTool).not.toHaveBeenCalled();
  });

  it('cleans up bridged tools and stops reacting after TestBed.resetTestingModule()', () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    const initialTool = defineAiTool({
      name: 'teardown_tool',
      description: 'Should abort on injector destroy',
      execute: () => 'bye',
    });

    TestBed.configureTestingModule({
      providers: [provideAi(withWebMcpBridge(), withToolRegistry([initialTool]))],
    });

    const registry = TestBed.inject(AiToolRegistry);
    TestBed.tick();
    expect(registerTool).toHaveBeenCalledTimes(1);
    const signalHandle = getAbortSignal(registerTool, 0);
    expect(signalHandle.aborted).toBe(false);

    TestBed.resetTestingModule();
    expect(signalHandle.aborted).toBe(true);

    // Mutating the old registry after teardown should not trigger any new declarations
    registry.register(
      defineAiTool({
        name: 'after_teardown',
        description: 'Should never bridge',
        execute: () => 'ignored',
      }),
    );
    expect(registerTool).toHaveBeenCalledTimes(1);
  });

  it('validates tool arguments across withWebMcpBridge(), provideAiTools(), and registerAiTool()', async () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    const roleSchema = {
      type: 'object',
      properties: { role: { type: 'string', enum: ['viewer', 'editor'] } },
      required: ['role'],
    } as const;

    const bridgedCalls: unknown[] = [];
    const providedCalls: unknown[] = [];
    const registeredCalls: unknown[] = [];

    const bridgedTool = defineAiTool({
      name: 'bridged_set_role',
      description: 'Bridged role tool',
      inputSchema: roleSchema,
      execute: (args) => {
        bridgedCalls.push(args);
        return { assigned: args.role };
      },
    });

    const providedTool = defineAiTool({
      name: 'provided_set_role',
      description: 'Provided role tool',
      inputSchema: roleSchema,
      execute: (args) => {
        providedCalls.push(args);
        return { assigned: args.role };
      },
    });

    const registeredTool = defineAiTool({
      name: 'registered_set_role',
      description: 'Registered role tool',
      inputSchema: roleSchema,
      execute: (args) => {
        registeredCalls.push(args);
        return { assigned: args.role };
      },
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(withToolRegistry([bridgedTool]), withWebMcpBridge()),
        provideAiTools([providedTool]),
      ],
    });

    TestBed.runInInjectionContext(() => {
      registerAiTool(registeredTool);
    });
    TestBed.tick();

    const byName = new Map(
      registerTool.mock.calls.map(([descriptor]) => {
        const typed = descriptor as { name: string; execute: (args: unknown) => unknown };
        return [typed.name, typed];
      }),
    );

    const bridgedDescriptor = byName.get('bridged_set_role')!;
    const providedDescriptor = byName.get('provided_set_role')!;
    const registeredDescriptor = byName.get('registered_set_role')!;

    await expect(bridgedDescriptor.execute({ role: 'admin' })).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(bridgedCalls).toHaveLength(0);
    await expect(bridgedDescriptor.execute({ role: 'viewer' })).resolves.toEqual({
      assigned: 'viewer',
    });
    expect(bridgedCalls).toEqual([{ role: 'viewer' }]);

    await expect(providedDescriptor.execute({ role: 'admin' })).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(providedCalls).toHaveLength(0);
    await expect(providedDescriptor.execute({ role: 'editor' })).resolves.toEqual({
      assigned: 'editor',
    });
    expect(providedCalls).toEqual([{ role: 'editor' }]);

    await expect(registeredDescriptor.execute({ role: 'admin' })).rejects.toBeInstanceOf(
      AiSchemaValidationError,
    );
    expect(registeredCalls).toHaveLength(0);
    await expect(registeredDescriptor.execute({ role: 'viewer' })).resolves.toEqual({
      assigned: 'viewer',
    });
    expect(registeredCalls).toEqual([{ role: 'viewer' }]);
  });

  it('keeps incoming WebMCP declaration active when outgoing route/component destroys after overlap', async () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    TestBed.configureTestingModule({
      providers: [provideAi(withWebMcpBridge(), withToolRegistry())],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const parentInjector = TestBed.inject(EnvironmentInjector);

    const routeATool = defineAiTool({
      name: 'search_catalog',
      description: 'Route A search',
      execute: () => 'route-a',
    });
    const routeBTool = defineAiTool({
      name: 'search_catalog',
      description: 'Route B search',
      execute: () => 'route-b',
    });

    const routeAInjector = createEnvironmentInjector(
      [coreProvideAiTools([routeATool])],
      parentInjector,
    );
    TestBed.tick();
    expect(registerTool).toHaveBeenCalledTimes(1);
    const routeASignal = getAbortSignal(registerTool, 0);
    expect(routeASignal.aborted).toBe(false);

    const routeBInjector = createEnvironmentInjector(
      [coreProvideAiTools([routeBTool])],
      parentInjector,
    );
    TestBed.tick();
    expect(routeASignal.aborted).toBe(true);
    expect(registerTool).toHaveBeenCalledTimes(2);
    const routeBSignal = getAbortSignal(registerTool, 1);
    expect(routeBSignal.aborted).toBe(false);

    // Outgoing route destroys after incoming route already replaced the tool
    routeAInjector.destroy();
    TestBed.tick();

    expect(routeBSignal.aborted).toBe(false);
    expect(registerTool).toHaveBeenCalledTimes(2);
    expect(registry.has('search_catalog')).toBe(true);
    expect(registry.get('search_catalog')).toBe(routeBTool);
    await expect(registry.execute('search_catalog', {})).resolves.toBe('route-b');

    // Destroying the active route releases its WebMCP declaration
    routeBInjector.destroy();
    TestBed.tick();
    expect(routeBSignal.aborted).toBe(true);
    expect(registry.has('search_catalog')).toBe(false);
  });

  it('preserves incoming tool in AiToolRegistry across overlapping webmcp wrapper lifecycles', async () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool, unregisterTool: vi.fn() });

    TestBed.configureTestingModule({
      providers: [provideAi(withWebMcpBridge(), withToolRegistry())],
    });

    const registry = TestBed.inject(AiToolRegistry);
    const parentInjector = TestBed.inject(EnvironmentInjector);

    const componentATool = defineAiTool({
      name: 'shared_action',
      description: 'Component A action',
      execute: () => 'action-a',
    });
    const componentBTool = defineAiTool({
      name: 'shared_action',
      description: 'Component B action',
      execute: () => 'action-b',
    });

    const injectorA = createEnvironmentInjector([], parentInjector);
    const injectorB = createEnvironmentInjector([], parentInjector);

    runInInjectionContext(injectorA, () => {
      registerAiTool(componentATool);
    });
    runInInjectionContext(injectorB, () => {
      registerAiTool(componentBTool);
    });
    TestBed.tick();

    injectorA.destroy();
    TestBed.tick();

    expect(registry.has('shared_action')).toBe(true);
    expect(registry.get('shared_action')).toBe(componentBTool);
    await expect(registry.execute('shared_action', {})).resolves.toBe('action-b');

    injectorB.destroy();
    expect(registry.has('shared_action')).toBe(false);
  });
});
