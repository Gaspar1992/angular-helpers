// DOM & viewport signal helpers
export {
  injectClickOutside,
  type ClickOutsideOptions,
  type ClickOutsideIgnoreTarget,
} from './fns/inject-click-outside';
export { injectActiveElement, type ActiveElementOptions } from './fns/inject-active-element';
export {
  injectWindowSize,
  type WindowSizeOptions,
  type WindowSizeRef,
} from './fns/inject-window-size';
export {
  injectElementBounding,
  type ElementBoundingOptions,
  type ElementBoundingRef,
} from './fns/inject-element-bounding';
export {
  injectEventListener,
  type InjectEventListenerOptions,
  type EventListenerCleanup,
  type EventTargetInput,
} from './fns/inject-event-listener';
export {
  injectMediaQuery,
  type MediaQueryOptions,
  type MediaQueryRef,
} from './fns/inject-media-query';
export { injectBreakpoints, type BreakpointsOptions } from './fns/inject-breakpoints';
export * from './fns/breakpoints.presets';
export { injectKeyStroke, type KeyStrokeOptions, type KeyFilter } from './fns/inject-key-stroke';
export { injectMagicKeys, type MagicKeysOptions, type MagicKeysRef } from './fns/inject-magic-keys';
export {
  injectKeyModifier,
  type KeyModifier,
  type KeyModifierOptions,
} from './fns/inject-key-modifier';
export {
  injectPreferredColorScheme,
  type PreferredColorSchemeOptions,
} from './fns/inject-preferred-color-scheme';
export { injectReducedMotion, type ReducedMotionOptions } from './fns/inject-reduced-motion';
export {
  injectPrefersContrast,
  type PrefersContrastValue,
  type PrefersContrastOptions,
} from './fns/inject-prefers-contrast';
export { injectForcedColors, type ForcedColorsOptions } from './fns/inject-forced-colors';
export {
  injectDocumentTitle,
  type DocumentTitleOptions,
  type DocumentTitleRef,
} from './fns/inject-document-title';
export {
  injectMousePosition,
  type MousePosition,
  type MousePositionOptions,
  type MousePositionRef,
} from './fns/inject-mouse-position';
export {
  injectWindowScroll,
  type ScrollPosition,
  type WindowScrollOptions,
  type WindowScrollRef,
} from './fns/inject-window-scroll';
export {
  injectScroll,
  type ScrollTarget,
  type ScrollResolvedTarget,
  type ScrollTargetInput,
  type ScrollEdges,
  type ScrollOffset,
  type ScrollToPositionOptions,
  type ScrollOptions,
  type ScrollRef,
} from './fns/inject-scroll';
export {
  injectInfiniteScroll,
  type InfiniteScrollDirection,
  type InfiniteScrollOptions,
  type InfiniteScrollRef,
} from './fns/inject-infinite-scroll';
export {
  injectDropZone,
  type DropZoneDataTypes,
  type DropZoneOptions,
  type DropZoneRef,
} from './fns/inject-drop-zone';
export {
  injectFileDialog,
  type FileDialogOptions,
  type FileDialogOpenOptions,
  type FileDialogRef,
} from './fns/inject-file-dialog';
export {
  injectScrollLock,
  type ScrollLockOptions,
  type ScrollLockRef,
} from './fns/inject-scroll-lock';
export {
  injectViewTransition,
  type ViewTransitionOptions,
  type ViewTransitionStartOptions,
  type ViewTransitionUpdateCallback,
  type ViewTransitionHandle,
  type ViewTransitionRef,
} from './fns/inject-view-transition';
