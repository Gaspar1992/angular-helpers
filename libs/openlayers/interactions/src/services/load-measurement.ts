import type { MeasurementInteractionImpl } from './measurement-interaction.impl';

/**
 * Lazily loads the measurement interaction controller on demand so `ol/interaction/Draw`
 * is split into a separate chunk and excluded from initial route bundles.
 */
export function loadMeasurementInteractionService(): Promise<typeof MeasurementInteractionImpl> {
  return import('./measurement-interaction.impl').then((m) => m.MeasurementInteractionImpl);
}
