import { defineAiTool, type AnyAiToolDescriptor } from '@angular-helpers/ai';
import type { StudioTaskPriority } from './studio.models';
import type { StudioWorkspaceService } from './studio-workspace.service';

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
      required: ['title'],
    } as const,
    execute: ({ title, content }) => {
      const doc = workspace.createDocument(
        title,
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
    description: 'Open a document or task list in a side-by-side split pane.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['doc', 'list'],
          description: 'Item kind to open.',
        },
        query: { type: 'string', description: 'Title substring or ID of the document or list.' },
        split: { type: 'boolean', description: 'Open in a new split pane when true.' },
      },
      required: ['kind', 'query'],
    } as const,
    execute: ({ kind, query, split }) => {
      const lower = query.toLowerCase();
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

  return [searchWorkspaceDocs, createDocument, addTaskItem, toggleTaskItem, openWorkspacePane];
}
