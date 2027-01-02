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
        topK: { type: 'number', description: 'Maximum number of matching chunks to return.' },
      },
      required: ['query'],
    } as const,
    execute: async ({ query, topK }) => {
      const hits = await workspace.searchDocs(query, typeof topK === 'number' ? topK : 4);
      return {
        query,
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
      required: ['query'],
    } as const,
    execute: ({ query }) => {
      const result = workspace.toggleTaskByQuery(query);
      if (!result) {
        return { toggled: false, error: `No task matched "${query}".` };
      }
      return { toggled: true, ...result };
    },
  });

  const openWorkspacePane = defineAiTool({
    name: 'open_workspace_pane',
    description: 'Open a document, task list, field map, or AI report form in a split pane.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['doc', 'list', 'map', 'form'],
          description: 'Item kind to open.',
        },
        query: { type: 'string', description: 'Title substring or ID of the document or list.' },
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

  const addMapPin = defineAiTool({
    name: 'add_map_pin',
    description: 'Add a pin to the OpenLayers Field Map and focus the map pane on it.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Pin label.' },
        lon: { type: 'number', description: 'Longitude in EPSG:4326.' },
        lat: { type: 'number', description: 'Latitude in EPSG:4326.' },
        category: {
          type: 'string',
          enum: ['site', 'incident', 'note'],
          description: 'Pin category.',
        },
        notes: { type: 'string', description: 'Optional context notes.' },
      },
      required: ['title', 'lon', 'lat'],
    } as const,
    execute: ({ title, lon, lat, category, notes }) => {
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
      required: ['query'],
    } as const,
    execute: ({ query }) => {
      const pin = workspace.focusMapPin(query);
      if (!pin) {
        return { focused: false, error: `No map pin matched "${query}".` };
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

  return [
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
