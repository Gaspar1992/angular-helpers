import {
  EnvironmentInjector,
  Injectable,
  PLATFORM_ID,
  createEnvironmentInjector,
  inject,
  provideZonelessChangeDetection,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AiToolRegistry } from '../services/ai-tool-registry.service';
import { defineAiTool } from '../utils/define-ai-tool';
import { exposeSignalAsTool, provideAiTools, registerAiTool } from './tool-lifecycle';

@Injectable({ providedIn: 'root' })
class CartCurrencyService {
  readonly currency = 'USD';
}

describe('Core AI tool lifecycle helpers', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  describe('provideAiTools', () => {
    it('registers tools with the active injector and unregisters them on injector destroy', async () => {
      const formatPrice = defineAiTool({
        name: 'format_price',
        description: 'Formats a price with the injected currency',
        inputSchema: {
          type: 'object',
          properties: { amount: { type: 'number' } },
          required: ['amount'],
        } as const,
        execute: ({ amount }) => `${amount} ${inject(CartCurrencyService).currency}`,
      });

      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), provideAiTools([formatPrice])],
      });

      const registry = TestBed.inject(AiToolRegistry);
      expect(registry.has('format_price')).toBe(true);
      await expect(registry.execute('format_price', { amount: 42 })).resolves.toBe('42 USD');

      TestBed.resetTestingModule();
      expect(registry.has('format_price')).toBe(false);
    });

    it('supports route-scoped child environment injectors and cleans up when destroyed', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const registry = TestBed.inject(AiToolRegistry);
      const parentInjector = TestBed.inject(EnvironmentInjector);

      const routeTool = defineAiTool({
        name: 'filter_catalog',
        description: 'Filters catalog items on the catalog route',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        } as const,
        execute: ({ query }) => ({ query }),
      });

      const routeInjector = createEnvironmentInjector(
        [provideAiTools([routeTool])],
        parentInjector,
      );

      expect(registry.has('filter_catalog')).toBe(true);
      await expect(registry.execute('filter_catalog', { query: 'shoes' })).resolves.toEqual({
        query: 'shoes',
      });

      routeInjector.destroy();
      expect(registry.has('filter_catalog')).toBe(false);
    });

    it('handles empty tool lists cleanly', () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), provideAiTools([])],
      });

      const registry = TestBed.inject(AiToolRegistry);
      expect(registry.tools()).toEqual([]);
    });

    it('preserves incoming route tool when outgoing route destroys after overlap', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const registry = TestBed.inject(AiToolRegistry);
      const parentInjector = TestBed.inject(EnvironmentInjector);

      const routeATool = defineAiTool({
        name: 'search_catalog',
        description: 'Route A catalog search',
        execute: () => 'route-a',
      });
      const routeBTool = defineAiTool({
        name: 'search_catalog',
        description: 'Route B catalog search',
        execute: () => 'route-b',
      });

      const routeAInjector = createEnvironmentInjector(
        [provideAiTools([routeATool])],
        parentInjector,
      );
      const routeBInjector = createEnvironmentInjector(
        [provideAiTools([routeBTool])],
        parentInjector,
      );

      routeAInjector.destroy();

      expect(registry.has('search_catalog')).toBe(true);
      expect(registry.get('search_catalog')).toBe(routeBTool);
      await expect(registry.execute('search_catalog', {})).resolves.toBe('route-b');

      routeBInjector.destroy();
      expect(registry.has('search_catalog')).toBe(false);
    });
  });

  describe('registerAiTool', () => {
    it('throws NG0203 when called outside an injection context', () => {
      expect(() =>
        registerAiTool({
          name: 'outside_tool',
          description: 'Should fail outside injection context',
          execute: () => 'nope',
        }),
      ).toThrow(/registerAiTool/);
    });

    it('registers a scoped tool and auto-unregisters on DestroyRef destroy', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const registry = TestBed.inject(AiToolRegistry);

      TestBed.runInInjectionContext(() => {
        registerAiTool(
          defineAiTool({
            name: 'add_to_cart',
            description: 'Adds an SKU to the cart',
            inputSchema: {
              type: 'object',
              properties: { sku: { type: 'string' } },
              required: ['sku'],
            } as const,
            execute: ({ sku }) => ({ sku, currency: inject(CartCurrencyService).currency }),
          }),
        );
      });

      expect(registry.has('add_to_cart')).toBe(true);
      await expect(registry.execute('add_to_cart', { sku: 'SKU-1' })).resolves.toEqual({
        sku: 'SKU-1',
        currency: 'USD',
      });

      TestBed.resetTestingModule();
      expect(registry.has('add_to_cart')).toBe(false);
    });

    it('preserves replacement tool when outgoing component injector destroys after overlap', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const registry = TestBed.inject(AiToolRegistry);
      const parentInjector = TestBed.inject(EnvironmentInjector);

      const toolA = defineAiTool({
        name: 'tool_x',
        description: 'Component A tool',
        execute: () => 'component-a',
      });
      const toolB = defineAiTool({
        name: 'tool_x',
        description: 'Component B tool',
        execute: () => 'component-b',
      });

      const injectorA = createEnvironmentInjector([], parentInjector);
      const injectorB = createEnvironmentInjector([], parentInjector);

      runInInjectionContext(injectorA, () => {
        registerAiTool(toolA);
      });
      runInInjectionContext(injectorB, () => {
        registerAiTool(toolB);
      });

      injectorA.destroy();

      expect(registry.has('tool_x')).toBe(true);
      expect(registry.get('tool_x')).toBe(toolB);
      await expect(registry.execute('tool_x', {})).resolves.toBe('component-b');

      injectorB.destroy();
      expect(registry.has('tool_x')).toBe(false);
    });
  });

  describe('exposeSignalAsTool', () => {
    it('throws NG0203 when called outside an injection context', () => {
      const count = signal(0);
      expect(() =>
        exposeSignalAsTool({
          name: 'outside_signal',
          description: 'Should fail outside injection context',
          source: count,
        }),
      ).toThrow(/exposeSignalAsTool/);
    });

    it('exposes live signal snapshots and auto-unregisters on DestroyRef destroy', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const registry = TestBed.inject(AiToolRegistry);
      const count = signal(1);

      TestBed.runInInjectionContext(() => {
        exposeSignalAsTool({
          name: 'get_count',
          description: 'Returns the current count',
          source: count,
          outputSchema: { type: 'number' },
        });
      });

      expect(registry.has('get_count')).toBe(true);
      expect(registry.get('get_count')?.outputSchema).toEqual({ type: 'number' });
      await expect(registry.execute('get_count', {})).resolves.toBe(1);

      count.set(5);
      await expect(registry.execute('get_count', {})).resolves.toBe(5);

      TestBed.resetTestingModule();
      expect(registry.has('get_count')).toBe(false);
    });

    it('preserves replacement signal tool when outgoing injector destroys after overlap', async () => {
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection()],
      });

      const registry = TestBed.inject(AiToolRegistry);
      const parentInjector = TestBed.inject(EnvironmentInjector);
      const stateA = signal('from-a');
      const stateB = signal('from-b');

      const injectorA = createEnvironmentInjector([], parentInjector);
      const injectorB = createEnvironmentInjector([], parentInjector);

      runInInjectionContext(injectorA, () => {
        exposeSignalAsTool({
          name: 'active_state',
          description: 'Component A state',
          source: stateA,
        });
      });
      runInInjectionContext(injectorB, () => {
        exposeSignalAsTool({
          name: 'active_state',
          description: 'Component B state',
          source: stateB,
        });
      });

      injectorA.destroy();

      expect(registry.has('active_state')).toBe(true);
      await expect(registry.execute('active_state', {})).resolves.toBe('from-b');

      stateB.set('from-b-updated');
      await expect(registry.execute('active_state', {})).resolves.toBe('from-b-updated');

      injectorB.destroy();
      expect(registry.has('active_state')).toBe(false);
    });

    it('works safely on SSR platforms', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: PLATFORM_ID, useValue: 'server' }, provideZonelessChangeDetection()],
      });

      const registry = TestBed.inject(AiToolRegistry);
      const state = signal('ssr-ready');

      TestBed.runInInjectionContext(() => {
        exposeSignalAsTool({
          name: 'get_ssr_state',
          description: 'Returns SSR state',
          source: state,
        });
      });

      await expect(registry.execute('get_ssr_state', {})).resolves.toBe('ssr-ready');

      TestBed.resetTestingModule();
      expect(registry.has('get_ssr_state')).toBe(false);
    });
  });
});
