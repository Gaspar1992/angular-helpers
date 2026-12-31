import type { ServiceDoc } from '../models/doc-meta.model';
import { orderServiceDocs } from './shard-order';
import { AI_ADK_SERVICES } from './ai/adk.data';
import { AI_FORMS_SERVICES } from './ai/forms.data';
import { AI_PROVIDERS_SERVICES } from './ai/providers.data';
import { AI_ROOT_SERVICES } from './ai/root.data';
import { AI_TASKS_SERVICES } from './ai/tasks.data';
import { AI_TESTING_SERVICES } from './ai/testing.data';
import { AI_WEBMCP_SERVICES } from './ai/webmcp.data';

const AI_SERVICE_ORDER: readonly string[] = [
  'provide-ai',
  'with-built-in-prompt',
  'with-fallback-provider',
  'with-provider',
  'with-routing-policy',
  'with-tool-registry',
  'inject-language-model',
  'inject-chat',
  'inject-structured-object',
  'ai-resource',
  'inject-ai-agent',
  'ai-tool-registry',
  'define-ai-tool',
  'create-built-in-prompt-provider',
  'normalize-ai-availability',
  'with-task-prompt-fallback',
  'inject-summarizer',
  'inject-translator',
  'inject-language-detector',
  'inject-writer',
  'inject-rewriter',
  'provide-ai-tools',
  'with-web-mcp-bridge',
  'register-ai-tool',
  'expose-signal-as-tool',
  'inject-web-mcp-support',
  'create-ai-provider',
  'builtin-ai-providers',
  'adk-ssr',
  'parse-partial-json',
  'provide-ai-testing',
  'ai-testing-controller',
  'ai-test-request',
  'mock-ai-helpers',
  'ai-forms',
];

export const AI_SERVICES: ServiceDoc[] = orderServiceDocs(
  [
    ...AI_ROOT_SERVICES,
    ...AI_TASKS_SERVICES,
    ...AI_WEBMCP_SERVICES,
    ...AI_PROVIDERS_SERVICES,
    ...AI_ADK_SERVICES,
    ...AI_TESTING_SERVICES,
    ...AI_FORMS_SERVICES,
  ],
  AI_SERVICE_ORDER,
);
