import { Component, computed, inject, input, signal } from '@angular/core';
import {
  PackageManagerService,
  type PackageManager,
} from '../../../core/services/package-manager.service';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { RovingFocusDirective } from '../../../shared/directives/roving-focus.directive';

@Component({
  selector: 'app-package-manager-switcher',
  imports: [RovingFocusDirective],
  template: `
    <div
      class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-base-200 border border-border-subtle"
    >
      <div
        class="flex items-center gap-1.5 shrink-0"
        role="tablist"
        aria-label="Package manager"
        appRovingFocus="horizontal"
        (activeIndexChange)="pmService.setPackageManager(managers[$event])"
      >
        @for (pm of managers; track pm) {
          <button
            type="button"
            role="tab"
            [id]="uid + '-tab-' + pm"
            [attr.aria-selected]="pmService.current() === pm"
            [attr.tabindex]="pmService.current() === pm ? 0 : -1"
            [attr.aria-controls]="uid + '-panel'"
            class="px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            [class.bg-primary]="pmService.current() === pm"
            [class.text-primary-content]="pmService.current() === pm"
            [class.text-base-content/60]="pmService.current() !== pm"
            [class.hover:text-base-content]="pmService.current() !== pm"
            (click)="pmService.setPackageManager(pm)"
          >
            {{ pm }}
          </button>
        }
      </div>

      <div
        role="tabpanel"
        [id]="uid + '-panel'"
        [attr.aria-labelledby]="uid + '-tab-' + pmService.current()"
        class="flex-1 min-w-0 flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-base-100 border border-base-300 font-mono text-xs sm:text-sm"
      >
        <code class="text-base-content/90 select-all whitespace-nowrap overflow-x-auto">{{
          command()
        }}</code>
        <button
          type="button"
          class="btn btn-xs btn-ghost font-bold shrink-0"
          [class.text-success]="copied()"
          (click)="copy()"
          [attr.aria-label]="copied() ? 'Copied install command' : 'Copy install command'"
        >
          {{ copied() ? 'Copied' : 'Copy' }}
        </button>
      </div>
    </div>
  `,
})
export class PackageManagerSwitcherComponent {
  private static nextId = 0;
  protected readonly uid = `pm-switcher-${++PackageManagerSwitcherComponent.nextId}`;

  readonly pkg = input.required<string>();
  protected readonly pmService = inject(PackageManagerService);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  protected readonly managers: readonly PackageManager[] = ['pnpm', 'npm', 'yarn', 'bun'];
  protected readonly copied = signal(false);
  protected readonly command = computed(() => this.pmService.getInstallCommand(this.pkg()));

  protected copy(): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(this.command()).then(() => {
        this.copied.set(true);
        this.liveAnnouncer.announce(
          `${this.pmService.current()} install command copied to clipboard`,
        );
        setTimeout(() => this.copied.set(false), 1800);
      });
    }
  }
}
