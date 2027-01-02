// Layer types for @angular-helpers/openlayers/layers

import type {
  AutoFitOptions,
  Extent,
  Feature,
  Layer,
  Style,
  VectorSourceConfig,
} from '@angular-helpers/openlayers/core';

export type { AutoFitOptions, VectorSourceConfig };

export interface LayerConfig extends Layer {
  type: 'vector' | 'tile' | 'image' | 'heatmap';
  extent?: Extent;
  minResolution?: number;
  maxResolution?: number;
}

export interface ClusterConfig {
  /** Enable clustering (default: false) */
  enabled: boolean;
  /** Distance in pixels within which features will be clustered (default: 40) */
  distance?: number;
  /** Minimum distance between clusters (default: 20) */
  minDistance?: number;
  /** Show count badge on cluster (default: true) */
  showCount?: boolean;
  /** Style for individual features when clustering */
  featureStyle?: Style;
  /** Automatically spiderfy overlapping points on click (default: false) */
  spiderfyOnSelect?: boolean;
  /** Callback when a spider leg feature is clicked */
  onSpiderfyClick?: (feature: Feature) => void;
}

export interface VectorLayerAccessibilityKeybindings {
  /** Keys to cycle to the next interactive feature (default: `[']', 'ArrowRight', 'ArrowDown']`) */
  next?: string[];
  /** Keys to cycle to the previous interactive feature (default: `['[', 'ArrowLeft', 'ArrowUp']`) */
  previous?: string[];
  /** Keys to activate the focused feature or commit a move (default: `['Enter', ' ']`) */
  activate?: string[];
  /** Keys to enter keyboard move mode on a focused draggable feature (default: `['m', 'M']`) */
  move?: string[];
  /** Keys to cancel move mode or clear feature focus (default: `['Escape']`) */
  cancel?: string[];
}

export interface VectorLayerAccessibilityConfig {
  /** Enable or disable keyboard and single-pointer accessible feature handling (default: `true`) */
  enabled?: boolean;
  /** Step size in pixels for Arrow-key feature movement (default: `10`) */
  stepPixels?: number;
  /** Step size in pixels when holding Shift with Arrow keys (default: `40`) */
  largeStepPixels?: number;
  /** Custom keybinding overrides */
  keybindings?: VectorLayerAccessibilityKeybindings;
}

export interface VectorLayerConfig extends LayerConfig, VectorSourceConfig {
  type: 'vector';
  style?: Style | ((feature: Feature) => Style);
  cluster?: ClusterConfig;
}

export interface HeatmapLayerConfig extends LayerConfig {
  type: 'heatmap';
  features?: Feature[];
  weight?: string | ((feature: Feature) => number);
  blur?: number;
  radius?: number;
}

export interface TileLayerConfig extends LayerConfig {
  type: 'tile';
  source: SourceConfig;
}

export interface ImageLayerConfig extends LayerConfig {
  type: 'image';
  source: ImageSourceConfig;
}

export interface SourceConfig {
  type: 'osm' | 'xyz' | 'wms' | 'wmts';
  url?: string;
  attributions?: string | string[];
  params?: Record<string, unknown>;
}

export interface ImageSourceConfig {
  type: 'wms' | 'static';
  url: string;
  params?: Record<string, unknown>;
  imageExtent?: Extent;
}

export type AnyLayerConfig =
  | VectorLayerConfig
  | TileLayerConfig
  | ImageLayerConfig
  | HeatmapLayerConfig;
