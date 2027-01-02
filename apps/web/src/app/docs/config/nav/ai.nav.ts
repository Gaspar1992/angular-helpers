import { AngularVersion } from '../../models/angular-version.model';
import type { LibraryNav } from '../docs-nav.data';

export const AI_NAV: LibraryNav = {
  id: 'ai',
  label: 'AI',
  overviewRoute: '/docs/ai',
  sections: [
    {
      title: 'Prompt API & Providers',
      items: [
        { label: 'provideAi', route: '/docs/ai/provide-ai', hasFn: true },
        { label: 'withBuiltInPrompt', route: '/docs/ai/with-built-in-prompt', hasFn: true },
        { label: 'withFallbackProvider', route: '/docs/ai/with-fallback-provider', hasFn: true },
        { label: 'withProvider', route: '/docs/ai/with-provider', hasFn: true },
        { label: 'withRoutingPolicy', route: '/docs/ai/with-routing-policy', hasFn: true },
        { label: 'withToolRegistry', route: '/docs/ai/with-tool-registry', hasFn: true },
        { label: 'injectLanguageModel', route: '/docs/ai/inject-language-model', hasFn: true },
        { label: 'injectChat', route: '/docs/ai/inject-chat', hasFn: true },
        {
          label: 'injectStructuredObject',
          route: '/docs/ai/inject-structured-object',
          hasFn: true,
        },
        {
          label: 'aiResource',
          route: '/docs/ai/ai-resource',
          hasFn: true,
        },
        {
          label: 'injectAiAgent',
          route: '/docs/ai/inject-ai-agent',
          hasFn: true,
        },
        { label: 'AiToolRegistry', route: '/docs/ai/ai-tool-registry' },
        { label: 'defineAiTool', route: '/docs/ai/define-ai-tool', hasFn: true },
        {
          label: 'createBuiltInPromptProvider',
          route: '/docs/ai/create-built-in-prompt-provider',
          hasFn: true,
        },
        {
          label: 'normalizeAiAvailability',
          route: '/docs/ai/normalize-ai-availability',
          hasFn: true,
        },
      ],
    },
    {
      title: 'Built-in AI Tasks',
      items: [
        {
          label: 'withTaskPromptFallback',
          route: '/docs/ai/with-task-prompt-fallback',
          hasFn: true,
        },
        {
          label: 'injectSummarizer',
          route: '/docs/ai/inject-summarizer',
          hasFn: true,
        },
        {
          label: 'injectTranslator',
          route: '/docs/ai/inject-translator',
          hasFn: true,
        },
        {
          label: 'injectLanguageDetector',
          route: '/docs/ai/inject-language-detector',
          hasFn: true,
        },
        {
          label: 'injectWriter',
          route: '/docs/ai/inject-writer',
          hasFn: true,
        },
        {
          label: 'injectRewriter',
          route: '/docs/ai/inject-rewriter',
          hasFn: true,
        },
        {
          label: 'injectProofreader',
          route: '/docs/ai/inject-proofreader',
          hasFn: true,
        },
      ],
    },
    {
      title: 'WebMCP (v22+)',
      items: [
        {
          label: 'provideAiTools',
          route: '/docs/ai/provide-ai-tools',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'withWebMcpBridge',
          route: '/docs/ai/with-web-mcp-bridge',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'registerAiTool',
          route: '/docs/ai/register-ai-tool',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'exposeSignalAsTool',
          route: '/docs/ai/expose-signal-as-tool',
          hasFn: true,
          since: AngularVersion.v22,
        },
        {
          label: 'injectWebMcpSupport',
          route: '/docs/ai/inject-web-mcp-support',
          hasFn: true,
          since: AngularVersion.v22,
        },
      ],
    },
    {
      title: 'Providers & Streaming',
      items: [
        {
          label: 'createAiProvider',
          route: '/docs/ai/create-ai-provider',
          hasFn: true,
        },
        {
          label: 'Built-in Providers',
          route: '/docs/ai/builtin-ai-providers',
        },
        {
          label: 'Google ADK (SSR)',
          route: '/docs/ai/adk-ssr',
        },
        {
          label: 'parsePartialJson',
          route: '/docs/ai/parse-partial-json',
          hasFn: true,
        },
        {
          label: 'Angular Forms',
          route: '/docs/ai/ai-forms',
        },
        {
          label: 'RAG & Embeddings',
          route: '/docs/ai/ai-rag',
        },
      ],
    },
    {
      title: 'Testing',
      items: [
        {
          label: 'provideAiTesting',
          route: '/docs/ai/provide-ai-testing',
          hasFn: true,
        },
        {
          label: 'AiTestingController',
          route: '/docs/ai/ai-testing-controller',
        },
        {
          label: 'AiTestRequest',
          route: '/docs/ai/ai-test-request',
        },
        {
          label: 'Mock AI Helpers',
          route: '/docs/ai/mock-ai-helpers',
          hasFn: true,
        },
      ],
    },
  ],
};
