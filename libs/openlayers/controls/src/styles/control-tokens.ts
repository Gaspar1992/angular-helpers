/**
 * Shared CSS custom property tokens with WCAG 2.2 AA fallback values for
 * `@angular-helpers/openlayers/controls`.
 *
 * Consumers can override any `--ol-control-*` custom property on a parent
 * container without importing an extra stylesheet. Every token includes a
 * WCAG AA compliant default fallback so controls remain legible over both
 * light (`#ffffff`) and dark (`#111111`) map tiles.
 */
export const OL_CONTROL_TOKENS = {
  bg: 'var(--ol-control-bg, rgba(255, 255, 255, 0.95))',
  bgHover: 'var(--ol-control-bg-hover, rgba(255, 255, 255, 1))',
  color: 'var(--ol-control-color, #333333)',
  mutedColor: 'var(--ol-control-muted-color, #555555)',
  activeColor: 'var(--ol-control-active-color, #1d4ed8)',
  activeBg: 'var(--ol-control-active-bg, rgba(29, 78, 216, 0.12))',
  activeBgHover: 'var(--ol-control-active-bg-hover, rgba(29, 78, 216, 0.18))',
  itemHoverBg: 'var(--ol-control-item-hover-bg, rgba(0, 0, 0, 0.05))',
  borderColor: 'var(--ol-control-border-color, rgba(0, 0, 0, 0.08))',
  controlBorder: 'var(--ol-control-input-border, #767676)',
  sliderTrack: 'var(--ol-control-slider-track, #767676)',
  focusRing: 'var(--ol-control-focus-ring, #0b57d0)',
  focusHalo: 'var(--ol-control-focus-halo, #ffffff)',
  shadow: 'var(--ol-control-shadow, 0 1px 4px rgba(0, 0, 0, 0.3))',
  badgeBg: 'var(--ol-control-badge-bg, rgba(0, 0, 0, 0.06))',
  badgeColor: 'var(--ol-control-badge-color, #555555)',
  badgeVectorBg: 'var(--ol-control-badge-vector-bg, rgba(59, 130, 246, 0.12))',
  badgeVectorColor: 'var(--ol-control-badge-vector-color, #1d4ed8)',
  badgeTileBg: 'var(--ol-control-badge-tile-bg, rgba(34, 197, 94, 0.12))',
  badgeTileColor: 'var(--ol-control-badge-tile-color, #166534)',
  badgeImageBg: 'var(--ol-control-badge-image-bg, rgba(245, 158, 11, 0.12))',
  badgeImageColor: 'var(--ol-control-badge-image-color, #92400e)',
} as const;
