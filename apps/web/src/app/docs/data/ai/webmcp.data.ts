import type { ServiceDoc } from '../../models/doc-meta.model';

export const AI_WEBMCP_SERVICES: ServiceDoc[] = [
  {
    id: 'provide-ai-tools',
    name: 'provideAiTools',
    symbolKind: 'function',
    apiName: 'WebMCP / provideExperimentalWebMcpTools',
    description:
      'Provides a list of AI tools tied to the lifecycle of the associated `Injector`, registering them in `AiToolRegistry` and exposing them via Angular 22 `provideExperimentalWebMcpTools()`.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: [
      'define-ai-tool',
      'ai-tool-registry',
      'with-web-mcp-bridge',
      'register-ai-tool',
      'inject-web-mcp-support',
    ],
    methods: [
      {
        name: 'provideAiTools',
        signature: 'provideAiTools(tools: readonly AnyAiToolDescriptor[]): EnvironmentProviders',
        description:
          'Registers `tools` in `AiToolRegistry` with automatic `DestroyRef` cleanup and wires them into Angular 22 experimental WebMCP tools.',
        returns: 'EnvironmentProviders',
      },
    ],
    example: `import type { Routes } from '@angular/router';
import { defineAiTool } from '@angular-helpers/ai';
import { provideAiTools } from '@angular-helpers/ai/webmcp';

const filterProductsTool = defineAiTool({
  name: 'filter_products',
  description: 'Filters catalog items by category',
  inputSchema: {
    type: 'object',
    properties: { category: { type: 'string' } },
    required: ['category'],
  } as const,
  execute: ({ category }) => ({ category, matches: [] }),
});

export const routes: Routes = [
  {
    path: 'catalog',
    providers: [provideAiTools([filterProductsTool])],
    children: [],
  },
];`,
    browserSupport:
      'Angular 22+ with WebMCP-capable browsers; safe no-op on SSR and non-WebMCP browsers',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Automatically unregisters all provided tools from `AiToolRegistry` when the route or environment injector is destroyed.',
    ],
  },
  {
    id: 'with-web-mcp-bridge',
    name: 'withWebMcpBridge',
    symbolKind: 'function',
    apiName: 'WebMCP / declareExperimentalWebMcpTool',
    description:
      'Enables bridging registered `AiToolRegistry` tools to Angular 22 experimental WebMCP runtime (`declareExperimentalWebMcpTool`) on browser platforms.',
    scope: 'provided',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: [
      'provide-ai',
      'with-tool-registry',
      'provide-ai-tools',
      'register-ai-tool',
      'inject-web-mcp-support',
    ],
    methods: [
      {
        name: 'withWebMcpBridge',
        signature: 'withWebMcpBridge(): AiFeature',
        description:
          'Returns an `AiFeature` for `provideAi()` that bridges all registered `AiToolRegistry` tools to the browser WebMCP runtime when supported.',
        returns: 'AiFeature',
      },
    ],
    example: `import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig = {
  providers: [
    provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge()),
  ],
};`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; safe no-op during SSR',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Checks for native WebMCP (`document.modelContext`, `window.toolManager`, or `navigator.modelContext`) before bridging.',
    ],
    guides: [
      {
        title: 'Angular 22 WebMCP Tool & Signal Exposure',
        description:
          'Bridge `AiToolRegistry` to Angular 22 WebMCP in `app.config.ts` with `withWebMcpBridge()`, then register component-scoped actions and readonly signal snapshots that automatically clean up on `DestroyRef` and degrade safely during SSR.',
        files: [
          {
            name: 'app.config.ts',
            language: 'ts',
            content: `import type { ApplicationConfig } from '@angular/core';
import { provideAi, withBuiltInPrompt, withToolRegistry } from '@angular-helpers/ai';
import { withWebMcpBridge } from '@angular-helpers/ai/webmcp';

export const appConfig: ApplicationConfig = {
  providers: [
    provideAi(withBuiltInPrompt(), withToolRegistry(), withWebMcpBridge()),
  ],
};`,
          },
          {
            name: 'catalog-agent.component.ts',
            language: 'ts',
            content: `import { Component, signal } from '@angular/core';
import {
  exposeSignalAsTool,
  injectWebMcpSupport,
  registerAiTool,
} from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-catalog-agent',
  templateUrl: './catalog-agent.component.html',
})
export class CatalogAgentComponent {
  readonly category = signal('all');
  readonly maxPrice = signal(250);
  readonly webmcp = injectWebMcpSupport();

  constructor() {
    exposeSignalAsTool({
      name: 'get_catalog_filters',
      description: 'Returns the currently active catalog category filter',
      source: this.category,
    });

    registerAiTool({
      name: 'set_catalog_filters',
      description: 'Updates the active catalog category and optional maximum price',
      inputSchema: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          maxPrice: { type: 'number' },
        },
        required: ['category'],
      } as const,
      execute: ({ category, maxPrice }) => {
        this.category.set(category);
        if (typeof maxPrice === 'number') {
          this.maxPrice.set(maxPrice);
        }
        return { category: this.category(), maxPrice: this.maxPrice() };
      },
    });
  }
}`,
          },
          {
            name: 'catalog-agent.component.html',
            language: 'html',
            content: `<section aria-label="WebMCP Catalog Agent">
  <p>
    WebMCP runtime:
    <strong>{{ webmcp.isSupported() ? 'Supported' : 'Unavailable (SSR / fallback)' }}</strong>
  </p>
  <p>Active category: <strong>{{ category() }}</strong> · Max price: {{ maxPrice() }}</p>

  <h3>Registered tools</h3>
  <ul>
    @for (toolName of webmcp.registeredTools(); track toolName) {
      <li><code>{{ toolName }}</code></li>
    }
  </ul>
</section>`,
          },
        ],
      },
    ],
  },
  {
    id: 'register-ai-tool',
    name: 'registerAiTool',
    symbolKind: 'function',
    apiName: 'WebMCP / declareExperimentalWebMcpTool',
    description:
      'Registers an AI tool scoped to the current injection context, auto-unregistering on `DestroyRef.onDestroy()` and declaring it with Angular 22 WebMCP when available.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: [
      'define-ai-tool',
      'ai-tool-registry',
      'provide-ai-tools',
      'expose-signal-as-tool',
      'inject-web-mcp-support',
    ],
    methods: [
      {
        name: 'registerAiTool',
        signature:
          'registerAiTool<const InputSchema extends object>(tool: AiToolDescriptor<InputSchema>): void',
        description:
          'Registers a component- or directive-scoped AI tool in `AiToolRegistry` and bridges it to `declareExperimentalWebMcpTool()` in WebMCP-capable browsers.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { registerAiTool } from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-cart',
  template: '<p>Items: {{ count() }}</p>',
})
export class CartComponent {
  readonly count = signal(0);

