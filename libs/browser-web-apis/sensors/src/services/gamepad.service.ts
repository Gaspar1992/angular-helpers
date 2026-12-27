import { inject, Injectable, NgZone } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

import {
  type GamepadState,
  gamepadSnapshot,
  gamepadConnectionStream,
  gamepadPollStream,
} from '../utils/gamepad.utils';

export type { GamepadState };

@Injectable()
export class GamepadService extends BrowserApiBaseService {
  private readonly ngZone = inject(NgZone, { optional: true });

  protected override getApiName(): string {
    return 'gamepad';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'gamepad';
  }

  /** Returns the current GamepadState for the gamepad at the given index, or null if not connected. */
  getSnapshot(index: number): GamepadState | null {
    if (!this.isSupported()) return null;
    return gamepadSnapshot(index);
  }

  /** Returns an array of GamepadState objects for all currently connected gamepads. */
  getConnectedGamepads(): GamepadState[] {
    if (!this.isSupported()) return [];
    return this.navigator
      .getGamepads()
      .filter((gp): gp is Gamepad => gp !== null)
      .map((gp) => ({
        id: gp.id,
        index: gp.index,
        connected: gp.connected,
        buttons: gp.buttons.map((b) => ({ pressed: b.pressed, value: b.value })),
        axes: Array.from(gp.axes),
        timestamp: gp.timestamp,
      }));
  }

  /** Emits an event whenever a gamepad is connected or disconnected. */
  watchConnections(): Observable<{ gamepad: GamepadState; type: 'connected' | 'disconnected' }> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('Gamepad API not supported')));
    }
    return gamepadConnectionStream();
  }

  /** Polls the gamepad at the given index at the specified interval and emits GamepadState updates. */
  poll(index: number, intervalMs = 16): Observable<GamepadState> {
    if (!this.isSupported()) {
      return new Observable((o) => o.error(new Error('Gamepad API not supported')));
    }
    return gamepadPollStream(index, intervalMs, this.ngZone);
  }
}
