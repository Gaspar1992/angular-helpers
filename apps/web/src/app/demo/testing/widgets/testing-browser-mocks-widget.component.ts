import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { createUniversalLocation, createUniversalNavigator } from '@angular-helpers/core';
import { CodeBlockComponent } from '../../../shared/components/code-block/code-block.component';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { TESTING_SNIPPETS } from '../testing.snippets';

@Component({
  selector: 'app-testing-browser-mocks-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, CodeBlockComponent],
  host: { class: 'block' },
  template: `
    <app-demo-card [demo]="demo" data-testid="testing-mocks-card">
      <div class="flex flex-col gap-4">
        <!-- Navigator & Location toggles -->
        <div class="flex flex-wrap items-center gap-3">
          <button
            type="button"
            class="px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
            [class.bg-success/15]="mockOnline()"
            [class.text-success]="mockOnline()"
            [class.border-border-control-success]="mockOnline()"
            [class.bg-error/15]="!mockOnline()"
            [class.text-error]="!mockOnline()"
            [class.border-border-control-error]="!mockOnline()"
            data-testid="testing-toggle-online"
            (click)="toggleOnline()"
          >
            navigator.onLine: {{ mockOnline() ? 'true (Online)' : 'false (Offline)' }}
          </button>

          <div class="flex items-center gap-2 flex-1 min-w-[180px]">
            <label
              for="testing-pathname-select"
              class="text-xs font-semibold text-base-content/80 shrink-0"
            >
              location.pathname
            </label>
            <select
              id="testing-pathname-select"
              class="select select-bordered select-sm bg-base-100 text-xs flex-1"
              [value]="mockPathname()"
              (change)="onPathnameChange($event)"
            >
              <option value="/dashboard">/dashboard</option>
              <option value="/settings/profile">/settings/profile</option>
              <option value="/checkout">/checkout</option>
            </select>
          </div>
        </div>

        <!-- In-Memory Mock Storage -->
        <div
          class="rounded-xl bg-base-100/90 border border-base-content/10 p-4 flex flex-col gap-3"
        >
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-xs font-bold uppercase tracking-wider text-text-muted m-0">
              In-Memory Mock localStorage ({{ storageEntries().length }} keys)
            </h3>
            <button
              type="button"
              class="text-xs font-semibold text-error hover:underline bg-transparent border-0 cursor-pointer"
              [disabled]="storageEntries().length === 0"
              (click)="clearStorage()"
            >
              Clear all
            </button>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
            <input
              type="text"
              aria-label="Mock storage key"
              class="input input-bordered input-sm bg-base-200 text-xs"
              placeholder="Key (e.g. theme)"
              [value]="storageKeyInput()"
              (input)="storageKeyInput.set($any($event.target).value)"
            />
            <input
              type="text"
              aria-label="Mock storage value"
              class="input input-bordered input-sm bg-base-200 text-xs"
              placeholder="Value (e.g. dark)"
              [value]="storageValueInput()"
              (input)="storageValueInput.set($any($event.target).value)"
            />
            <button
              type="button"
              class="btn btn-primary btn-sm"
              data-testid="testing-add-storage"
              (click)="setStorageItem()"
            >
              setItem()
            </button>
          </div>

          @if (storageEntries().length === 0) {
            <p class="text-xs text-text-muted m-0">Mock storage is empty.</p>
          } @else {
            <ul class="list-none p-0 m-0 flex flex-col gap-1.5">
              @for (entry of storageEntries(); track entry.key) {
                <li
                  class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-base-200/70 text-xs font-mono"
                >
                  <span class="truncate">
                    <span class="text-primary">{{ entry.key }}</span> = "{{ entry.value }}"
                  </span>
                  <button
                    type="button"
                    class="text-[11px] font-sans font-semibold text-text-muted hover:text-error bg-transparent border-0 cursor-pointer"
                    [attr.aria-label]="'Remove ' + entry.key"
                    (click)="removeStorageItem(entry.key)"
                  >
                    Remove
                  </button>
                </li>
              }
            </ul>
          }
        </div>

        <!-- Simulated Consumer Output -->
        <div class="rounded-xl bg-base-200/60 border border-base-content/10 p-3 text-xs">
          <div class="font-bold text-base-content mb-1">Simulated Service Output</div>
          <div class="font-mono text-base-content/80" data-testid="testing-mock-summary">
            {{ simulatedServiceSummary() }}
          </div>
        </div>

        @if (showSnippet()) {
          <div class="flex flex-col gap-2" data-testid="testing-mocks-snippet">
            <div class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">
              Generated Vitest Setup
            </div>
            <app-code-block
              [code]="scopedSnippet()"
              language="typescript"
              filename="browser-api-mocks.spec.ts"
            />
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class TestingBrowserMocksWidgetComponent {
  protected readonly demo = TESTING_SNIPPETS.browserApiMocks;
  readonly showSnippet = input(true);

  readonly mockOnline = signal(true);
  readonly mockPathname = signal('/dashboard');

  protected readonly storageKeyInput = signal('locale');
  protected readonly storageValueInput = signal('en-US');
  readonly storageMap = signal<Readonly<Record<string, string>>>({
    theme: 'dark',
    token: 'mock-jwt-123',
  });

  protected readonly storageEntries = computed(() =>
    Object.entries(this.storageMap()).map(([key, value]) => ({ key, value })),
  );

  protected readonly simulatedServiceSummary = computed(() => {
    const nav = { ...createUniversalNavigator(), onLine: this.mockOnline() };
    const loc = { ...createUniversalLocation(), pathname: this.mockPathname() };
    const theme = this.storageMap()['theme'] ?? 'unset';
    return `online=${nav.onLine} · path="${loc.pathname}" · storage.theme="${theme}"`;
  });

  protected readonly scopedSnippet = computed(() => {
    const storageJson = JSON.stringify(this.storageMap(), null, 6);
    return `import { TestBed } from '@angular/core/testing';
import { provideBrowserApiMocks } from '@angular-helpers/testing';

TestBed.configureTestingModule({
  providers: [
    provideBrowserApiMocks({
      navigator: { onLine: ${this.mockOnline()} },
      location: { pathname: '${this.mockPathname()}' },
      localStorage: ${storageJson},
    }),
  ],
});`;
  });

  protected toggleOnline(): void {
    this.mockOnline.update((online) => !online);
  }

  protected onPathnameChange(event: Event): void {
    this.mockPathname.set((event.target as HTMLSelectElement).value);
  }

  protected setStorageItem(): void {
    const key = this.storageKeyInput().trim();
    if (!key) return;
    const value = this.storageValueInput();
    this.storageMap.update((prev) => ({ ...prev, [key]: value }));
    this.storageKeyInput.set('');
    this.storageValueInput.set('');
  }

  protected removeStorageItem(key: string): void {
    this.storageMap.update((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  protected clearStorage(): void {
    this.storageMap.set({});
  }
}
