import { Component, input } from '@angular/core';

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
    <header class="demo-hero text-center relative pt-2 pb-2">
      <div class="relative z-10 flex flex-col items-center">
        <!-- Eyebrow Pill -->
        <div
          class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-bold tracking-wide border border-primary/25 mb-4"
        >
          @if (icon()) {
            <span class="text-sm leading-none" aria-hidden="true">{{ icon() }}</span>
          }
          <span>{{ eyebrow() }}</span>
          @if (badge()) {
            <span
              class="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-primary/20 text-base-content border border-primary/35"
            >
              {{ badge() }}
            </span>
          }
        </div>

        <!-- Gradient Display Title -->
        <h1
          class="demo-hero__title text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight bg-gradient-to-r from-white via-primary to-accent bg-clip-text text-transparent pb-1.5 m-0 mb-3 max-w-4xl"
        >
          {{ title() }}
        </h1>

        <!-- Subtitle -->
        @if (subtitle()) {
          <p
            class="text-sm sm:text-base lg:text-lg text-base-content/70 max-w-2xl mx-auto leading-relaxed font-medium m-0"
          >
            {{ subtitle() }}
          </p>
        }
        <ng-content />

        <!-- Feature Tags -->
        @if (tags().length > 0) {
          <div class="flex flex-wrap gap-2 justify-center mt-5" aria-hidden="true">
            @for (tag of tags(); track tag.label) {
              <span
                class="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold text-base-content/85 bg-base-200/70 border border-base-content/10 backdrop-blur-sm"
              >
                <span
                  class="w-1.5 h-1.5 rounded-full"
                  [class]="dotClass(tag.tone)"
                  aria-hidden="true"
                ></span>
                {{ tag.label }}
              </span>
            }
          </div>
        }

        <!-- Subtle Gradient Hairline Divider -->
        <div
          class="h-px w-full max-w-xl mx-auto mt-6 bg-gradient-to-r from-transparent via-base-content/15 to-transparent"
          aria-hidden="true"
        ></div>
      </div>
    </header>
  `,
  styles: [
    `
      .demo-hero::before {
        content: '';
        position: absolute;
        inset-inline: 50%;
        top: -1.5rem;
        transform: translateX(-50%);
        width: min(44rem, 95vw);
        height: 14rem;
        background: radial-gradient(
          ellipse at center,
          color-mix(in oklab, var(--ah-primary) 16%, transparent) 0%,
          color-mix(in oklab, var(--ah-accent) 10%, transparent) 45%,
          transparent 75%
        );
        filter: blur(36px);
        pointer-events: none;
        z-index: 0;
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

  protected dotClass(tone: DemoHeroTone = 'primary'): string {
    return TONE_DOT_CLASS[tone];
  }
}
