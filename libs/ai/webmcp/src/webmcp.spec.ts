import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AiToolRegistry, defineAiTool, provideAi, withToolRegistry } from '@angular-helpers/ai';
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
});
