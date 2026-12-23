import { Component, computed, input } from '@angular/core';

export type DemoHeroTone = 'primary' | 'secondary' | 'accent' | 'info' | 'success';

export interface DemoHeroTag {
  label: string;
  tone?: DemoHeroTone;
}

const TONE_DOT_CLASS: Record<DemoHeroTone, string> = {
  primary: 'bg-primary',
  secondary: 'bg-secondary',
  accent: 'bg-accent',
  info: 'bg-info',
  success: 'bg-success',
};

@Component({
  selector: 'app-demo-hero',
  template: `
    <header class="demo-hero relative text-left py-1">
      <div
        class="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 lg:gap-4"
      >
        <div class="min-w-0 flex-1">
          <!-- Eyebrow Pill (hidden below lg when mobile contextual bar already shows the package name) -->
          <div
            class="items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-bold tracking-wide border border-primary/25 mb-1.5"
            [class.hidden]="hideEyebrowOnMobile()"
            [class.lg:inline-flex]="hideEyebrowOnMobile()"
            [class.inline-flex]="!hideEyebrowOnMobile()"
            data-testid="demo-hero-eyebrow"
          >
            @if (icon()) {
              <span class="text-xs leading-none" aria-hidden="true">{{ icon() }}</span>
            }
            <span>{{ eyebrow() }}</span>
            @if (badge()) {
              <span
                class="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-primary/20 text-base-content border border-primary/35"
              >
                {{ badge() }}
              </span>
            }
          </div>

          <!-- Gradient Display Title -->
          <h1
            class="demo-hero__title text-xl sm:text-2xl lg:text-3xl font-black tracking-tight leading-tight bg-gradient-to-r from-white via-primary to-accent bg-clip-text text-transparent m-0"
          >
            {{ title() }}
          </h1>

          <!-- Concise Subtitle -->
          @if (subtitle()) {
            <p
              class="text-xs sm:text-sm text-base-content/70 leading-snug font-medium mt-1 m-0 max-w-3xl line-clamp-2 sm:line-clamp-1"
            >
              {{ subtitle() }}
            </p>
          }
          <ng-content />
        </div>

        <!-- Single-Row Feature Tags -->
        @if (tags().length > 0) {
          <div
            class="demo-hero__tags flex flex-nowrap items-center gap-1.5 max-w-full lg:max-w-[46%] lg:justify-end shrink-0 py-0.5"
            aria-hidden="true"
            data-testid="demo-hero-tags"
          >
            @for (tag of tags(); track tag.label) {
              <span
                class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold text-base-content/85 bg-base-200/75 border border-base-content/10 whitespace-nowrap shrink-0"
              >
                <span
                  class="w-1.5 h-1.5 rounded-full shrink-0"
                  [class]="dotClass(tag.tone)"
                  aria-hidden="true"
                ></span>
                {{ tag.label }}
              </span>
            }
          </div>
        }
      </div>
    </header>
  `,
  styles: [
    `
      .demo-hero::before {
        content: '';
        position: absolute;
        inset-inline-start: 0;
        top: -1rem;
        width: min(32rem, 90vw);
        height: 6rem;
        background: radial-gradient(
          ellipse at left center,
          color-mix(in oklab, var(--ah-primary) 12%, transparent) 0%,
          color-mix(in oklab, var(--ah-accent) 7%, transparent) 45%,
          transparent 75%
        );
        filter: blur(28px);
        pointer-events: none;
        z-index: 0;
      }

      .demo-hero__tags {
        overflow-x: auto;
        scrollbar-width: none;
      }

      .demo-hero__tags::-webkit-scrollbar {
        display: none;
      }

      @media (forced-colors: active) {
        .demo-hero::before {
          display: none;
        }

        .demo-hero__title {
          background: none;
          color: CanvasText;
          -webkit-text-fill-color: CanvasText;
        }
      }
    `,
  ],
})
export class DemoHeroComponent {
  readonly icon = input<string>('');
  readonly eyebrow = input.required<string>();
  readonly badge = input<string>('');
  readonly title = input.required<string>();
  readonly subtitle = input<string>('');
  readonly tags = input<readonly DemoHeroTag[]>([]);

  protected readonly hideEyebrowOnMobile = computed(() =>
    this.eyebrow().startsWith('@angular-helpers/'),
  );

  protected dotClass(tone: DemoHeroTone = 'primary'): string {
    return TONE_DOT_CLASS[tone];
  }
}
