import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BatteryInfo, BatteryManager } from '../interfaces/battery.interface';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

// Battery API is not standardized in TypeScript, so we need this helper interface
interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManager>;
}

@Injectable()
export class BatteryService extends BrowserApiBaseService {
  private batteryManager: BatteryManager | null = null;

  protected override getApiName(): string {
    return 'battery';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'battery';
  }

  /** Initializes the Battery Status API manager and resolves with the initial BatteryInfo snapshot. */
  async initialize(): Promise<BatteryInfo> {
    this.ensureSupported();

    try {
      const nav = this.navigator as NavigatorWithBattery;
      this.batteryManager = await nav.getBattery!();

      const batteryInfo = this.getBatteryInfo();

      return batteryInfo;
    } catch (error) {
      this.logError('Error initializing battery API:', error);
      throw this.createError('Failed to initialize battery API', error);
    }
  }

  /** Returns the latest cached BatteryInfo snapshot (charging state, level, and charge/discharge times). */
  getBatteryInfo(): BatteryInfo {
    if (!this.batteryManager) {
      throw this.createError(
        'Battery service not initialized. Call initialize() first.',
        undefined,
        'NOT_INITIALIZED',
      );
    }

    return {
      charging: this.batteryManager.charging,
      chargingTime: this.batteryManager.chargingTime,
      dischargingTime: this.batteryManager.dischargingTime,
      level: this.batteryManager.level,
    };
  }

  /** Returns an Observable that emits updated BatteryInfo whenever battery status or level changes. */
  watchBatteryInfo(): Observable<BatteryInfo> {
    if (!this.batteryManager) {
      throw this.createError(
        'Battery service not initialized. Call initialize() first.',
        undefined,
        'NOT_INITIALIZED',
      );
    }

    return new Observable<BatteryInfo>((observer) => {
      const updateBatteryInfo = () => {
        observer.next(this.getBatteryInfo());
      };

      // Listen to all battery events
      this.batteryManager!.addEventListener('chargingchange', updateBatteryInfo);
      this.batteryManager!.addEventListener('levelchange', updateBatteryInfo);
      this.batteryManager!.addEventListener('chargingtimechange', updateBatteryInfo);
      this.batteryManager!.addEventListener('dischargingtimechange', updateBatteryInfo);

      // Send initial value
      updateBatteryInfo();

      return () => {
        // Cleanup event listeners
        this.batteryManager!.removeEventListener('chargingchange', updateBatteryInfo);
        this.batteryManager!.removeEventListener('levelchange', updateBatteryInfo);
        this.batteryManager!.removeEventListener('chargingtimechange', updateBatteryInfo);
        this.batteryManager!.removeEventListener('dischargingtimechange', updateBatteryInfo);
      };
    });
  }

  // Direct access to native battery API
  /** Returns the underlying native BatteryManager instance after initialization. */
  getNativeBatteryManager(): BatteryManager {
    if (!this.batteryManager) {
      throw this.createError(
        'Battery service not initialized. Call initialize() first.',
        undefined,
        'NOT_INITIALIZED',
      );
    }
    return this.batteryManager;
  }

  /** Returns whether the device battery is currently charging. */
  isCharging(): boolean {
    return this.getBatteryInfo().charging;
  }

  /** Returns the current battery charge level as a number between 0 and 1. */
  getLevel(): number {
    return this.getBatteryInfo().level;
  }

  /** Returns the remaining time in seconds until the battery is fully charged, or Infinity if not charging. */
  getChargingTime(): number {
    return this.getBatteryInfo().chargingTime;
  }

  /** Returns the remaining time in seconds until the battery is completely discharged, or Infinity if charging. */
  getDischargingTime(): number {
    return this.getBatteryInfo().dischargingTime;
  }
}
