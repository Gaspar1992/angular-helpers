import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from './base/browser-api-base.service';
import type { BatteryInfo, BatteryManager } from '../interfaces/battery.interface';
import type { BrowserCapabilityId } from './browser-capability.service';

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

  isCharging(): boolean {
    return this.getBatteryInfo().charging;
  }

  getLevel(): number {
    return this.getBatteryInfo().level;
  }

  getChargingTime(): number {
    return this.getBatteryInfo().chargingTime;
  }

  getDischargingTime(): number {
    return this.getBatteryInfo().dischargingTime;
  }
}