  constructor() {
    registerAiTool({
      name: 'add_to_cart',
      description: 'Adds a quantity of items to the active cart',
      inputSchema: {
        type: 'object',
        properties: { quantity: { type: 'number' } },
        required: ['quantity'],
      } as const,
      execute: ({ quantity }) => {
        this.count.update((n) => n + quantity);
        return { count: this.count() };
      },
    });
  }
}`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; safe no-op for WebMCP on SSR',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Must be called in an Angular injection context; automatically cleans up when the component is destroyed.',
    ],
  },
  {
    id: 'expose-signal-as-tool',
    name: 'exposeSignalAsTool',
    symbolKind: 'function',
    apiName: 'WebMCP / Signal Snapshot Tool',
    description:
      'Exposes a readonly Angular `Signal<T>` as a zero-input snapshot AI tool scoped to the current injection context for inbound prompts and external WebMCP agents.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-noop',
    related: ['register-ai-tool', 'provide-ai-tools', 'ai-tool-registry', 'inject-web-mcp-support'],
    methods: [
      {
        name: 'exposeSignalAsTool',
        signature: 'exposeSignalAsTool<T>(options: ExposeSignalAsToolOptions<T>): void',
        description:
          'Registers a zero-argument AI tool that returns the current value of `options.source()` and automatically unregisters on `DestroyRef.onDestroy()`.',
        returns: 'void',
      },
    ],
    example: `import { Component, signal } from '@angular/core';
import { exposeSignalAsTool } from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-dashboard-filters',
  template: '<p>Active region: {{ region() }}</p>',
})
export class DashboardFiltersComponent {
  readonly region = signal<'us' | 'eu' | 'apac'>('eu');

  constructor() {
    exposeSignalAsTool({
      name: 'get_active_region',
      description: 'Returns the currently selected dashboard region filter',
      source: this.region,
    });
  }
}`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; SSR-safe',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Delegates to `registerAiTool()` with an empty object `inputSchema` and optional `outputSchema`.',
    ],
  },
  {
    id: 'inject-web-mcp-support',
    name: 'injectWebMcpSupport',
    symbolKind: 'function',
    apiName: 'WebMCP / navigator.modelContext',
    description:
      'SSR-safe runtime capability probe for browser WebMCP support and a reactive signal listing all currently registered tool names.',
    scope: 'injection-context',
    importPath: '@angular-helpers/ai/webmcp',
    category: 'webmcp',
    ssrSupport: 'ssr-safe',
    related: [
      'with-web-mcp-bridge',
      'provide-ai-tools',
      'register-ai-tool',
      'expose-signal-as-tool',
    ],
    methods: [
      {
        name: 'injectWebMcpSupport',
        signature: 'injectWebMcpSupport(): WebMcpSupportHandle',
        description:
          'Returns `{ isSupported: Signal<boolean>, registeredTools: Signal<readonly string[]> }` without throwing during SSR.',
        returns: 'WebMcpSupportHandle',
      },
    ],
    example: `import { Component } from '@angular/core';
import { injectWebMcpSupport } from '@angular-helpers/ai/webmcp';

@Component({
  selector: 'app-webmcp-status',
  template: \`
    <p>WebMCP supported: {{ webmcp.isSupported() }}</p>
    <p>Registered tools: {{ webmcp.registeredTools().join(', ') }}</p>
  \`,
})
export class WebMcpStatusComponent {
  readonly webmcp = injectWebMcpSupport();
}`,
    browserSupport: 'Angular 22+ with WebMCP-capable browsers; reports false on SSR/other browsers',
    requiresSecureContext: true,
    notes: [
      'Requires Angular v22 (`@angular-helpers/ai/webmcp` secondary entry point).',
      'Detects `document.modelContext`, `window.toolManager`, or `navigator.modelContext` safely on browser platforms only.',
    ],
  },
];
