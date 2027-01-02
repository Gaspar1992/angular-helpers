export type StudioItemKind = 'doc' | 'list' | 'ai' | 'map' | 'form' | 'docs' | 'demo';

export interface StudioDocument {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly tags: readonly string[];
  readonly updatedAt: number;
}

export type StudioTaskPriority = 'low' | 'medium' | 'high';

export interface StudioTaskItem {
  readonly id: string;
  readonly title: string;
  readonly done: boolean;
  readonly priority: StudioTaskPriority;
  readonly docId?: string;
}

export interface StudioTaskList {
  readonly id: string;
  readonly title: string;
  readonly items: readonly StudioTaskItem[];
}

export interface StudioTab {
  readonly id: string;
  readonly kind: StudioItemKind;
  readonly itemId: string;
  readonly title: string;
}

export interface StudioPane {
  readonly id: string;
  readonly tabIds: readonly string[];
  readonly activeTabId: string | null;
}

export type StudioSplitDirection = 'horizontal' | 'vertical';

export type StudioSidebarView = 'chats' | 'docs' | 'explorer';

export type StudioDropZone = 'center' | 'split-left' | 'split-right';

export interface StudioWorkbenchLayout {
  readonly panes: readonly StudioPane[];
  readonly activePaneId: string;
  readonly splitDirection: StudioSplitDirection;
  readonly sidebarOpen: boolean;
  readonly sidebarView?: StudioSidebarView;
  readonly sidebarWidth?: number;
  readonly paneSizes?: readonly number[];
}

export interface StudioSearchHit {
  readonly docId: string;
  readonly title: string;
  readonly snippet: string;
  readonly score: number;
  readonly source?: 'workspace' | 'angular-helpers-docs';
  readonly route?: string;
}

export interface StudioChatThread {
  readonly id: string;
  readonly title: string;
  readonly createdAt: number;
}

export type StudioMapPinCategory = 'site' | 'incident' | 'note';

export interface StudioMapPin {
  readonly id: string;
  readonly title: string;
  readonly category: StudioMapPinCategory;
  readonly lon: number;
  readonly lat: number;
  readonly notes: string;
  readonly docId?: string;
}

export type StudioReportSeverity = 'low' | 'medium' | 'high';

export interface StudioFieldReport {
  readonly id: string;
  readonly title: string;
  readonly locationName: string;
  readonly severity: StudioReportSeverity;
  readonly summary: string;
  readonly submittedAt: number;
}
