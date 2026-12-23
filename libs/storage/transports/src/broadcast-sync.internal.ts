import { DestroyRef, inject } from '@angular/core';

const SYNC_CHANNEL_NAME = 'ah_storage_sync';

export interface BroadcastSync {
  notifyWrite(key: string): void;
  notifyDelete(key: string): void;
  subscribe<T>(
    key: string,
    readValue: () => Promise<T | undefined>,
    callback: (value: T) => void,
  ): () => void;
}

export function createBroadcastSync(
  isBrowser: boolean,
  globalWindow: Window | null | undefined,
): BroadcastSync {
  let channel: BroadcastChannel | undefined;

  if (isBrowser && globalWindow && 'BroadcastChannel' in globalWindow) {
    channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    try {
      const destroyRef = inject(DestroyRef, { optional: true });
      destroyRef?.onDestroy(() => channel?.close());
    } catch {
      // Graceful fallback when executed outside Angular injection context
    }
  }

  return {
    notifyWrite(key: string): void {
      channel?.postMessage({ type: 'write', key });
    },
    notifyDelete(key: string): void {
      channel?.postMessage({ type: 'delete', key });
    },
    subscribe<T>(
      key: string,
      readValue: () => Promise<T | undefined>,
      callback: (value: T) => void,
    ): () => void {
      if (!channel) {
        return () => {};
      }

      const listener = (event: MessageEvent) => {
        if (event.data?.key === key) {
          if (event.data.type === 'write') {
            readValue()
              .then((val) => {
                if (val !== undefined) callback(val);
              })
              .catch(() => {});
          } else if (event.data.type === 'delete') {
            callback(undefined as unknown as T);
          }
        }
      };

      channel.addEventListener('message', listener);
      return () => channel.removeEventListener('message', listener);
    },
  };
}
