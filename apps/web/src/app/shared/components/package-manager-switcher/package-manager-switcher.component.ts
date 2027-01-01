import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import {
  getPackageReleaseChannel,
  type ReleaseChannel,
} from '../../../core/config/release-channel';
import {
  PACKAGE_MANAGERS,
  PackageManagerService,
  type PackageManager,
} from '../../../core/services/package-manager.service';
import { LocaleService } from '../../../core/services/locale.service';
import { RovingFocusDirective } from '../../directives/roving-focus.directive';
import { ScrollableRegionDirective } from '../../directives/scrollable-region.directive';
import { injectPackageInstallCopy } from '../../utils/package-install-copy';

export interface PackageInstallOption {
  label: string;
  npmPackage: string;
  releaseChannel?: ReleaseChannel;
}

@Component({
  selector: 'app-package-manager-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RovingFocusDirective, ScrollableRegionDirective],
  host: {
    class: 'block @container w-full min-w-0 max-w-full',
  },
  template: `
    <div [attr.lang]="locale.locale()" [class]="containerClass()">
      <div
        class="flex flex-wrap items-center gap-2 min-w-0 max-w-full shrink-0"
        [class.w-full]="isStacked()"
        [class.justify-between]="isStacked()"
      >
        <div
          [class]="tablistClass()"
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
              [class]="tabBaseClass()"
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
        @if (channelBadgeLabel(); as badgeText) {
          <span
            class="badge badge-sm badge-warning font-mono shrink-0"
            data-testid="install-channel-badge"
          >
            {{ badgeText }}
          </span>
        }
      </div>

      <div
        role="tabpanel"
        [id]="uid + '-panel'"
        [attr.aria-labelledby]="tabId(pmService.current())"
        [class]="panelClass()"
      >
        <code
          class="text-base-content/90 select-all whitespace-normal break-words leading-snug min-w-0 flex-1 focus-visible:outline-2 focus-visible:outline-primary"
          [appScrollableRegion]="
            locale.messages().packageManagerSwitcher.commandRegionLabel(selectedPkg())
          "
          [attr.data-testid]="commandTestId()"
          >{{ command() }}</code
        >
        <button
          type="button"
          class="btn btn-xs btn-ghost min-h-6 font-bold shrink-0 focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1"
          [class.text-success]="copied()"
          [class.text-error]="copyFailed()"
          (click)="copy()"
          [attr.aria-label]="
            copied()
              ? locale.messages().packageManagerSwitcher.copiedAriaLabel
              : copyFailed()
                ? locale.messages().packageManagerSwitcher.copyFailedAriaLabel
                : locale.messages().packageManagerSwitcher.copyAriaLabel
          "
        >
          {{
            copied()
              ? locale.messages().packageManagerSwitcher.copiedLabel
              : copyFailed()
                ? locale.messages().packageManagerSwitcher.copyFailedLabel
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
  readonly releaseChannel = input<ReleaseChannel | undefined>(undefined);
  readonly compact = input<boolean>(false);
  readonly stacked = input<boolean>(false);
  readonly embedded = input<boolean>(false);
  readonly packages = input<readonly PackageInstallOption[]>([]);
  readonly commandTestId = input<string>('install-command');
  readonly pkgChange = output<string>();

  protected readonly pmService = inject(PackageManagerService);
  protected readonly locale = inject(LocaleService);
  private readonly installCopy = injectPackageInstallCopy({
    resetMs: 1800,
    analyticsSource: 'package-manager-switcher',
    legacy: true,
  });

  protected readonly managers: readonly PackageManager[] = PACKAGE_MANAGERS;
  protected readonly stackedCompact = computed(
    () => this.compact() && (this.stacked() || this.packages().length > 1),
  );
  protected readonly isStacked = computed(
    () => this.stacked() || this.embedded() || this.packages().length > 1,
  );
  protected readonly containerClass = computed(() => {
    const classes = ['flex flex-col gap-2.5 min-w-0 max-w-full'];
    if (!this.embedded()) {
      classes.push('bg-base-200 border border-border-subtle');
      if (this.stackedCompact()) {
        classes.push('p-3 rounded-xl');
      } else if (this.compact()) {
        classes.push('p-2.5 rounded-xl');
      } else {
        classes.push('p-3 @sm:p-4 rounded-2xl');
      }
    }
    if (!this.isStacked()) {
      classes.push('@3xl:flex-row @3xl:items-center @3xl:justify-between');
    }
    return classes.join(' ');
  });
  protected readonly tablistClass = computed(() => {
    const classes = ['flex flex-nowrap items-center min-w-0 max-w-full gap-1'];
    if (this.embedded()) {
      classes.push('w-full justify-between rounded-xl border border-border-subtle bg-base-100 p-1');
    }
    return classes.join(' ');
  });
  protected readonly tabBaseClass = computed(() => {
    const classes = [
      'inline-flex items-center justify-center min-h-6 min-w-6 rounded-lg transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-1',
    ];
    if (this.embedded()) {
      classes.push('flex-1 font-mono text-[11px] @sm:text-xs px-1 @sm:px-1.5 py-1.5');
    } else if (this.compact()) {
      classes.push('text-[11px] @sm:text-xs px-1.5 @sm:px-2 py-1');
    } else {
      classes.push('text-[11px] @sm:text-xs px-1.5 @sm:px-2.5 py-1');
    }
    return classes.join(' ');
  });
  protected readonly panelClass = computed(() => {
    const classes = [
      'flex items-center justify-between gap-2.5 bg-base-100 border border-base-300 font-mono text-xs min-w-0 max-w-full',
    ];
    if (this.isStacked()) {
      classes.push('w-full');
    } else {
      classes.push('@3xl:flex-1');
    }
    if (this.embedded()) {
      classes.push('px-3.5 py-2.5 rounded-xl');
    } else if (this.compact()) {
      classes.push('px-3 py-2 rounded-lg');
    } else {
      classes.push('px-3.5 py-2.5 rounded-xl @sm:text-sm');
    }
    return classes.join(' ');
  });
  protected readonly selectedPkg = linkedSignal(() => this.pkg());
  protected readonly resolvedReleaseChannel = computed<ReleaseChannel>(() => {
    const explicit = this.releaseChannel();
    if (explicit) {
      return explicit;
    }
    const selected = this.selectedPkg();
    const matchedOption = this.packages().find((opt) => opt.npmPackage === selected);
    if (matchedOption?.releaseChannel) {
      return matchedOption.releaseChannel;
    }
    return getPackageReleaseChannel(selected);
  });
  protected readonly channelBadgeLabel = computed<string | null>(() => {
    const channel = this.resolvedReleaseChannel();
    const messages = this.locale.messages().packageManagerSwitcher;
    if (channel === 'unpublished') {
      return messages.unpublishedBadgeLabel;
    }
    if (channel === 'next') {
      return messages.prereleaseBadgeLabel;
    }
    return null;
  });
  protected readonly copied = this.installCopy.copied;
  protected readonly copyFailed = this.installCopy.copyFailed;
  protected readonly command = computed(() =>
    this.pmService.getInstallCommand(this.selectedPkg(), this.resolvedReleaseChannel()),
  );

  constructor() {
    effect(() => {
      this.pmService.current();
      this.selectedPkg();
      this.resolvedReleaseChannel();
      this.installCopy.reset();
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

  copy(): Promise<boolean> {
    const pkg = this.selectedPkg();
    return this.installCopy.copy({
      key: pkg,
      npmPackage: pkg,
      releaseChannel: this.resolvedReleaseChannel(),
      successAnnouncement: (pm) =>
        this.locale.messages().packageManagerSwitcher.copiedAnnouncement(pm),
      failureAnnouncement: (pm) =>
        this.locale.messages().packageManagerSwitcher.copyFailedAnnouncement(pm),
    });
  }
}
