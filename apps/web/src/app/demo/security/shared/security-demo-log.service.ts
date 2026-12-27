import { Injectable, signal } from '@angular/core';

export interface SecurityDemoLogEntry {
  readonly id: number;
  readonly time: string;
  readonly section: string;
  readonly message: string;
  readonly type: 'info' | 'success' | 'error';
}

@Injectable()
export class SecurityDemoLogService {
  private counter = 0;
  readonly logs = signal<SecurityDemoLogEntry[]>([]);

  log(
    section: string,
    message: string,
    type: SecurityDemoLogEntry['type'] = 'info',
    options?: { readonly maxEntries?: number; readonly isoTime?: boolean },
  ): void {
    const maxEntries = options?.maxEntries ?? 50;
    const time = options?.isoTime
      ? new Date().toISOString().slice(11, 19)
      : new Date().toLocaleTimeString();
    const entry: SecurityDemoLogEntry = {
      id: ++this.counter,
      time,
      section,
      message,
      type,
    };
    this.logs.update((current) => [entry, ...current].slice(0, maxEntries));
  }

  clear(): void {
    this.logs.set([]);
  }
}
