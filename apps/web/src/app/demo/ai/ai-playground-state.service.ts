import { Injectable, signal } from '@angular/core';

/**
 * Component-scoped state service provided by `AiDemoComponent` so sibling
 * playground widgets can share live context window metrics without coupling
 * standalone `/docs/ai` embeds.
 */
@Injectable()
export class AiPlaygroundStateService {
  private readonly _contextUsage = signal<number | null>(null);
  private readonly _contextWindow = signal<number | null>(null);

  readonly contextUsage = this._contextUsage.asReadonly();
  readonly contextWindow = this._contextWindow.asReadonly();

  updateContextMetrics(usage: number | null, windowSize: number | null): void {
    this._contextUsage.set(usage);
    this._contextWindow.set(windowSize);
  }

  resetContextMetrics(): void {
    this._contextUsage.set(null);
    this._contextWindow.set(null);
  }
}
