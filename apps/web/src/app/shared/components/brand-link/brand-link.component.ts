import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-brand-link',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, NgOptimizedImage],
  template: `
    @if (variant() === 'demo') {
      <a
        routerLink="/"
        class="demo-logo-link group shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:rounded-lg"
        [attr.aria-label]="ariaLabel()"
      >
        <div class="demo-logo-icon" aria-hidden="true">
          <span class="text-xl" aria-hidden="true">⚡</span>
        </div>
        <span
          class="hidden xl:inline font-black text-base tracking-tighter text-base-content group-hover:text-primary transition-colors whitespace-nowrap"
        >
          Angular Helpers
        </span>
      </a>
    } @else {
      <a
        routerLink="/"
        class="flex items-center gap-2 min-h-11 min-w-11 shrink-0 no-underline text-base-content transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-primary focus-visible:rounded-sm"
        [attr.aria-label]="ariaLabel()"
      >
        <img
          ngSrc="icon.webp"
          alt=""
          width="28"
          height="28"
          priority
          class="object-contain shrink-0"
          aria-hidden="true"
        />
        <span class="font-bold text-[0.9rem] sm:text-base tracking-[-0.02em] whitespace-nowrap"
          >Angular Helpers</span
        >
      </a>
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }

      .demo-logo-link {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        text-decoration: none;
        transition: transform 150ms ease;
      }

      .demo-logo-link:active {
        transform: scale(0.95);
      }

      .demo-logo-icon {
        padding: 0.25rem;
        background: var(--ah-primary-dim);
        border-radius: var(--ah-radius-lg);
        border: 1px solid color-mix(in oklab, var(--ah-primary), transparent 70%);
        box-shadow: 0 0 12px color-mix(in oklab, var(--ah-primary), transparent 80%);
        transition:
          border-color 150ms ease,
          box-shadow 150ms ease;
      }

      .demo-logo-link:hover .demo-logo-icon {
        border-color: color-mix(in oklab, var(--ah-primary), transparent 40%);
        box-shadow: 0 0 20px color-mix(in oklab, var(--ah-primary), transparent 60%);
      }
    `,
  ],
})
export class BrandLinkComponent {
  readonly variant = input<'nav' | 'demo'>('nav');
  readonly ariaLabel = input<string>('Angular Helpers home');
}
