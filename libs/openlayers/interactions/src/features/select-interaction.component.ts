import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  untracked,
} from '@angular/core';
import { outputFromObservable, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { OlInteractionService } from '../services/interaction.service';
import type {
  AccessibleInteractionConfig,
  SelectConfig,
  SelectHoverEvent,
} from '../models/interaction.types';

/**
 * Declarative component to configure an OpenLayers Select Interaction.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'ol-select-interaction',
  template: '',
})
export class OlSelectInteractionComponent {
  private interactionService = inject(OlInteractionService);
  private destroyRef = inject(DestroyRef);

  id = input.required<string>();
  layers = input<string[]>();
  multi = input<boolean>();
  hitTolerance = input<number>();
  condition = input<'click' | 'pointerMove'>();
  accessibility = input<AccessibleInteractionConfig>();
  active = input<boolean>(true);

  private selectFiltered$ = this.interactionService.select$.pipe(
    filter((e) => e.interactionId === this.id()),
  );

  selectEvent = outputFromObservable(this.selectFiltered$);
  hoverEvent = output<SelectHoverEvent>();

  constructor() {
    this.interactionService.hover$
      .pipe(
        filter((e) => e.interactionId === this.id()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => {
        this.hoverEvent.emit(event);
      });

    effect((onCleanup) => {
      const id = this.id();
      if (this.active()) {
        const config: SelectConfig = {
          layers: this.layers(),
          multi: this.multi(),
          hitTolerance: this.hitTolerance(),
          condition: this.condition(),
          accessibility: this.accessibility(),
        };
        const handle = untracked(() => this.interactionService.enableSelect(id, config));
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
