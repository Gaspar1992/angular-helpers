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
import type { AccessibleInteractionConfig, ModifyConfig } from '../models/interaction.types';

/**
 * Declarative component to configure an OpenLayers Modify Interaction.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-modify-interaction',
  template: '',
})
export class OlModifyInteractionComponent {
  private interactionService = inject(OlInteractionService);

  id = input.required<string>();
  source = input<string>();
  snapTolerance = input<number>();
  accessibility = input<AccessibleInteractionConfig>();
  active = input<boolean>(true);

  private modifyFiltered$ = this.interactionService.modify$.pipe(
    filter((e) => e.interactionId === this.id()),
  );

  modifyEvent = outputFromObservable(this.modifyFiltered$);

  constructor() {
    effect((onCleanup) => {
      const id = this.id();
      if (this.active()) {
        const config: ModifyConfig = {
          source: this.source(),
          snapTolerance: this.snapTolerance(),
          accessibility: this.accessibility(),
        };
        const handle = untracked(() => this.interactionService.enableModify(id, config));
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
