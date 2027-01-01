import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, PLATFORM_ID, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WINDOW } from '@angular-helpers/browser-web-apis';
import { injectClipboardCopy } from '../../../shared/utils/clipboard-copy';

@Component({
  selector: 'app-docs-heading-anchor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  host: {
    class: 'contents',
  },
  template: `
    <a
      [routerLink]="[]"
      [fragment]="fragment()"
      queryParamsHandling="preserve"
      [attr.aria-label]="'Copy link to ' + label()"
      (click)="copyPermalink($event)"
      data-testid="heading-permalink"
      class="inline-flex items-center justify-center min-w-6 min-h-6 rounded-md font-mono font-bold text-primary/70 hover:text-primary group-hover:text-primary hover:bg-primary/10 no-underline transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2"
    >
      <span aria-hidden="true">#</span>
    </a>
    @if (copied()) {
      <span
        data-testid="heading-permalink-copied"
        class="order-last inline-flex items-center px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/30 font-mono text-[11px] font-semibold leading-tight select-none shrink-0"
      >
        Copied
      </span>
    } @else if (copyFailed()) {
      <span
        data-testid="heading-permalink-copy-failed"
        class="order-last inline-flex items-center px-2 py-0.5 rounded-full bg-error/15 text-error border border-error/35 font-mono text-[11px] font-semibold leading-tight select-none shrink-0"
      >
        Copy failed
      </span>
    }
    <span class="sr-only" role="status" aria-live="polite">
      {{
        copied()
          ? 'Link to ' + label() + ' copied to clipboard'
          : copyFailed()
            ? 'Failed to copy link to ' + label() + ' to clipboard'
            : ''
      }}
    </span>
  `,
})
export class DocsHeadingAnchorComponent {
  readonly fragment = input.required<string>();
  readonly label = input.required<string>();

  private readonly platformId = inject(PLATFORM_ID);
  private readonly window = inject(WINDOW);
  private readonly clipboardCopy = injectClipboardCopy({ legacy: true, resetMs: 1800 });

  protected readonly copied = this.clipboardCopy.copied;
  protected readonly copyFailed = this.clipboardCopy.copyFailed;

  protected async copyPermalink(event: Event): Promise<void> {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const encodedFragment = encodeURIComponent(this.fragment());
    const loc = this.window?.location;
    if (loc?.hash === `#${encodedFragment}`) {
      event.preventDefault();
    }
    const url = loc
      ? `${loc.origin}${loc.pathname}${loc.search}#${encodedFragment}`
      : `#${encodedFragment}`;

    await this.clipboardCopy.copy({
      text: url,
      successAnnouncement: `Link to ${this.label()} copied to clipboard`,
      failureAnnouncement: `Failed to copy link to ${this.label()} to clipboard`,
    });
  }
}
