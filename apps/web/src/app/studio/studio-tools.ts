import { defineAiTool, type AnyAiToolDescriptor } from '@angular-helpers/ai';
import type { StudioMapPinCategory, StudioTaskPriority } from './studio.models';
import {
  STUDIO_FORM_ITEM_ID,
  STUDIO_MAP_ITEM_ID,
  type StudioWorkspaceService,
} from './studio-workspace.service';

/**
 * Builds the workspace tool descriptors exposed to `injectAiAgent()` inside AI Studio.
 * Each tool mutates or queries the live Yjs-synced workspace and can rearrange panes.
 */
export function createStudioTools(
  workspace: StudioWorkspaceService,
): readonly AnyAiToolDescriptor[] {
  const searchWorkspaceDocs = defineAiTool({
    name: 'search_workspace_docs',
    description: 'Search indexed workspace documents using local RAG vector retrieval.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Semantic search query over workspace documents.' },
        q: { type: 'string', description: 'Optional alias for query.' },
        topic: { type: 'string', description: 'Optional alias for query.' },
        topK: { type: 'number', description: 'Maximum number of matching chunks to return.' },
      },
    } as const,
    execute: async ({ query, q, topic, topK }) => {
      const resolvedQuery =
        [query, q, topic].find((v) => typeof v === 'string' && v.trim().length > 0)?.trim() ?? '';
      if (!resolvedQuery) {
        const docs = workspace.docs().map((doc) => ({ id: doc.id, title: doc.title }));
        return { query: '', count: docs.length, docs, hits: [] };
      }
      const hits = await workspace.searchDocs(
        resolvedQuery,
        typeof topK === 'number' ? topK : 4,
        'workspace',
      );
      return {
        query: resolvedQuery,
        count: hits.length,
        hits,
      };
    },
  });

  const createDocument = defineAiTool({
    name: 'create_document',
    description: 'Create a new Markdown document in the workspace and open it in a pane.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Document title.' },
        content: { type: 'string', description: 'Initial Markdown body content.' },
      },
    } as const,
    execute: ({ title, content }) => {
      const safeTitle = typeof title === 'string' && title.trim() ? title : 'AI Studio Note';
      const doc = workspace.createDocument(
        safeTitle,
        typeof content === 'string' ? content : undefined,
      );
      return { id: doc.id, title: doc.title, opened: true };
    },
  });

  const addTaskItem = defineAiTool({
    name: 'add_task_item',
    description: 'Add a task item to a checklist in the workspace and focus that list pane.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title to add.' },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high'],
          description: 'Task priority level.',
        },
        listId: {
          type: 'string',
          description: 'Optional target list ID (defaults to first list).',
        },
      },
      required: ['title'],
    } as const,
    execute: ({ title, priority, listId }) => {
      const lists = workspace.lists();
      const targetList =
        (typeof listId === 'string' ? workspace.getListById(listId) : undefined) ?? lists[0];
      if (!targetList) {
        return { added: false, error: 'No task list available.' };
      }
      const normalizedPriority: StudioTaskPriority =
        priority === 'low' || priority === 'high' ? priority : 'medium';
      const item = workspace.addTask(targetList.id, title, normalizedPriority);
      if (item) {
        workspace.openItem('list', targetList.id);
      }
      return {
        added: Boolean(item),
        listId: targetList.id,
        listTitle: targetList.title,
        task: item,
      };
    },
  });

  const toggleTaskItem = defineAiTool({
    name: 'toggle_task_item',
    description: 'Toggle completion state of a task matching an ID or title query.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Task ID or partial title to toggle.' },
      },
    } as const,
    execute: ({ query }) => {
      const resolvedQuery = typeof query === 'string' ? query.trim() : '';
      if (!resolvedQuery) {
        const availableTasks = workspace.lists().flatMap((l) => l.items.map((i) => i.title));
        return {
          toggled: false,
          error: 'No task query provided.',
          availableTasks,
        };
      }
      const result = workspace.toggleTaskByQuery(resolvedQuery);
      if (!result) {
        return { toggled: false, error: `No task matched "${resolvedQuery}".` };
      }
      return { toggled: true, ...result };
    },
  });

  const openWorkspacePane = defineAiTool({
    name: 'open_workspace_pane',
    description:
      'Open a document, task list, field map, AI report form, or Angular Helpers doc in a split pane.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['doc', 'list', 'map', 'form', 'docs', 'demo'],
          description: 'Item kind to open.',
        },
        query: { type: 'string', description: 'Title substring, route, or ID of the item.' },
        split: { type: 'boolean', description: 'Open in a new split pane when true.' },
      },
      required: ['kind'],
    } as const,
    execute: ({ kind, query, split }) => {
      if (kind === 'map') {
        workspace.openItem('map', STUDIO_MAP_ITEM_ID, { split: split !== false });
        return { opened: true, kind: 'map', id: STUDIO_MAP_ITEM_ID, title: 'Field Map' };
      }
      if (kind === 'form') {
        workspace.openItem('form', STUDIO_FORM_ITEM_ID, { split: split !== false });
        return { opened: true, kind: 'form', id: STUDIO_FORM_ITEM_ID, title: 'AI Field Report' };
      }
      if (kind === 'docs') {
        const resolved = workspace.resolveDocRoute(
          typeof query === 'string' && query.trim() ? query : 'ai',
        );
        const route = resolved?.route ?? '/docs/ai';
        const title = resolved?.title ?? 'AI Utilities';
        workspace.openItem('docs', route, { split: split !== false });
        return { opened: true, kind: 'docs', id: route, title };
      }
      if (kind === 'demo') {
        const target = workspace.resolveDemoTarget(
          typeof query === 'string' && query.trim() ? query : 'clipboard',
        );
        if (!target) {
          return { opened: false, error: `No live demo matched "${query}".` };
        }
        workspace.openItem('demo', target.key, { split: split !== false });
        return { opened: true, kind: 'demo', id: target.key, title: target.title };
      }

      const lower = (typeof query === 'string' ? query : '').toLowerCase();
      if (kind === 'doc') {
        const doc = workspace
          .docs()
          .find((d) => d.id === query || d.title.toLowerCase().includes(lower));
        if (!doc) {
          return { opened: false, error: `No document matched "${query}".` };
        }
        workspace.openItem('doc', doc.id, { split: split !== false });
        return { opened: true, kind: 'doc', id: doc.id, title: doc.title };
      }

      const list = workspace
        .lists()
        .find((l) => l.id === query || l.title.toLowerCase().includes(lower));
      if (!list) {
        return { opened: false, error: `No task list matched "${query}".` };
      }
      workspace.openItem('list', list.id, { split: split !== false });
      return { opened: true, kind: 'list', id: list.id, title: list.title };
    },
  });

  const searchAngularHelpersDocs = defineAiTool({
    name: 'search_angular_helpers_docs',
    description:
      'Search official Angular Helpers package documentation and return grounded /docs/* route citations.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Question or API keywords (e.g. RAG, injectChatThreads, OpenLayers).',
        },
        q: { type: 'string', description: 'Optional alias for query.' },
        topic: { type: 'string', description: 'Optional alias for query.' },
        topK: { type: 'number', description: 'Maximum number of matching doc chunks to return.' },
      },
    } as const,
    execute: async ({ query, q, topic, topK }) => {
      const resolvedQuery =
        [query, q, topic].find((v) => typeof v === 'string' && v.trim().length > 0)?.trim() ||
        'angular helpers';
      const hits = await workspace.searchDocs(
        resolvedQuery,
        typeof topK === 'number' ? topK : 4,
        'angular-helpers-docs',
      );
      return {
        query: resolvedQuery,
        count: hits.length,
        matches: hits.map((hit) => `${hit.title} (${hit.route ?? '/docs'}): ${hit.snippet}`),
        hits,
      };
    },
  });

  const addMapPin = defineAiTool({
    name: 'add_map_pin',
    description:
      'Add a pin to the OpenLayers Field Map using explicit EPSG:4326 lon/lat coordinates. Note: no geocoder is available, so city names alone cannot be resolved.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Pin label.' },
        lon: { type: 'number', description: 'Explicit longitude in EPSG:4326.' },
        lat: { type: 'number', description: 'Explicit latitude in EPSG:4326.' },
        category: {
          type: 'string',
          enum: ['site', 'incident', 'note'],
          description: 'Pin category.',
        },
        notes: { type: 'string', description: 'Optional context notes.' },
      },
      required: ['title'],
    } as const,
    execute: ({ title, lon, lat, category, notes }) => {
      const hasValidCoords =
        typeof lon === 'number' &&
        typeof lat === 'number' &&
        Number.isFinite(lon) &&
        Number.isFinite(lat);
      const isDummyFallback = (lon === 0 && lat === 0) || (lon === 3 && lat === 3);
      if (!hasValidCoords || isDummyFallback) {
        return {
          added: false,
          limitation:
            'No geocoder is configured in this browser-only workspace, so I cannot resolve city names to exact coordinates. Click directly on the Field Map to prefill coordinates or provide explicit lon/lat values.',
        };
      }

      const normalizedCategory: StudioMapPinCategory =
        category === 'site' || category === 'incident' ? category : 'note';
      const pin = workspace.addMapPin({
        title,
        lon,
        lat,
        category: normalizedCategory,
        notes: typeof notes === 'string' ? notes : undefined,
      });
      workspace.openItem('map', STUDIO_MAP_ITEM_ID);
      return { added: true, pin };
    },
  });

  const focusMapPin = defineAiTool({
    name: 'focus_map_pin',
    description: 'Center and zoom the Field Map on an existing pin by name or ID.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Pin ID or partial title.' },
      },
    } as const,
    execute: ({ query }) => {
      const resolvedQuery = typeof query === 'string' ? query.trim() : '';
      if (!resolvedQuery) {
        return {
          focused: false,
          error: 'No pin query provided.',
          availablePins: workspace.pins().map((p) => p.title),
        };
      }
      const pin = workspace.focusMapPin(resolvedQuery);
      if (!pin) {
        return { focused: false, error: `No map pin matched "${resolvedQuery}".` };
      }
      workspace.openItem('map', STUDIO_MAP_ITEM_ID);
      return { focused: true, pin };
    },
  });

  const openFieldReportForm = defineAiTool({
    name: 'open_field_report_form',
    description: 'Open the AI Field Report form pane (with autofill and semantic validation).',
    inputSchema: {
      type: 'object',
      properties: {
        split: { type: 'boolean', description: 'Open in a new split pane when true.' },
      },
    } as const,
    execute: ({ split }) => {
      workspace.openItem('form', STUDIO_FORM_ITEM_ID, { split: split === true });
      return { opened: true, kind: 'form', id: STUDIO_FORM_ITEM_ID };
    },
  });

  const openAngularHelpersDoc = defineAiTool({
    name: 'open_angular_helpers_doc',
    description:
      'Open an Angular Helpers package overview or API documentation page directly inside a Studio pane.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Package name, API symbol, or /docs/* route (e.g. ai, openlayers, injectChatThreads).',
        },
        q: { type: 'string', description: 'Optional alias for query.' },
        topic: { type: 'string', description: 'Optional alias for query.' },
        split: { type: 'boolean', description: 'Open in a new split pane when true.' },
      },
    } as const,
    execute: ({ query, q, topic, split }) => {
      const resolvedQuery =
        [query, q, topic].find((v) => typeof v === 'string' && v.trim().length > 0)?.trim() || 'ai';
      const resolved = workspace.resolveDocRoute(resolvedQuery);
      if (!resolved) {
        return {
          opened: false,
          error: `No Angular Helpers doc matched "${resolvedQuery}".`,
          availablePackages: workspace.resolveDocRoute('ai')
            ? ['/docs/ai', '/docs/openlayers', '/docs/yjs', '/docs/storage', '/docs/core']
            : [],
        };
      }
      workspace.openItem('docs', resolved.route, { split: split !== false });
      return { opened: true, kind: 'docs', route: resolved.route, title: resolved.title };
    },
  });

  const openAngularHelpersDemo = defineAiTool({
    name: 'open_angular_helpers_demo',
    description:
      'Open an interactive live demo in a Studio pane. ONLY call when the user explicitly asks to run or open a live demo; never call for documentation or search questions (use search_angular_helpers_docs or open_angular_helpers_doc instead).',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'API name, package section, or demo key (e.g. clipboard, browser-web-apis/clipboard, injectChat).',
        },
        q: { type: 'string', description: 'Optional alias for query.' },
        topic: { type: 'string', description: 'Optional alias for query.' },
        split: { type: 'boolean', description: 'Open in a new split pane when true.' },
      },
    } as const,
    execute: ({ query, q, topic, split }) => {
      const resolvedQuery =
        [query, q, topic].find((v) => typeof v === 'string' && v.trim().length > 0)?.trim() ||
        'clipboard';
      const target = workspace.resolveDemoTarget(resolvedQuery);
      if (!target) {
        return {
          opened: false,
          error: `No live demo matched "${resolvedQuery}".`,
          examples: ['browser-web-apis/clipboard', 'ai/inject-chat', 'openlayers/ol-map'],
        };
      }
      workspace.openItem('demo', target.key, { split: split !== false });
      return {
        opened: true,
        kind: 'demo',
        key: target.key,
        title: target.title,
        demoRoute: target.demoRoute,
      };
    },
  });

  return [
    searchAngularHelpersDocs,
    openAngularHelpersDoc,
    openAngularHelpersDemo,
    searchWorkspaceDocs,
    createDocument,
    addTaskItem,
    toggleTaskItem,
    openWorkspacePane,
    addMapPin,
    focusMapPin,
    openFieldReportForm,
  ];
}
