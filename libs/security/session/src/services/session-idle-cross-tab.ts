export interface SessionIdleCrossTabConfig {
  /**
   * Channel name used for `BroadcastChannel` and as the `localStorage` fallback key.
   * Default: `'angular-helpers:session-idle'`.
   */
  channelName?: string;
  /**
   * Minimum interval (in milliseconds) between outbound cross-tab activity broadcasts.
   * Default: `1000`.
   */
  throttleMs?: number;
}

export type SessionIdleCrossTabMessageType = 'activity' | 'reset' | 'timeout';

export interface SessionIdleCrossTabMessage {
  readonly type: SessionIdleCrossTabMessageType;
  readonly tabId: string;
  readonly timestamp: number;
  readonly nonce?: number;
}

export const DEFAULT_CROSS_TAB_CHANNEL_NAME = 'angular-helpers:session-idle';
export const DEFAULT_CROSS_TAB_THROTTLE_MS = 1000;

function generateTabId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    // Fall back to timestamp + random string in restricted environments.
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

function isValidCrossTabMessage(value: unknown): value is SessionIdleCrossTabMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const type = candidate['type'];
  if (type !== 'activity' && type !== 'reset' && type !== 'timeout') {
    return false;
  }
  if (typeof candidate['tabId'] !== 'string' || candidate['tabId'].length === 0) {
    return false;
  }
  if (typeof candidate['timestamp'] !== 'number' || !Number.isFinite(candidate['timestamp'])) {
    return false;
  }
  return true;
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof globalThis.window === 'undefined') {
      return null;
    }
    return globalThis.window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Dual-transport cross-tab coordinator for `SessionIdleService`.
 *
 * Uses `BroadcastChannel` when available and automatically falls back to
 * `localStorage` + `window` `storage` events in restricted environments.
 */
export class SessionIdleCrossTabCoordinator {
  readonly tabId: string;
  readonly channelName: string;

  private channel: BroadcastChannel | null = null;
  private channelListener: ((event: MessageEvent) => void) | null = null;
  private storageListener: ((event: StorageEvent) => void) | null = null;
  private useStorageFallback = false;
  private destroyed = false;
  private nonce = 0;

  constructor(
    channelName: string,
    private readonly onMessage: (message: SessionIdleCrossTabMessage) => void,
  ) {
    this.tabId = generateTabId();
    this.channelName = channelName || DEFAULT_CROSS_TAB_CHANNEL_NAME;
    this.initTransport();
  }

  get transport(): 'broadcast-channel' | 'local-storage' | 'none' {
    if (this.channel) {
      return 'broadcast-channel';
    }
    if (this.useStorageFallback) {
      return 'local-storage';
    }
    return 'none';
  }

  broadcast(type: SessionIdleCrossTabMessageType, timestamp: number): void {
    if (this.destroyed) {
      return;
    }

    const message: SessionIdleCrossTabMessage = {
      type,
      tabId: this.tabId,
      timestamp,
      nonce: ++this.nonce,
    };

    if (this.channel) {
      try {
        this.channel.postMessage(message);
      } catch {
        // Ignore postMessage failures (e.g., channel closed externally).
      }
      return;
    }

    if (this.useStorageFallback) {
      const storage = getLocalStorage();
      if (!storage) {
        return;
      }
      try {
        storage.setItem(this.channelName, JSON.stringify(message));
      } catch {
        // Ignore QuotaExceededError / SecurityError in private browsing modes.
      }
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    if (this.channel) {
      try {
        if (this.channelListener) {
          this.channel.removeEventListener('message', this.channelListener);
        }
        this.channel.close();
      } catch {
        // Ignore close errors.
      }
      this.channel = null;
      this.channelListener = null;
    }

    if (this.storageListener) {
      try {
        if (typeof globalThis.window?.removeEventListener === 'function') {
          globalThis.window.removeEventListener('storage', this.storageListener);
        }
      } catch {
        // Ignore listener teardown errors.
      }
      this.storageListener = null;
    }

    this.useStorageFallback = false;
  }

  private initTransport(): void {
    if (this.tryInitBroadcastChannel()) {
      return;
    }
    this.tryInitStorageFallback();
  }

  private tryInitBroadcastChannel(): boolean {
    try {
      if (typeof globalThis.BroadcastChannel !== 'function') {
        return false;
      }
      const channel = new globalThis.BroadcastChannel(this.channelName);
      const listener = (event: MessageEvent): void => {
        this.dispatchIncoming(event.data);
      };
      channel.addEventListener('message', listener);
      this.channel = channel;
      this.channelListener = listener;
      return true;
    } catch {
      return false;
    }
  }

  private tryInitStorageFallback(): void {
    try {
      if (typeof globalThis.window?.addEventListener !== 'function') {
        return;
      }
      const listener = (event: StorageEvent): void => {
        if (event.key !== this.channelName || !event.newValue) {
          return;
        }
        try {
          const parsed: unknown = JSON.parse(event.newValue);
          this.dispatchIncoming(parsed);
        } catch {
          // Ignore malformed payloads written by unrelated code.
        }
      };
      globalThis.window.addEventListener('storage', listener);
      this.storageListener = listener;
      this.useStorageFallback = true;
    } catch {
      this.useStorageFallback = false;
    }
  }

  private dispatchIncoming(payload: unknown): void {
    if (this.destroyed || !isValidCrossTabMessage(payload)) {
      return;
    }
    if (payload.tabId === this.tabId) {
      return;
    }
    this.onMessage(payload);
  }
}
