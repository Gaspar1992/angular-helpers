import { EnvironmentInjector, PLATFORM_ID, createEnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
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
    setModelContext({ registerTool });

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

    expect(registry.has('route_search')).toBe(true);
    expect(registry.has('core_action')).toBe(true);
    expect(registry.has('get_active_tab')).toBe(true);

    const registeredNames = registerTool.mock.calls.map(
      ([tool]) => (tool as { name: string }).name,
    );
    expect(registeredNames).toEqual(['route_search', 'core_action', 'get_active_tab']);

    routeInjector.destroy();
    expect(registry.has('route_search')).toBe(false);
    await expect(registry.execute('get_active_tab', {})).resolves.toBe('overview');
  });

  it('does not duplicate native WebMCP declarations when webmcp helpers are used alongside withWebMcpBridge()', () => {
    const registerTool = vi.fn().mockResolvedValue(undefined);
    setModelContext({ registerTool });

    const providedTool = defineAiTool({
      name: 'provided_once',
      description: 'Provided via webmcp provideAiTools',
      execute: () => true,
    });

    TestBed.configureTestingModule({
      providers: [
        provideAi(withToolRegistry(), withWebMcpBridge()),
        provideAiTools([providedTool]),
      ],
    });

    const count = signal(3);
    TestBed.runInInjectionContext(() => {
      registerAiTool(
        defineAiTool({
          name: 'registered_once',
          description: 'Registered via webmcp registerAiTool',
          execute: () => true,
        }),
      );
      exposeSignalAsTool({
        name: 'signal_once',
        description: 'Exposed via webmcp exposeSignalAsTool',
        source: count,
      });
    });

    const registeredNames = registerTool.mock.calls.map(
      ([tool]) => (tool as { name: string }).name,
    );
    expect(registeredNames).toEqual(['provided_once', 'registered_once', 'signal_once']);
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
});
