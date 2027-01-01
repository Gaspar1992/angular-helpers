import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { outputFromObservable } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { OlInteractionService } from '../services/interaction.service';
import type { AccessibleInteractionConfig, DrawConfig } from '../models/interaction.types';

/**
 * Declarative component to configure an OpenLayers Draw Interaction.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-draw-interaction',
  template: '',
})
export class OlDrawInteractionComponent {
  private interactionService = inject(OlInteractionService);

  id = input.required<string>();
  type = input.required<DrawConfig['type']>();
  source = input<string>();
  freehand = input<boolean>();
  snapTolerance = input<number>();
  accessibility = input<AccessibleInteractionConfig>();
  active = input<boolean>(true);

  private drawStartFiltered$ = this.interactionService.drawStart$.pipe(
    filter((e) => e.interactionId === this.id()),
  );

  private drawEndFiltered$ = this.interactionService.drawEnd$.pipe(
    filter((e) => e.interactionId === this.id()),
  );

  drawStart = outputFromObservable(this.drawStartFiltered$);
  drawEnd = outputFromObservable(this.drawEndFiltered$);

  constructor() {
    effect((onCleanup) => {
      const id = this.id();
      if (this.active()) {
        const config: DrawConfig = {
          type: this.type(),
          source: this.source(),
          freehand: this.freehand(),
          snapTolerance: this.snapTolerance(),
          accessibility: this.accessibility(),
        };
        const handle = untracked(() => this.interactionService.enableDraw(id, config));
        onCleanup(() => {
          untracked(() => {
            if (handle?.cleanup) {
              handle.cleanup();
            } else {
              this.interactionService.disableInteraction(id);
            }
          });
        });
      } else {
        untracked(() => {
          this.interactionService.disableInteraction(id);
        });
      }
    });
  }
}
