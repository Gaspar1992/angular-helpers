import type { ServiceDoc } from '../models/doc-meta.model';
import { AI_ADK_SERVICES } from './ai/adk.data';
import { AI_FORMS_SERVICES } from './ai/forms.data';
import { AI_PROVIDERS_SERVICES } from './ai/providers.data';
import { AI_RAG_SERVICES } from './ai/rag.data';
import { AI_ROOT_SERVICES } from './ai/root.data';
import { AI_TASKS_SERVICES } from './ai/tasks.data';
import { AI_TESTING_SERVICES } from './ai/testing.data';
import { AI_WEBMCP_SERVICES } from './ai/webmcp.data';

export const AI_SERVICES: ServiceDoc[] = [
  ...AI_ROOT_SERVICES,
  ...AI_TASKS_SERVICES,
  ...AI_WEBMCP_SERVICES,
  ...AI_PROVIDERS_SERVICES,
  ...AI_ADK_SERVICES,
  ...AI_TESTING_SERVICES,
  ...AI_FORMS_SERVICES,
  ...AI_RAG_SERVICES,
];
