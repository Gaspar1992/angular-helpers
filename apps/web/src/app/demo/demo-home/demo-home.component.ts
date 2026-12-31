import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import { PUBLIC_DEMO_SECTIONS, type DemoSection } from '../config/demo.config';
import { DemoHeroComponent } from '../shared/demo-hero.component';
import { PackageIconComponent } from '../../shared/components/package-icon/package-icon.component';
import {
  PACKAGE_MANAGERS,
  PackageManagerService,
  type PackageManager,
} from '../../core/services/package-manager.service';
import { getPackageReleaseChannel } from '../../core/config/release-channel';
import { AnalyticsService } from '../../core/services/analytics.service';
import { RovingFocusDirective } from '../../shared/directives/roving-focus.directive';

@Component({
  selector: 'app-demo-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, DemoHeroComponent, PackageIconComponent, RovingFocusDirective],
  template: `
    <div class="demo-page">
      <app-demo-hero
        icon="⚡"
        eyebrow="Interactive Demos"
        title="Explore Angular Helpers"
        subtitle="Live, interactive demonstrations built with signals, OnPush, and modern Angular patterns."
        [tags]="[
          { label: 'Angular 22+', tone: 'primary' },
          { label: 'Signals', tone: 'secondary' },
          { label: 'OnPush', tone: 'accent' },
        ]"
      />

      <!-- Shared Package Manager Switcher -->
      <div
        class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-base-200/75 border border-base-content/10"
        data-testid="demo-home-pm-switcher"
      >
        <span class="text-xs font-semibold text-base-content/75">Install with</span>
        <div
          class="flex flex-wrap items-center gap-1"
          role="radiogroup"
          aria-label="Package manager"
          appRovingFocus="both"
          itemSelector="[role='radio']"
          (activeIndexChange)="selectManager(managers[$event])"
        >
          @for (pm of managers; track pm) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="pmService.current() === pm"
              [attr.tabindex]="pmService.current() === pm ? 0 : -1"
              class="rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
              [class.bg-primary]="pmService.current() === pm"
              [class.text-primary-content]="pmService.current() === pm"
              [class.text-base-content/70]="pmService.current() !== pm"
              [class.hover:text-base-content]="pmService.current() !== pm"
              (click)="selectManager(pm)"
            >
              {{ pm }}
            </button>
          }
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        @for (section of sections; track section.path) {
          <article
            class="demo-card flex flex-col gap-3.5 p-5 text-base-content transition-colors hover:border-primary/40"
            [attr.data-testid]="'demo-card-' + section.path.replace('/demo/', '')"
          >
            <div
              class="p-2.5 bg-base-content/5 rounded-2xl border border-base-content/10 shadow-inner w-fit"
            >
              <app-package-icon [pkg]="section.packageName" [size]="28" />
            </div>

            <div>
              <h2
                class="text-lg font-black text-base-content m-0 mb-1.5 tracking-tight flex flex-wrap items-center gap-2"
              >
                {{ section.title }}
                @if (isNextChannel(section.npmPackage)) {
                  <span
                    class="badge badge-sm badge-warning font-mono shrink-0"
                    data-testid="demo-package-channel-badge"
                    title="Prerelease (@next)"
                  >
                    &#64;next
                  </span>
                }
              </h2>
              <code
                class="inline-block text-[11px] font-mono text-primary bg-primary/10 border border-primary/20 px-2 py-0.5 rounded-lg"
              >
                {{ section.packageName }}
              </code>
            </div>

            <p class="text-sm text-text-muted leading-relaxed m-0 flex-1 font-medium">
              {{ section.description }}
            </p>

            @if (section.subDemos?.length) {
              <div
                class="flex flex-wrap items-center gap-1.5"
                data-testid="demo-card-subdemos"
                role="group"
                [attr.aria-label]="section.title + ' sub-demos'"
              >
                @for (sub of section.subDemos; track sub.path) {
                  <a
                    [routerLink]="sub.path"
                    class="inline-flex items-center min-h-[26px] px-2.5 py-0.5 rounded-full bg-base-200/80 hover:bg-primary/15 border border-base-content/10 hover:border-primary/35 text-xs font-semibold text-base-content/85 hover:text-primary no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {{ sub.label }}
                  </a>
                }
              </div>
            }

            <!-- Quick-Install Strip -->
            <div
              class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-base-100/90 border border-base-content/10"
              data-testid="demo-card-install-strip"
            >
              <code
                class="font-mono text-[11px] text-base-content/85 whitespace-normal break-words leading-snug min-w-0 flex-1 select-all"
              >
                {{ pmService.getInstallCommand(section.npmPackage) }}
              </code>
              <button
                type="button"
                class="shrink-0 px-2.5 py-1 rounded-lg bg-base-200 hover:bg-base-300 border border-base-content/15 text-[11px] font-bold transition-colors cursor-pointer"
                [class.text-success]="copiedPath() === section.path"
                [class.border-success/40]="copiedPath() === section.path"
                [class.text-error]="copyFailedPath() === section.path"
                [class.border-error/40]="copyFailedPath() === section.path"
                [class.text-base-content]="
                  copiedPath() !== section.path && copyFailedPath() !== section.path
                "
                [attr.aria-label]="
                  copiedPath() === section.path
                    ? 'Copied install command for ' + section.title
                    : copyFailedPath() === section.path
                      ? 'Copy failed for ' + section.title + ' install command'
                      : 'Copy install command for ' + section.title
                "
                (click)="copyInstallCommand(section)"
              >
                {{
                  copiedPath() === section.path
                    ? 'Copied'
                    : copyFailedPath() === section.path
                      ? 'Copy failed'
                      : 'Copy'
                }}
              </button>
            </div>

            <!-- Card Footer Action Row -->
            <div class="flex items-center justify-between gap-3 pt-1">
              <a
                [routerLink]="section.path"
                class="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline no-underline focus-visible:outline-2 focus-visible:outline-primary rounded"
              >
                <span>Open demo</span>
                <span aria-hidden="true">→</span>
              </a>
              <a
                [routerLink]="section.docsLink"
                class="inline-flex items-center gap-1 text-xs font-semibold text-base-content/75 hover:text-base-content no-underline transition-colors focus-visible:outline-2 focus-visible:outline-primary rounded"
                [attr.aria-label]="'Docs for ' + section.title"
              >
                <span>Docs</span>
                <span aria-hidden="true">→</span>
              </a>
            </div>
          </article>
        }
      </div>
    </div>
  `,
})
export class DemoHomeComponent {
  protected readonly sections = PUBLIC_DEMO_SECTIONS;
  protected readonly managers: readonly PackageManager[] = PACKAGE_MANAGERS;
  protected readonly pmService = inject(PackageManagerService);
  private readonly clipboard = injectClipboard({ legacy: true, copiedDuring: 1800 });
  private readonly destroyRef = inject(DestroyRef);
  private readonly analytics = inject(AnalyticsService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly lastCopiedPath = signal<string | null>(null);
  protected readonly copyFailedPath = signal<string | null>(null);
  protected readonly copiedPath = computed(() =>
    this.clipboard.copied() && this.copyFailedPath() === null ? this.lastCopiedPath() : null,
  );
  private failureResetTimer: ReturnType<typeof setTimeout> | null = null;
  private isDestroyed = false;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      this.clearFailureResetTimer();
    });
  }

  protected isNextChannel(npmPackage: string): boolean {
    return getPackageReleaseChannel(npmPackage) === 'next';
  }

  protected selectManager(pm: PackageManager): void {
    this.pmService.setPackageManager(pm);
  }

  protected copyInstallCommand(section: DemoSection): void {
    if (!this.clipboard.isSupported()) {
      return;
    }
    const command = this.pmService.getInstallCommand(section.npmPackage);
    void this.clipboard.writeText(command).then((ok) => {
      if (this.isDestroyed) {
        return;
      }
      if (ok) {
        this.clearFailureResetTimer();
        this.copyFailedPath.set(null);
        this.lastCopiedPath.set(section.path);
        this.analytics.trackEvent('copy_install_command', {
          package: section.npmPackage,
          package_manager: this.pmService.current(),
          source: 'demo-home',
        });
        this.liveAnnouncer.announce(
          `${this.pmService.current()} install command for ${section.title} copied to clipboard`,
        );
        return;
      }

      this.lastCopiedPath.set(null);
      this.showCopyFailure(section.path);
      this.liveAnnouncer.announce(
        `Failed to copy ${this.pmService.current()} install command for ${section.title} to clipboard`,
      );
    });
  }

  private showCopyFailure(path: string): void {
    this.clearFailureResetTimer();
    this.copyFailedPath.set(path);
    this.failureResetTimer = setTimeout(() => {
      this.copyFailedPath.set(null);
      this.failureResetTimer = null;
    }, 1800);
  }

  private clearFailureResetTimer(): void {
    if (this.failureResetTimer !== null) {
      clearTimeout(this.failureResetTimer);
      this.failureResetTimer = null;
    }
  }
}
