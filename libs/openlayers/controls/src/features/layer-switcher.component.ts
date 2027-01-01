// OlLayerSwitcherComponent - UI control for managing layer visibility

import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  input,
  type OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { LayerSwitcherItem } from '../models/layer-switcher.types';
import { OL_CONTROL_TOKENS } from '../styles/control-tokens';

/**
 * A reusable layer switcher control that displays all layers
 * and allows toggling their visibility.
 *
 * @usageNotes
 * ```html
 * <ol-layer-switcher
 *   position="top-right"
 *   [layers]="layerItems()"
 *   [collapsible]="true"
 *   [showOpacity]="true"
 *   (visibilityChange)="onVisibilityChange($event)"
 *   (opacityChange)="onOpacityChange($event)">
 * </ol-layer-switcher>
 * ```
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-layer-switcher',
  host: {
    '(keydown.escape)': 'onEscape($event)',
  },
  template: `
    <div
      class="ol-layer-switcher"
      [class.collapsed]="isCollapsed()"
      [class.ol-layer-switcher--top-left]="position() === 'top-left'"
      [class.ol-layer-switcher--top-right]="position() === 'top-right'"
      [class.ol-layer-switcher--bottom-left]="position() === 'bottom-left'"
      [class.ol-layer-switcher--bottom-right]="position() === 'bottom-right'"
    >
      <button
        #toggleButton
        type="button"
        class="ol-layer-switcher__toggle"
        (click)="toggleCollapsed()"
        [attr.aria-expanded]="!isCollapsed()"
        aria-label="Layers"
      >
        <span class="ol-layer-switcher__icon"
          ><svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
            <polyline points="2 17 12 22 22 17"></polyline>
            <polyline points="2 12 12 17 22 12"></polyline></svg
        ></span>
        <span class="ol-layer-switcher__title">Layers</span>
      </button>

      @if (!isCollapsed()) {
        <div class="ol-layer-switcher__panel">
          @if (layers(); as layerList) {
            @if (layerList.length === 0) {
              <div class="ol-layer-switcher__empty">No layers</div>
            } @else {
              <ul class="ol-layer-switcher__list">
                @for (layer of layerList; track layer.id) {
                  <li class="ol-layer-switcher__item">
                    <label class="ol-layer-switcher__label">
                      <input
                        type="checkbox"
                        [checked]="layer.visible"
                        (change)="toggleLayer(layer.id)"
                        class="ol-layer-switcher__checkbox"
                      />
                      <span class="ol-layer-switcher__name">{{ layer.id }}</span>
                      <span
                        class="ol-layer-switcher__type"
                        [class.ol-layer-switcher__type--vector]="layer.type === 'vector'"
                        [class.ol-layer-switcher__type--tile]="layer.type === 'tile'"
                        [class.ol-layer-switcher__type--image]="layer.type === 'image'"
                      >
                        {{ layer.type }}
                      </span>
                    </label>

                    @if (showOpacity()) {
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.1"
                        [value]="layer.opacity"
                        (input)="setOpacity(layer.id, $event)"
                        class="ol-layer-switcher__opacity"
                        [attr.aria-label]="layer.id + ' opacity'"
                      />
                    }
                  </li>
                }
              </ul>
            }
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }

      .ol-layer-switcher {
        position: absolute;
        background: ${OL_CONTROL_TOKENS.bg};
        color: ${OL_CONTROL_TOKENS.color};
        border-radius: 4px;
        border: none;
        box-shadow: ${OL_CONTROL_TOKENS.shadow};
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 13px;
        min-width: 36px;
        z-index: 10;
        transition: all 0.2s ease;
      }

      .ol-layer-switcher--top-left {
        top: 0.5em;
        left: 0.5em;
      }

      .ol-layer-switcher--top-right {
        top: 10em;
        right: 0.5em;
      }

      .ol-layer-switcher--bottom-left {
        bottom: 0.5em;
        left: 0.5em;
      }

      .ol-layer-switcher--bottom-right {
        bottom: 0.5em;
        right: 0.5em;
      }

      .ol-layer-switcher.collapsed {
        min-width: auto;
      }

      .ol-layer-switcher__toggle {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 8px;
        background: transparent;
        color: ${OL_CONTROL_TOKENS.color};
        border: none;
        border-bottom: 1px solid ${OL_CONTROL_TOKENS.borderColor};
        border-radius: 4px 4px 0 0;
        cursor: pointer;
        width: 100%;
        font-size: 13px;
        font-weight: 600;
        transition: background 0.15s ease;
        min-height: 36px;
      }

      .ol-layer-switcher.collapsed .ol-layer-switcher__toggle {
        border-bottom: none;
        border-radius: 4px;
        padding: 4px 6px;
        justify-content: center;
      }

      .ol-layer-switcher__toggle:hover {
        background: ${OL_CONTROL_TOKENS.itemHoverBg};
      }

      .ol-layer-switcher__toggle:focus-visible,
      .ol-layer-switcher__checkbox:focus-visible,
      .ol-layer-switcher__opacity:focus-visible {
        outline: 2px solid ${OL_CONTROL_TOKENS.focusRing};
        outline-offset: 2px;
        box-shadow: 0 0 0 2px ${OL_CONTROL_TOKENS.focusHalo};
      }

      .ol-layer-switcher__icon {
        font-size: 14px;
        line-height: 1;
      }

      .ol-layer-switcher__title {
        font-weight: 600;
        font-size: 12px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }

      .ol-layer-switcher.collapsed .ol-layer-switcher__title,
      .ol-layer-switcher.collapsed .ol-layer-switcher__panel {
        display: none;
      }

      .ol-layer-switcher__panel {
        padding: 6px;
        max-height: 300px;
        overflow-y: auto;
      }

      .ol-layer-switcher__empty {
        padding: 12px;
        color: ${OL_CONTROL_TOKENS.mutedColor};
        text-align: center;
        font-style: italic;
        font-size: 12px;
      }

      .ol-layer-switcher__list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .ol-layer-switcher__item {
        padding: 5px 8px;
        border-radius: 3px;
        transition: background 0.15s ease;
      }

      .ol-layer-switcher__item:hover {
        background: ${OL_CONTROL_TOKENS.itemHoverBg};
      }

      .ol-layer-switcher__label {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        font-size: 12px;
        min-height: 24px;
      }

      .ol-layer-switcher__checkbox {
        cursor: pointer;
        accent-color: ${OL_CONTROL_TOKENS.activeColor};
      }

      .ol-layer-switcher__name {
        flex: 1;
        font-weight: 500;
        color: ${OL_CONTROL_TOKENS.color};
        font-size: 12px;
      }

      .ol-layer-switcher__type {
        font-size: 9px;
        padding: 2px 5px;
        border-radius: 3px;
        font-weight: 700;
        text-transform: uppercase;
        background: ${OL_CONTROL_TOKENS.badgeBg};
        color: ${OL_CONTROL_TOKENS.badgeColor};
        letter-spacing: 0.3px;
      }

      .ol-layer-switcher__type--vector {
        background: ${OL_CONTROL_TOKENS.badgeVectorBg};
        color: ${OL_CONTROL_TOKENS.badgeVectorColor};
      }

      .ol-layer-switcher__type--tile {
        background: ${OL_CONTROL_TOKENS.badgeTileBg};
        color: ${OL_CONTROL_TOKENS.badgeTileColor};
      }

      .ol-layer-switcher__type--image {
        background: ${OL_CONTROL_TOKENS.badgeImageBg};
        color: ${OL_CONTROL_TOKENS.badgeImageColor};
      }

      .ol-layer-switcher__opacity {
        -webkit-appearance: none;
        appearance: none;
        display: block;
        width: 100%;
        min-height: 24px;
        height: 24px;
        margin: 0;
        margin-top: 4px;
        padding: 0;
        background: transparent;
        cursor: pointer;
      }

      .ol-layer-switcher__opacity::-webkit-slider-runnable-track {
        height: 4px;
        border: none;
        border-radius: 2px;
        background: ${OL_CONTROL_TOKENS.sliderTrack};
      }

      .ol-layer-switcher__opacity::-moz-range-track {
        height: 4px;
        border: none;
        border-radius: 2px;
        background: ${OL_CONTROL_TOKENS.sliderTrack};
      }

      .ol-layer-switcher__opacity::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 16px;
        height: 16px;
        margin-top: -6px;
        box-sizing: border-box;
        border: 2px solid ${OL_CONTROL_TOKENS.focusHalo};
        border-radius: 50%;
        background: ${OL_CONTROL_TOKENS.activeColor};
        box-shadow: ${OL_CONTROL_TOKENS.shadow};
        cursor: pointer;
        transition:
          background 0.15s ease,
          transform 0.15s ease;
      }

      .ol-layer-switcher__opacity::-webkit-slider-thumb:hover {
        background: ${OL_CONTROL_TOKENS.focusRing};
        transform: scale(1.15);
      }

      .ol-layer-switcher__opacity::-moz-range-thumb {
        width: 16px;
        height: 16px;
        box-sizing: border-box;
        border: 2px solid ${OL_CONTROL_TOKENS.focusHalo};
        border-radius: 50%;
        background: ${OL_CONTROL_TOKENS.activeColor};
        box-shadow: ${OL_CONTROL_TOKENS.shadow};
        cursor: pointer;
        transition:
          background 0.15s ease,
          transform 0.15s ease;
      }

      .ol-layer-switcher__opacity::-moz-range-thumb:hover {
        background: ${OL_CONTROL_TOKENS.focusRing};
        transform: scale(1.15);
      }

      @media (forced-colors: active) {
        .ol-layer-switcher__opacity::-webkit-slider-runnable-track {
          background: CanvasText;
        }

        .ol-layer-switcher__opacity::-moz-range-track {
          background: CanvasText;
        }

        .ol-layer-switcher__opacity::-webkit-slider-thumb {
          background: Highlight;
          border: 1px solid ButtonBorder;
        }

        .ol-layer-switcher__opacity::-moz-range-thumb {
          background: Highlight;
          border: 1px solid ButtonBorder;
        }
      }
    `,
  ],
})
export class OlLayerSwitcherComponent implements OnInit {
  position = input<'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'>('top-right');
  layers = input<LayerSwitcherItem[]>([]);
  collapsible = input<boolean>(true);
  showOpacity = input<boolean>(false);
  startCollapsed = input<boolean>(true);

  visibilityChange = output<{ id: string; visible: boolean }>();
  opacityChange = output<{ id: string; opacity: number }>();

  private toggleButton = viewChild<ElementRef<HTMLButtonElement>>('toggleButton');

  protected isCollapsed = signal(true);

  ngOnInit(): void {
    this.isCollapsed.set(this.startCollapsed());
  }

  onEscape(event: Event): void {
    if (!this.isCollapsed() && this.collapsible()) {
      event.stopPropagation();
      this.isCollapsed.set(true);
      this.toggleButton()?.nativeElement.focus();
    }
  }

  toggleCollapsed(): void {
    if (this.collapsible()) {
      this.isCollapsed.update((v: boolean) => !v);
    }
  }

  toggleLayer(id: string): void {
    const layer = this.layers().find((l) => l.id === id);
    if (layer) {
      this.visibilityChange.emit({ id, visible: !layer.visible });
    }
  }

  setOpacity(id: string, event: Event): void {
    const value = (event.target as HTMLInputElement).valueAsNumber;
    this.opacityChange.emit({ id, opacity: value });
  }
}
