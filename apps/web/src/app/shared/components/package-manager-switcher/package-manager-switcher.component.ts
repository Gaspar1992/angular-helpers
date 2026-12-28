import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { injectClipboard, LiveAnnouncerService } from '@angular-helpers/browser-web-apis';
import {
  PACKAGE_MANAGERS,
  PackageManagerService,
  type PackageManager,
} from '../../../core/services/package-manager.service';
import { AnalyticsService } from '../../../core/services/analytics.service';
import { LocaleService } from '../../../core/services/locale.service';
import { RovingFocusDirective } from '../../directives/roving-focus.directive';
import { ScrollableRegionDirective } from '../../directives/scrollable-region.directive';

export interface PackageInstallOption {
  label: string;
  npmPackage: string;
}

@Component({
  selector: 'app-package-manager-switcher',
  imports: [RovingFocusDirective, ScrollableRegionDirective],
  template: `
    <div
      class="flex flex-col gap-2.5 min-w-0 max-w-full"
      [class.bg-base-200]="!embedded()"
      [class.border]="!embedded()"
      [class.border-border-subtle]="!embedded()"
      [class.p-3]="stackedCompact() && !embedded()"
      [class.p-2.5]="compact() && !stackedCompact() && !embedded()"
      [class.rounded-xl]="compact() && !embedded()"
      [class.lg:flex-row]="compact() && !stackedCompact()"
      [class.lg:items-center]="compact() && !stackedCompact()"
      [class.lg:justify-between]="compact() && !stackedCompact()"
      [class.p-4]="!compact() && !embedded()"
      [class.rounded-2xl]="!compact() && !embedded()"
      [class.sm:flex-row]="!compact()"
      [class.sm:items-center]="!compact()"
      [class.sm:justify-between]="!compact()"
    >
      <div
        class="flex flex-wrap items-center gap-2 min-w-0 max-w-full shrink-0"
        [class.w-full]="stackedCompact()"
        [class.justify-between]="stackedCompact()"
      >
        <div
          class="flex flex-wrap items-center min-w-0 max-w-full"
          [class.w-full]="embedded()"
          [class.justify-between]="embedded()"
          [class.rounded-lg]="embedded()"
          [class.border]="embedded()"
          [class.border-border-subtle]="embedded()"
          [class.bg-base-100]="embedded()"
          [class.p-1]="embedded()"
          [class.gap-1]="compact()"
          [class.gap-1.5]="!compact()"
          role="tablist"
          [attr.aria-label]="locale.messages().packageManagerSwitcher.tablistAriaLabel"
          appRovingFocus="horizontal"
          (activeIndexChange)="selectManager(managers[$event])"
        >
          @for (pm of managers; track pm) {
            <button
              type="button"
              role="tab"
              [id]="tabId(pm)"
              [attr.aria-selected]="pmService.current() === pm"
              [attr.tabindex]="pmService.current() === pm ? 0 : -1"
              [attr.aria-controls]="uid + '-panel'"
              class="inline-flex items-center justify-center min-h-6 min-w-6 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
              [class.flex-1]="embedded()"
              [class.font-mono]="embedded()"
              [class.text-[11px]]="embedded()"
              [class.text-xs]="!embedded()"
              [class.px-1.5]="embedded()"
              [class.px-2]="compact() && !embedded()"
              [class.px-3]="!compact()"
              [class.font-bold]="pmService.current() === pm || !compact()"
              [class.font-medium]="pmService.current() !== pm && compact()"
              [class.bg-primary]="pmService.current() === pm"
              [class.text-primary-content]="pmService.current() === pm"
              [class.text-base-content/60]="pmService.current() !== pm"
              [class.hover:text-base-content]="pmService.current() !== pm"
              (click)="selectManager(pm)"
            >
              {{ pm }}
            </button>
          }
        </div>

        @if (packages().length > 1) {
          <select
            class="select select-xs bg-base-100 border border-border-control rounded-lg text-xs font-mono text-base-content/90 w-auto max-w-[210px] min-w-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
            [attr.aria-label]="locale.messages().packageManagerSwitcher.selectPackageAriaLabel"
            [value]="selectedPkg()"
            (change)="onPackageChange($event)"
          >
            @for (option of packages(); track option.npmPackage) {
              <option [value]="option.npmPackage" [selected]="option.npmPackage === selectedPkg()">
                {{ option.label }}
              </option>
            }
          </select>
        }
      </div>

      <div
        role="tabpanel"
        [id]="uid + '-panel'"
        [attr.aria-labelledby]="tabId(pmService.current())"
        class="flex items-center justify-between gap-2.5 bg-base-100 border border-base-300 font-mono text-xs min-w-0 max-w-full"
        [class.w-full]="stackedCompact()"
        [class.px-3]="compact()"
        [class.py-1.5]="compact()"
        [class.rounded-lg]="compact()"
        [class.lg:flex-1]="compact() && !stackedCompact()"
        [class.px-3.5]="!compact()"
        [class.py-2]="!compact()"
        [class.rounded-xl]="!compact()"
        [class.sm:text-sm]="!compact()"
      >
        <code
          class="text-base-content/90 select-all whitespace-nowrap overflow-x-auto leading-snug min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-primary"
          [appScrollableRegion]="
            locale.messages().packageManagerSwitcher.commandRegionLabel(selectedPkg())
          "
          [attr.data-testid]="commandTestId()"
          >{{ command() }}</code
        >
        <button
          type="button"
          class="btn btn-xs btn-ghost font-bold shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
          [class.text-success]="copied()"
          (click)="copy()"
          [attr.aria-label]="
            copied()
              ? locale.messages().packageManagerSwitcher.copiedAriaLabel
              : locale.messages().packageManagerSwitcher.copyAriaLabel
          "
        >
          {{
            copied()
              ? locale.messages().packageManagerSwitcher.copiedLabel
              : locale.messages().packageManagerSwitcher.copyLabel
          }}
        </button>
      </div>
    </div>
  `,
})
export class PackageManagerSwitcherComponent {
  private static nextId = 0;
  protected readonly uid = `pm-switcher-${++PackageManagerSwitcherComponent.nextId}`;

