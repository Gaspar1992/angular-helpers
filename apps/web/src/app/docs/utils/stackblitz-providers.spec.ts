import { describe, it, expect } from 'vitest';
import { AI_SERVICES } from '../data/ai.data';
import { isRunnableComponentSnippet } from '../../demo/shared/stackblitz-payload';
import { resolveDocStackBlitzProviders } from './stackblitz-providers';

describe('resolveDocStackBlitzProviders', () => {
  it('resolves provideAi with built-in prompt, tool registry, and fallback provider for all 16 runnable AI docs examples', () => {
    const runnableAiServices = AI_SERVICES.filter((service) =>
      isRunnableComponentSnippet(service.example),
    );

    expect(runnableAiServices.map((service) => service.id)).toEqual([
      'inject-language-model',
      'inject-chat',
      'inject-structured-object',
      'ai-resource',
      'inject-ai-agent',
      'ai-tool-registry',
      'inject-summarizer',
      'inject-translator',
      'inject-language-detector',
      'inject-writer',
      'inject-rewriter',
      'inject-proofreader',
      'register-ai-tool',
      'expose-signal-as-tool',
      'inject-web-mcp-support',
      'ai-forms',
    ]);

    for (const service of runnableAiServices) {
      const providers = resolveDocStackBlitzProviders(service, 'service', service.example);
      expect(providers.length, `Expected provider config for ${service.id}`).toBe(1);
      const [provider] = providers;
      expect(provider.importFrom).toBe('@angular-helpers/ai');
      expect(provider.imports).toEqual([
        'provideAi',
        'withBuiltInPrompt',
        'withToolRegistry',
        'withFallbackProvider',
      ]);

      if (service.importPath === '@angular-helpers/ai/webmcp') {
        expect(provider.expression).toBe(
          'provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider), withWebMcpBridge())',
        );
        expect(provider.extraImports).toEqual([
          {
            importFrom: '@angular-helpers/ai/webmcp',
            imports: ['withWebMcpBridge'],
          },
          {
            importFrom: './app/ai-demo-fallback.provider',
            imports: ['createDemoFallbackProvider'],
          },
        ]);
      } else if (service.importPath === '@angular-helpers/ai/tasks') {
        expect(provider.expression).toBe(
          'provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider), withTaskPromptFallback())',
        );
        expect(provider.extraImports).toEqual([
          {
            importFrom: '@angular-helpers/ai/tasks',
            imports: ['withTaskPromptFallback'],
          },
          {
            importFrom: './app/ai-demo-fallback.provider',
            imports: ['createDemoFallbackProvider'],
          },
        ]);
      } else {
        expect(provider.expression).toBe(
          'provideAi(withBuiltInPrompt(), withToolRegistry(), withFallbackProvider(createDemoFallbackProvider))',
        );
        expect(provider.extraImports).toEqual([
          {
            importFrom: './app/ai-demo-fallback.provider',
            imports: ['createDemoFallbackProvider'],
          },
        ]);
      }
    }
  });

  it('emits withTaskPromptFallback() whenever tsCode imports @angular-helpers/ai/tasks', () => {
    const chatDoc = AI_SERVICES.find((service) => service.id === 'inject-chat');
    expect(chatDoc).toBeDefined();
    const mixedSnippet = `import { Component } from '@angular/core';
import { injectLanguageDetector } from '@angular-helpers/ai/tasks';
@Component({ selector: 'app-x', template: '' })
export class XComponent { readonly detector = injectLanguageDetector(); }`;

    const providers = resolveDocStackBlitzProviders(chatDoc!, 'service', mixedSnippet);
    expect(providers).toHaveLength(1);
    expect(providers[0].expression).toContain('withTaskPromptFallback()');
    expect(providers[0].extraImports).toContainEqual({
      importFrom: '@angular-helpers/ai/tasks',
      imports: ['withTaskPromptFallback'],
    });
  });

  it('emits withChatPersistence() whenever tsCode uses threadId or persistence helpers', () => {
    const chatDoc = AI_SERVICES.find((service) => service.id === 'inject-chat');
    expect(chatDoc).toBeDefined();
    const persistedSnippet = `import { Component } from '@angular/core';
import { injectChat } from '@angular-helpers/ai';
@Component({ selector: 'app-x', template: '' })
export class XComponent { readonly chat = injectChat({ threadId: 'persisted-thread' }); }`;

    const providers = resolveDocStackBlitzProviders(chatDoc!, 'service', persistedSnippet);
    expect(providers).toHaveLength(1);
    expect(providers[0].imports).toContain('withChatPersistence');
    expect(providers[0].expression).toContain('withChatPersistence()');
  });

  it('does not inject package providers for helper-scope AI docs or components with local providers', () => {
    const helperDoc = AI_SERVICES.find((service) => service.id === 'define-ai-tool');
    expect(helperDoc).toBeDefined();
    expect(resolveDocStackBlitzProviders(helperDoc!, 'service', helperDoc!.example)).toEqual([]);

    const chatDoc = AI_SERVICES.find((service) => service.id === 'inject-chat');
    expect(chatDoc).toBeDefined();
    const withLocalProviders = `import { Component } from '@angular/core';
@Component({ selector: 'app-x', template: '', providers: [] })
export class XComponent {}`;
    expect(resolveDocStackBlitzProviders(chatDoc!, 'service', withLocalProviders)).toEqual([]);
  });
});
