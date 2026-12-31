import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
} from '@angular/core';
import { outputFromObservable } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { OlInteractionService } from '../services/interaction.service';
import type { AccessibleInteractionConfig } from '../models/interaction.types';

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
  private destroyRef = inject(DestroyRef);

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
    effect(() => {
      if (this.active()) {
        this.interactionService.enableModify(this.id(), {
          source: this.source(),
          snapTolerance: this.snapTolerance(),
          accessibility: this.accessibility(),
        });
      } else {
        this.interactionService.disableInteraction(this.id());
      }
    });

    this.destroyRef.onDestroy(() => {
      this.interactionService.disableInteraction(this.id());
    });
  }
}