  readonly pkg = input.required<string>();
  readonly compact = input<boolean>(false);
  readonly stacked = input<boolean>(false);
  readonly embedded = input<boolean>(false);
  readonly packages = input<readonly PackageInstallOption[]>([]);
  readonly commandTestId = input<string>('install-command');
  readonly pkgChange = output<string>();

  protected readonly pmService = inject(PackageManagerService);
  protected readonly locale = inject(LocaleService);
  private readonly analytics = inject(AnalyticsService);
  private readonly clipboard = injectClipboard();
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly managers: readonly PackageManager[] = PACKAGE_MANAGERS;
  protected readonly stackedCompact = computed(
    () => this.compact() && (this.stacked() || this.packages().length > 1),
  );
  protected readonly selectedPkg = linkedSignal(() => this.pkg());
  protected readonly copied = signal(false);
  protected readonly command = computed(() => this.pmService.getInstallCommand(this.selectedPkg()));

  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      this.pmService.current();
      this.selectedPkg();
      this.resetCopiedState();
    });

    this.destroyRef.onDestroy(() => {
      if (this.copyResetTimer !== null) {
        clearTimeout(this.copyResetTimer);
      }
    });
  }

  protected tabId(pm: PackageManager): string {
    return `${this.uid}-tab-${pm.replace(/\s+/g, '-')}`;
  }

  protected selectManager(pm: PackageManager): void {
    this.pmService.setPackageManager(pm);
  }

  protected onPackageChange(event: Event): void {
    const value = (event.target as HTMLSelectElement | null)?.value;
    if (!value) return;
    this.selectedPkg.set(value);
    this.pkgChange.emit(value);
  }

  async copy(): Promise<boolean> {
    const ok = await this.clipboard.writeText(this.command());
    if (ok) {
      this.copied.set(true);
      this.analytics.trackEvent('copy_install_command', {
        package: this.selectedPkg(),
        package_manager: this.pmService.current(),
        source: 'package-manager-switcher',
      });
      this.liveAnnouncer.announce(
        this.locale.messages().packageManagerSwitcher.copiedAnnouncement(this.pmService.current()),
      );
      if (this.copyResetTimer !== null) {
        clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = setTimeout(() => {
        this.copied.set(false);
        this.copyResetTimer = null;
      }, 1800);
    }
    return ok;
  }

  private resetCopiedState(): void {
    if (this.copyResetTimer !== null) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
    this.copied.set(false);
  }
}
