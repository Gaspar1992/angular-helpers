import type { ReleaseChannel } from '../../core/config/release-channel';
import type { DemoProviderConfig } from '../../demo/shared/stackblitz-payload';

export type { ReleaseChannel };

export interface DeprecationInfo {
  /** Migration guidance explaining why this API is deprecated and what to use instead */
  readonly message: string;
  /** Optional replacement symbol name (e.g. 'getStatusSignal', 'withAsyncStorageSync') */
  readonly replacement?: string;
  /** Optional version when deprecated (e.g. 'v22') */
  readonly since?: string;
}

export interface MethodDoc {
  name: string;
  signature: string;
  description: string;
  returns: string;
  deprecated?: DeprecationInfo;
}

export interface InputDoc {
  name: string;
  type: string;
  defaultValue?: string;
  description: string;
  deprecated?: DeprecationInfo;
}

export interface OutputDoc {
  name: string;
  type: string;
  description: string;
  deprecated?: DeprecationInfo;
}

export interface ApiColumn {
  key: string;
  header: string;
  cellClass: string;
}

export type ApiRow = Record<string, string | DeprecationInfo | undefined> & {
  deprecated?: DeprecationInfo;
};

export const METHODS_COLUMNS: ApiColumn[] = [
  { key: 'name', header: 'Method', cellClass: 'docs-code-name' },
  { key: 'signature', header: 'Signature', cellClass: 'docs-code-sig' },
  { key: 'returns', header: 'Returns', cellClass: 'docs-code-ret' },
  { key: 'description', header: 'Description', cellClass: 'docs-cell-desc' },
];

export interface FnFieldDoc {
  name: string;
  type: string;
  description: string;
  deprecated?: DeprecationInfo;
}

export const FN_FIELDS_COLUMNS: ApiColumn[] = [
  { key: 'name', header: 'Field', cellClass: 'docs-code-name' },
  { key: 'type', header: 'Type', cellClass: 'docs-code-ret' },
  { key: 'description', header: 'Description', cellClass: 'docs-cell-desc' },
];

export const INPUTS_COLUMNS: ApiColumn[] = [
  { key: 'name', header: 'Input', cellClass: 'docs-code-name' },
  { key: 'type', header: 'Type', cellClass: 'docs-code-ret' },
  { key: 'defaultValue', header: 'Default', cellClass: 'docs-code-default' },
  { key: 'description', header: 'Description', cellClass: 'docs-cell-desc' },
];

export const OUTPUTS_COLUMNS: ApiColumn[] = [
  { key: 'name', header: 'Output', cellClass: 'docs-code-name' },
  { key: 'type', header: 'Type', cellClass: 'docs-code-ret' },
  { key: 'description', header: 'Description', cellClass: 'docs-cell-desc' },
];

export interface FnDoc {
  name: string;
  importPath: string;
  returnType: string;
  description: string;
  fields: FnFieldDoc[];
  example: string;
  /** Optional Angular DI providers injected into StackBlitz main.ts */
  stackBlitzProviders?: readonly DemoProviderConfig[];
}

export type SsrSupport = 'ssr-safe' | 'ssr-noop' | 'browser-only';

export type ApiSymbolKind =
  | 'service'
  | 'function'
  | 'component'
  | 'directive'
  | 'class'
  | 'schematic'
  | 'utility';

export interface RelatedApiLink {
  readonly label: string;
  readonly route: string;
}

export interface ServiceDoc {
  id: string;
  name: string;
  apiName?: string;
  symbolKind: ApiSymbolKind;
  description: string;
  scope: 'root' | 'component' | 'provided' | 'injection-context' | 'helper';
  importPath: string;
  methods: MethodDoc[];
  example: string;
  /** Optional Angular DI providers injected into StackBlitz main.ts */
  stackBlitzProviders?: readonly DemoProviderConfig[];
  /** Optional per-API release channel override (falls back to package registry default) */
  releaseChannel?: ReleaseChannel;
  browserSupport: string;
  requiresSecureContext: boolean;
  notes: string[];
  fnVersion?: FnDoc;
  /** Category for grouping in overview pages */
  category?: ServiceCategory;
  /** Component inputs (for Angular components) */
  inputs?: InputDoc[];
  /** Component outputs (for Angular components) */
  outputs?: OutputDoc[];
  /** Architectural implementation guides and patterns */
  guides?: GuideDoc[];
  /** Structured SSR compatibility status */
  ssrSupport?: SsrSupport;
  /** Structured deprecation metadata and migration guidance */
  deprecated?: DeprecationInfo;
  /** Related API route slugs (same-section slug e.g. 'is-transferable' or cross-package e.g. 'browser-web-apis/web-worker') */
  related?: string[];
}

export interface GuideFile {
  name: string;
  language: string;
  content: string;
  showLineNumbers?: boolean;
  highlightLines?: string | readonly number[];
}

export interface GuideDoc {
  title: string;
  description: string;
  code?: string;
  files?: GuideFile[];
  showLineNumbers?: boolean;
  highlightLines?: string | readonly number[];
}

/** Service categories for automatic overview grouping */
export type ServiceCategory =
  | 'media-device'
  | 'observer'
  | 'system'
  | 'network'
  | 'storage-io'
  | 'worker-compute'
  | 'experimental'
  | 'security'
  | 'platform'
  | 'signals'
  | 'state'
  | 'forms'
  | 'router'
  | 'rxjs-interop'
  | 'workers'
  | 'ol-core'
  | 'ol-layers'
  | 'ol-overlays'
  | 'ol-controls'
  | 'ol-military'
  | 'realtime-crdt'
  | 'testing'
  | 'prompt-api'
  | 'ai-providers'
  | 'ai-tasks'
  | 'ai-testing'
  | 'webmcp';
