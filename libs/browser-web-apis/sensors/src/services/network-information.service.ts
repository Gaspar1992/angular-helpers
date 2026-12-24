import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

import { getNetworkSnapshot, networkInformationStream } from '../utils/network-information.utils';

export type ConnectionType =
  | 'bluetooth'
  | 'cellular'
  | 'ethernet'
  | 'none'
  | 'wifi'
  | 'wimax'
  | 'other'
  | 'unknown';

export type EffectiveConnectionType = 'slow-2g' | '2g' | '3g' | '4g';

export interface NetworkInformation {
  type?: ConnectionType;
  effectiveType?: EffectiveConnectionType;
  downlink?: number;
  downlinkMax?: number;
  rtt?: number;
  saveData?: boolean;
  online: boolean;
}

@Injectable()
export class NetworkInformationService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'network-information';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'networkInformation';
  }

  /** Returns a point-in-time NetworkInformation snapshot of connection type, downlink, RTT, and save-data status. */
  getSnapshot(): NetworkInformation {
    return this.isBrowserEnvironment() ? getNetworkSnapshot() : { online: true };
  }

  /** Emits updated NetworkInformation snapshots whenever the browser's network connection properties change. */
  watch(): Observable<NetworkInformation> {
    return networkInformationStream();
  }

  get isOnline(): boolean {
    return this.isBrowserEnvironment() ? (this.navigator?.onLine ?? true) : true;
  }
}
