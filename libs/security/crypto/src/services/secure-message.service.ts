import {
  DestroyRef,
  DOCUMENT,
  Injectable,
  NgZone,
  type Signal,
  signal,
  inject,
  PLATFORM_ID,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Observable, Subject } from 'rxjs';
import { WebCryptoService } from './web-crypto.service';

export interface SecureMessageConfig {
  allowedOrigins: string[];
  signingKey: CryptoKey;
}

export interface SecureMessage<T = unknown> {
  data: T;
  origin: string;
  timestamp: number;
}

/** @internal */
interface SignedEnvelope {
  __signed: true;
  payload: unknown;
  timestamp: number;
  nonce: string;
  signature: string;
}

/** @internal */
interface NonceExpiryEntry {
  nonce: string;
  expiresAt: number;
}

const REPLAY_WINDOW_MS = 30_000;
const MAX_FUTURE_SKEW_MS = 5_000;

@Injectable({
  providedIn: 'root',
})
export class SecureMessageService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly document = inject(DOCUMENT);
  private readonly crypto = inject(WebCryptoService, { optional: true }) ?? new WebCryptoService();
  private readonly ngZone = inject(NgZone, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.destroyRef.onDestroy(() => this.destroy());
  }

  private config: SecureMessageConfig | null = null;
  private readonly _lastMessage = signal<SecureMessage | null>(null);
  private readonly _messages$ = new Subject<SecureMessage>();
  private readonly seenNonces = new Map<string, number>();
  private readonly nonceExpiryHeap: NonceExpiryEntry[] = [];
  private messageHandler: ((event: MessageEvent) => void) | null = null;

  private get targetWindow(): Window & typeof globalThis {
    return this.document.defaultView as Window & typeof globalThis;
  }

  /** Returns a new HMAC-SHA-256 CryptoKey ready to use in `configure()`. */
  generateChannelKey(): Promise<CryptoKey> {
    return this.crypto.generateHmacKey('HMAC-SHA-256');
  }

  /**
   * Configures the service with a signing key and allowed origins.
   * Starts listening for incoming messages.
   */
  configure(config: SecureMessageConfig): void {
    this.destroy();
    this.config = config;

    if (!isPlatformBrowser(this.platformId)) return;

    const handler = (event: MessageEvent) => {
      void this.handleMessage(event).catch(() => {});
    };
    this.messageHandler = handler;

    if (this.ngZone) {
      this.ngZone.runOutsideAngular(() => {
        this.targetWindow.addEventListener('message', handler);
      });
    } else {
      this.targetWindow.addEventListener('message', handler);
    }
  }

  /**
   * Signs and sends a payload to a target window.
   * @throws if `targetOrigin` is `'*'`
   */
  async send<T>(target: Window, payload: T, targetOrigin: string): Promise<void> {
    if (targetOrigin === '*') {
      throw new Error('SecureMessageService: targetOrigin must be an explicit origin, not "*".');
    }

    if (!this.config) {
      throw new Error('SecureMessageService: call configure() before send().');
    }

    const timestamp = Date.now();
    const nonce = this.targetWindow.crypto.randomUUID();
    const body = { payload, timestamp, nonce };
    const signature = await this.crypto.sign(this.config.signingKey, JSON.stringify(body));

    const envelope: SignedEnvelope = { __signed: true, ...body, signature };
    target.postMessage(envelope, targetOrigin);
  }

  /** Observable of verified incoming messages. */
  messages$<T = unknown>(): Observable<SecureMessage<T>> {
    return this._messages$.asObservable() as Observable<SecureMessage<T>>;
  }

  /** Signal with the last verified incoming message (null before first message). */
  lastMessage<T = unknown>(): Signal<SecureMessage<T> | null> {
    return this._lastMessage as Signal<SecureMessage<T> | null>;
  }

  /** Removes the window listener and clears internal state. */
  destroy(): void {
    if (this.messageHandler && isPlatformBrowser(this.platformId)) {
      this.targetWindow.removeEventListener('message', this.messageHandler);
      this.messageHandler = null;
    }
    this.seenNonces.clear();
    this.nonceExpiryHeap.length = 0;
    this.config = null;
  }

  private pushNonceExpiry(entry: NonceExpiryEntry): void {
    const heap = this.nonceExpiryHeap;
    heap.push(entry);
    let index = heap.length - 1;
    while (index > 0) {
      const parentIndex = (index - 1) >> 1;
      if (heap[parentIndex].expiresAt <= heap[index].expiresAt) break;
      const tmp = heap[parentIndex];
      heap[parentIndex] = heap[index];
      heap[index] = tmp;
      index = parentIndex;
    }
  }

  private popNonceExpiry(): NonceExpiryEntry | undefined {
    const heap = this.nonceExpiryHeap;
    const last = heap.pop();
    if (!last) return undefined;
    if (heap.length === 0) return last;

    const root = heap[0];
    heap[0] = last;
    let index = 0;
    const length = heap.length;
    const half = length >> 1;
    while (index < half) {
      const left = (index << 1) + 1;
      const right = left + 1;
      let smallest = index;
      if (heap[left].expiresAt < heap[smallest].expiresAt) {
        smallest = left;
      }
      if (right < length && heap[right].expiresAt < heap[smallest].expiresAt) {
        smallest = right;
      }
      if (smallest === index) break;
      const tmp = heap[index];
      heap[index] = heap[smallest];
      heap[smallest] = tmp;
      index = smallest;
    }
    return root;
  }

  private pruneExpiredNonces(now: number): void {
    while (this.nonceExpiryHeap.length > 0 && now > this.nonceExpiryHeap[0].expiresAt) {
      const entry = this.popNonceExpiry();
      if (entry && this.seenNonces.get(entry.nonce) === entry.expiresAt) {
        this.seenNonces.delete(entry.nonce);
      }
    }
  }

  private async handleMessage(event: MessageEvent): Promise<void> {
    if (!this.config) return;

    // 1. Origin whitelist
    if (!this.config.allowedOrigins.includes(event.origin)) return;

    // 2. Envelope shape
    const env = event.data as Partial<SignedEnvelope>;
    if (env?.__signed !== true) return;

    const { payload, timestamp, nonce, signature } = env;
    if (payload === undefined || !timestamp || !nonce || !signature) return;

    // 3. Replay window & nonce deduplication (defer pruning until after HMAC verification)
    const now = Date.now();
    const age = now - timestamp;
    if (age > REPLAY_WINDOW_MS || age < -MAX_FUTURE_SKEW_MS) return;

    const existingExpiry = this.seenNonces.get(nonce);
    if (existingExpiry !== undefined && now <= existingExpiry) return;

    // 4. Signature verification
    const body = { payload, timestamp, nonce };
    const valid = await this.crypto.verify(this.config.signingKey, JSON.stringify(body), signature);
    if (!valid) return;

    this.pruneExpiredNonces(now);
    const recheckedExpiry = this.seenNonces.get(nonce);
    if (recheckedExpiry !== undefined && now <= recheckedExpiry) return;

    const expiresAt = timestamp + REPLAY_WINDOW_MS;
    this.seenNonces.set(nonce, expiresAt);
    this.pushNonceExpiry({ nonce, expiresAt });

    // 5. Emit verified message
    const message: SecureMessage = { data: payload, origin: event.origin, timestamp };
    const emit = () => {
      this._lastMessage.set(message);
      this._messages$.next(message);
    };
    if (this.ngZone) {
      this.ngZone.run(emit);
    } else {
      emit();
    }
  }
}
