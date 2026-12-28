import { DestroyRef, Directive, inject, input, output, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ClipboardService } from '../services/clipboard.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';

@Directive({
  selector: '[copyButton]',
  exportAs: 'copyButton',
  host: {
    '(click)': 'onClick()',
    '[attr.data-copied]': "copied() ? 'true' : null",
  },
})
export class CopyButtonDirective {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly clipboardService = inject(ClipboardService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);

  readonly copyText = input<string>('');
  readonly copySuccessMessage = input<string>('Copied to clipboard');
  readonly copyErrorMessage = input<string>('Failed to copy to clipboard');
  readonly copiedDuring = input<number>(1500);
  readonly legacy = input<boolean>(false);

  private readonly _copied = signal<boolean>(false);
  readonly copied = this._copied.asReadonly();
  readonly copiedChange = output<boolean>();

  private readonly isBrowser = isPlatformBrowser(this.platformId);
  private resetTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.clearResetTimer();
    });
  }

  async onClick(): Promise<void> {
    const text = this.copyText();
    if (!this.isBrowser || !text) return;

    try {
      await (this.legacy()
        ? this.clipboardService.writeText(text, { legacy: true })
        : this.clipboardService.writeText(text));
      if (this.destroyed) return;
      this.liveAnnouncer.announce(this.copySuccessMessage());
      this._copied.set(true);
      this.copiedChange.emit(true);
      this.clearResetTimer();
      this.resetTimer = setTimeout(
        () => {
          this.resetTimer = null;
          if (this.destroyed) return;
          this._copied.set(false);
          this.copiedChange.emit(false);
        },
        Math.max(0, this.copiedDuring()),
      );
    } catch {
      if (this.destroyed) return;
      this.liveAnnouncer.announce(this.copyErrorMessage());
    }
  }

  private clearResetTimer(): void {
    if (this.resetTimer !== null) {
      clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }
  }
}
