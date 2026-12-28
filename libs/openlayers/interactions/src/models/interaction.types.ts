import type { Feature } from '@angular-helpers/openlayers/core';

export type InteractionType = 'select' | 'draw' | 'modify' | 'dragAndDrop';

/**
 * Customizable keybindings for keyboard-accessible map interactions.
 */
export interface AccessibleKeybindings {
  /** Keys to cycle to the next feature or vertex (defaults: [']', 'ArrowRight', 'ArrowDown'] in select, [']'] in modify) */
  next?: string[];
  /** Keys to cycle to the previous feature or vertex (defaults: ['[', 'ArrowLeft', 'ArrowUp'] in select, ['['] in modify) */
  previous?: string[];
  /** Keys to activate/toggle selection, place a vertex, or pick/commit a vertex (default: ['Enter', ' ']) */
  activate?: string[];
  /** Keys to undo the last placed vertex while drawing (default: ['Backspace']) */
  undo?: string[];
  /** Keys to finish drawing a multi-vertex geometry (default: ['f', 'F']) */
  finish?: string[];
  /** Keys to cancel an in-progress draw, vertex move, or clear selection (default: ['Escape']) */
  cancel?: string[];
}

/**
 * Customizable or localized polite live-region announcement messages.
 */
export interface AccessibleInteractionMessages {
  selectModeActive?: string;
  drawModeActive?: (geometryType: string) => string;
  modifyModeActive?: string;
  noFeaturesAvailable?: string;
  featureFocused?: (label: string, index: number, total: number, selected: boolean) => string;
  featureSelected?: (label: string) => string;
  featureDeselected?: (label: string) => string;
  selectionCleared?: string;
  vertexPlaced?: (count: number, geometryType: string) => string;
  vertexUndone?: (remaining: number) => string;
  drawFinished?: (geometryType: string) => string;
  drawCancelled?: (geometryType: string) => string;
  noVerticesAvailable?: string;
  vertexFocused?: (vertexIndex: number, totalVertices: number, featureLabel: string) => string;
  vertexPicked?: (vertexIndex: number, featureLabel: string) => string;
  vertexNudged?: (coordinate: [number, number]) => string;
  vertexPlacedAt?: (coordinate: [number, number]) => string;
  vertexCancelled?: string;
}

/**
 * Optional configuration for the shared accessible interaction bridge.
 */
export interface AccessibleInteractionConfig {
  /** Enable or disable keyboard and single-pointer accessible handling (default: true) */
  enabled?: boolean;
  /** Step size in pixels for Arrow-key crosshair or vertex movement (default: 10) */
  stepPixels?: number;
  /** Step size in pixels when holding Shift with Arrow keys (default: 40) */
  largeStepPixels?: number;
  /** Pixel tolerance for single-pointer click-to-pick vertex selection (default: 12) */
  pickTolerancePixels?: number;
  /** Custom keybinding overrides */
  keybindings?: AccessibleKeybindings;
  /** Custom or localized live-region announcement messages */
  messages?: AccessibleInteractionMessages;
}

export interface InteractionConfig {
  active?: boolean;
  /**
   * If true, enabling this interaction will automatically disable other active exclusive interactions.
   * Useful for mutually exclusive tools like Draw and Modify.
   * @default true
   */
  exclusive?: boolean;
  /**
   * Optional accessibility configuration for keyboard and single-pointer interaction support.
   */
  accessibility?: AccessibleInteractionConfig;
}

export interface SelectConfig extends InteractionConfig {
  layers?: string[];
  multi?: boolean;
  hitTolerance?: number;
  condition?: 'click' | 'pointerMove';
}

export interface DrawConfig extends InteractionConfig {
  type: 'Point' | 'LineString' | 'Polygon' | 'Circle' | 'Ellipse' | 'Donut';
  source?: string;
  freehand?: boolean;
  snapTolerance?: number;
}

export interface ModifyConfig extends InteractionConfig {
  source?: string;
  snapTolerance?: number;
}

export interface DragAndDropConfig extends InteractionConfig {
  format?: 'GeoJSON' | 'KML' | 'GPX';
  projection?: string;
}

export interface SelectEvent {
  interactionId: string;
  selected: Feature[];
  deselected: Feature[];
}

export interface SelectHoverEvent {
  interactionId: string;
  hoveredId: string | null;
  feature: Feature | null;
}

export interface DrawEndEvent {
  interactionId: string;
  feature: Feature;
  type: string;
}

export interface DrawStartEvent {
  interactionId: string;
  feature: Feature;
}

export interface ModifyEvent {
  interactionId: string;
  features: Feature[];
  type: 'modifystart' | 'modifyend';
}

export interface InteractionState {
  id: string;
  type: InteractionType;
  active: boolean;
}
