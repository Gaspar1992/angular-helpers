import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';

export interface StorageQuotaEstimate {
  /** Bytes currently used by the origin (best-effort). */
  usage: number;
  /** Maximum bytes the origin may use (best-effort). */
  quota: number;
  /** Per-storage-type breakdown, when the browser provides it. */
  usageDetails?: Record<string, number>;
}

interface StorageManagerLike {
  estimate?: () => Promise<StorageEstimate>;
  persist?: () => Promise<boolean>;
  persisted?: () => Promise<boolean>;
}

interface NavigatorWithStorageManager {
  storage?: StorageManagerLike;
}

/**
 * Service wrapping `navigator.storage` (StorageManager API). Exposes:
 * - `estimate()`: how much origin storage is in use vs available
 * - `persist()`: ask the browser to make storage persistent (eviction-protected)
 * - `persisted()`: check whether storage is currently persistent
 */
@Injectable()
export class StorageManagerService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'storage-manager';
  }

  /** Returns true when the Storage Manager API (navigator.storage) is available. */
  override isSupported(): boolean {
    if (!this.isBrowserEnvironment()) return false;
    const sm = (this.navigator as unknown as NavigatorWithStorageManager)?.storage;
    return !!sm && typeof sm.estimate === 'function';
  }

  /** Resolves with the origin's storage usage and quota estimate (StorageQuotaEstimate). */
  async estimate(): Promise<StorageQuotaEstimate> {
    this.ensureSupported();
    const sm = (this.navigator as unknown as NavigatorWithStorageManager).storage!;
    const result = await sm.estimate!();
    return {
      usage: result.usage ?? 0,
      quota: result.quota ?? 0,
      usageDetails: (result as StorageEstimate & { usageDetails?: Record<string, number> })
        .usageDetails,
    };
  }

  /** Requests persistent storage for the origin so data is not evicted under storage pressure. */
  async persist(): Promise<boolean> {
    this.ensureSupported();
    const sm = (this.navigator as unknown as NavigatorWithStorageManager).storage!;
    if (typeof sm.persist !== 'function') return false;
    return sm.persist();
  }

  /** Checks whether the origin has already been granted persistent storage. */
  async persisted(): Promise<boolean> {
    this.ensureSupported();
    const sm = (this.navigator as unknown as NavigatorWithStorageManager).storage!;
    if (typeof sm.persisted !== 'function') return false;
    return sm.persisted();
  }

  protected override ensureSupported(): void {
    super.ensureSupported();
    if (!this.isSupported()) {
      throw this.createError(
        'StorageManager API not supported in this browser',
        undefined,
        'NOT_SUPPORTED',
      );
    }
  }
}
