import {
  ChangeDetectionStrategy,
  Component,
  InjectionToken,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { CodeBlockComponent } from '../../../shared/components/code-block/code-block.component';
import { injectClipboardCopy } from '../../../shared/utils/clipboard-copy';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SCHEMATICS_PREVIEW_BUNDLE, type BrowserApiPreset } from '../schematics-preview.generated';
import {
  type GeneratedFilePreview,
  normalizeSchematicName,
  renderApiServicePreview,
  renderNgAddPreview,
  renderSignalStorePreview,
} from '../schematics-preview-renderer';
import { SCHEMATICS_SNIPPETS } from '../schematics.snippets';

export type SchematicKind = 'ng-add' | 'api-service' | 'signal-store';

export const SCHEMATIC_INITIAL_KIND = new InjectionToken<SchematicKind>('SCHEMATIC_INITIAL_KIND');

let nextWidgetInstanceId = 0;

@Component({
  selector: 'app-schematics-runner-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DemoCardComponent, CodeBlockComponent],
  host: { class: 'block @container' },
  template: `
    <app-demo-card [demo]="activeDemo()">
      <div class="grid grid-cols-1 @4xl:grid-cols-[minmax(260px,340px)_minmax(0,1fr)] gap-6">
        <!-- Options Form Panel -->
        <section
          class="flex flex-col gap-4 pb-6 border-b border-base-content/10 @4xl:pb-0 @4xl:border-b-0 @4xl:border-r @4xl:pr-6"
          [attr.aria-labelledby]="optionsHeadingId"
          data-testid="schematics-options-card"
        >
          <h3
            [id]="optionsHeadingId"
            class="text-sm font-semibold tracking-tight text-base-content m-0"
          >
            Schematic Options
          </h3>
          @switch (activeSchematic()) {
            @case ('ng-add') {
              <div class="flex flex-col gap-1.5">
                <label for="ng-add-project" class="text-xs font-semibold text-base-content/85">
                  Project name (optional)
                </label>
                <input
                  id="ng-add-project"
                  type="text"
                  class="input input-bordered input-sm bg-base-100 text-xs"
                  placeholder="my-angular-app"
                  [value]="ngAddProject()"
                  (input)="ngAddProject.set($any($event.target).value)"
                />
              </div>

              <label class="flex items-center gap-2.5 text-xs font-semibold text-base-content/85">
                <input
                  type="checkbox"
                  class="checkbox checkbox-primary checkbox-sm"
                  [checked]="ngAddSkipInstall()"
                  (change)="ngAddSkipInstall.set($any($event.target).checked)"
                />
                <span>--skip-install (skip package manager install)</span>
              </label>

              <label class="flex items-center gap-2.5 text-xs font-semibold text-base-content/85">
                <input
                  id="ng-add-skip-browser-web-apis"
                  type="checkbox"
                  class="checkbox checkbox-primary checkbox-sm"
                  data-testid="ng-add-skip-browser-web-apis"
                  [checked]="ngAddSkipBrowserWebApis()"
                  (change)="ngAddSkipBrowserWebApis.set($any($event.target).checked)"
                />
                <span>--skip-browser-web-apis (skip browser-web-apis &amp; app.config.ts)</span>
              </label>
            }

            @case ('api-service') {
              <div class="flex flex-col gap-1.5">
                <label for="api-name" class="text-xs font-semibold text-base-content/85">
                  Service name
                </label>
                <input
                  id="api-name"
                  type="text"
                  class="input input-bordered input-sm bg-base-100 text-xs"
                  [value]="apiName()"
                  (input)="apiName.set($any($event.target).value)"
                />
              </div>

              <div class="flex flex-col gap-1.5">
                <label for="api-preset" class="text-xs font-semibold text-base-content/85">
                  Browser Web API preset
                </label>
                <select
                  id="api-preset"
                  class="select select-bordered select-sm bg-base-100 text-xs"
                  [value]="apiPreset()"
                  (change)="apiPreset.set($any($event.target).value)"
                >
                  @for (preset of apiPresets; track preset) {
                    <option [value]="preset">{{ preset }}</option>
                  }
                </select>
              </div>

              <div class="flex flex-col gap-1.5">
                <label for="api-path" class="text-xs font-semibold text-base-content/85">
                  Target path
                </label>
                <input
                  id="api-path"
                  type="text"
                  class="input input-bordered input-sm bg-base-100 text-xs"
                  [value]="apiPath()"
                  (input)="apiPath.set($any($event.target).value)"
                />
              </div>

              <label class="flex items-center gap-2.5 text-xs font-semibold text-base-content/85">
                <input
                  type="checkbox"
                  class="checkbox checkbox-primary checkbox-sm"
                  [checked]="apiFlat()"
                  (change)="apiFlat.set($any($event.target).checked)"
                />
                <span>--flat (omit subdirectory)</span>
              </label>

              <label class="flex items-center gap-2.5 text-xs font-semibold text-base-content/85">
                <input
                  type="checkbox"
                  class="checkbox checkbox-primary checkbox-sm"
                  [checked]="apiSkipTests()"
                  (change)="apiSkipTests.set($any($event.target).checked)"
                />
                <span>--skip-tests (omit .spec.ts file)</span>
              </label>
            }

            @case ('signal-store') {
              <div class="flex flex-col gap-1.5">
                <label for="store-name" class="text-xs font-semibold text-base-content/85">
                  Store name
                </label>
                <input
                  id="store-name"
                  type="text"
                  class="input input-bordered input-sm bg-base-100 text-xs"
                  [value]="storeName()"
                  (input)="storeName.set($any($event.target).value)"
                />
              </div>

              <div class="flex flex-col gap-1.5">
                <label for="store-entity" class="text-xs font-semibold text-base-content/85">
                  Entity interface name
                </label>
                <input
                  id="store-entity"
                  type="text"
                  class="input input-bordered input-sm bg-base-100 text-xs"
                  [value]="storeEntity()"
                  (input)="storeEntity.set($any($event.target).value)"
                />
              </div>

              <div class="flex flex-col gap-1.5">
                <label for="store-path" class="text-xs font-semibold text-base-content/85">
                  Target path
                </label>
                <input
                  id="store-path"
                  type="text"
                  class="input input-bordered input-sm bg-base-100 text-xs"
                  [value]="storePath()"
                  (input)="storePath.set($any($event.target).value)"
                />
              </div>

              <label class="flex items-center gap-2.5 text-xs font-semibold text-base-content/85">
                <input
                  type="checkbox"
                  class="checkbox checkbox-primary checkbox-sm"
                  [checked]="storeFlat()"
                  (change)="storeFlat.set($any($event.target).checked)"
                />
                <span>--flat (omit subdirectory)</span>
              </label>

              <label class="flex items-center gap-2.5 text-xs font-semibold text-base-content/85">
                <input
                  type="checkbox"
                  class="checkbox checkbox-primary checkbox-sm"
                  [checked]="storeSkipTests()"
                  (change)="storeSkipTests.set($any($event.target).checked)"
                />
                <span>--skip-tests (omit .spec.ts file)</span>
              </label>
            }
          }
        </section>

        <!-- CLI Command & Generated File Preview Panel -->
        <section
          class="flex flex-col gap-4 min-w-0"
          aria-label="CLI command and generated files"
          data-testid="schematics-preview-card"
        >
          <!-- Copyable CLI Command -->
          <div
            class="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-base-100/90 border border-primary/25"
          >
            <code
              class="text-xs font-mono text-primary break-all select-all"
              data-testid="schematics-cli-command"
            >
              {{ cliCommand() }}
            </code>
            <button
              type="button"
              class="shrink-0 px-3 py-1 rounded-lg bg-base-200 hover:bg-base-300 border border-border-control text-xs font-bold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
              [class.text-success]="copied()"
              [class.text-error]="copyFailed()"
              [class.text-base-content]="!copied() && !copyFailed()"
              data-testid="schematics-copy-command"
              (click)="copyCliCommand()"
            >
              {{ copied() ? 'Copied' : copyFailed() ? 'Copy failed' : 'Copy' }}
            </button>
          </div>

          @if (activeFile(); as file) {
            <!-- File Tabs -->
            <div class="flex flex-wrap items-center gap-1.5">
              @for (item of generatedFiles(); track item.path; let idx = $index) {
                <button
                  type="button"
                  class="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                  [class.bg-primary/15]="selectedFileIndex() === idx"
                  [class.text-primary]="selectedFileIndex() === idx"
                  [class.border-border-control-primary]="selectedFileIndex() === idx"
                  [class.bg-base-200/70]="selectedFileIndex() !== idx"
                  [class.text-base-content/80]="selectedFileIndex() !== idx"
                  [class.border-border-control]="selectedFileIndex() !== idx"
                  (click)="selectedFileIndex.set(idx)"
                >
                  {{ item.path }}
                </button>
              }
            </div>

            <app-code-block
              [code]="file.content"
              [language]="file.language"
              [filename]="file.path"
            />
          } @else {
            <div
              class="rounded-xl border border-base-content/15 bg-base-200/50 p-5 text-xs text-base-content/85 flex flex-col gap-2"
              role="status"
              data-testid="schematics-empty-state"
            >
              <p class="font-semibold text-base-content m-0">
                No workspace files modified (--skip-browser-web-apis)
              </p>
              <p class="m-0 leading-relaxed">
                With <code>--skip-browser-web-apis</code> enabled, <code>ng-add</code> skips
                installing <code>&#64;angular-helpers/browser-web-apis</code> and leaves
                <code>app.config.ts</code> and <code>package.json</code> unchanged. Use this mode
                for signal-store-only workspaces, then run
                <code>ng generate &#64;angular-helpers/schematics:signal-store &lt;name&gt;</code>.
              </p>
            </div>
          }
        </section>
      </div>
    </app-demo-card>
  `,
})
export class SchematicsRunnerWidgetComponent {
  private readonly clipboardCopy = injectClipboardCopy({ legacy: true, resetMs: 1800 });
  private readonly injectedSchematic = inject(SCHEMATIC_INITIAL_KIND, { optional: true });

  readonly schematic = input<SchematicKind | undefined>(undefined);

  protected readonly optionsHeadingId = `schematics-options-heading-${++nextWidgetInstanceId}`;

  protected readonly activeSchematic = computed<SchematicKind>(
    () => this.schematic() ?? this.injectedSchematic ?? 'ng-add',
  );

  protected readonly activeDemo = computed(() => SCHEMATICS_SNIPPETS[this.activeSchematic()]);

  protected readonly apiPresets: readonly BrowserApiPreset[] = [
    ...SCHEMATICS_PREVIEW_BUNDLE.apiPresetOrder.filter((preset) => preset !== 'custom'),
    'custom',
  ];

  protected readonly selectedFileIndex = linkedSignal<
    { schematic: SchematicKind; fileCount: number },
    number
  >({
    source: () => ({
      schematic: this.activeSchematic(),
      fileCount: this.generatedFiles().length,
    }),
    computation: (next, previous) => {
      if (!previous || previous.source.schematic !== next.schematic || next.fileCount === 0) {
        return 0;
      }
      return Math.min(Math.max(0, previous.value), next.fileCount - 1);
    },
  });
  protected readonly copyFailed = this.clipboardCopy.copyFailed;
  protected readonly copied = this.clipboardCopy.copied;

  // ng-add options
  protected readonly ngAddProject = signal('');
  protected readonly ngAddSkipInstall = signal(
    SCHEMATICS_PREVIEW_BUNDLE.defaults.ngAdd.skipInstall,
  );
  protected readonly ngAddSkipBrowserWebApis = signal(
    SCHEMATICS_PREVIEW_BUNDLE.defaults.ngAdd.skipBrowserWebApis,
  );

  // api-service options
  protected readonly apiName = signal('location-tracker');
  protected readonly apiPreset = signal<BrowserApiPreset>('geolocation');
  protected readonly apiPath = signal('src/app/services');
  protected readonly apiFlat = signal(SCHEMATICS_PREVIEW_BUNDLE.defaults.apiService.flat);
  protected readonly apiSkipTests = signal(SCHEMATICS_PREVIEW_BUNDLE.defaults.apiService.skipTests);

  // signal-store options
  protected readonly storeName = signal('tasks');
  protected readonly storeEntity = signal('TaskItem');
  protected readonly storePath = signal('src/app/stores');
  protected readonly storeFlat = signal(SCHEMATICS_PREVIEW_BUNDLE.defaults.signalStore.flat);
  protected readonly storeSkipTests = signal(
    SCHEMATICS_PREVIEW_BUNDLE.defaults.signalStore.skipTests,
  );

  protected readonly cliCommand = computed(() => {
    switch (this.activeSchematic()) {
      case 'ng-add': {
        const parts = ['ng add @angular-helpers/schematics'];
        if (this.ngAddProject().trim()) {
          parts.push(`--project=${this.ngAddProject().trim()}`);
        }
        if (this.ngAddSkipInstall()) {
          parts.push('--skip-install');
        }
        if (this.ngAddSkipBrowserWebApis()) {
          parts.push('--skip-browser-web-apis');
        }
        return parts.join(' ');
      }
      case 'api-service': {
        const name = normalizeSchematicName(this.apiName(), 'location-tracker');
        const parts = [`ng generate @angular-helpers/schematics:api-service ${name}`];
        if (this.apiPreset() !== 'custom') {
          parts.push(`--api=${this.apiPreset()}`);
        }
        if (this.apiPath().trim()) {
          parts.push(`--path=${this.apiPath().trim()}`);
        }
        if (this.apiFlat()) {
          parts.push('--flat');
        }
        if (this.apiSkipTests()) {
          parts.push('--skip-tests');
        }
        return parts.join(' ');
      }
      case 'signal-store': {
        const name = normalizeSchematicName(this.storeName(), 'tasks');
        const parts = [`ng generate @angular-helpers/schematics:signal-store ${name}`];
        if (this.storeEntity().trim()) {
          parts.push(`--entity=${this.storeEntity().trim()}`);
        }
        if (this.storePath().trim()) {
          parts.push(`--path=${this.storePath().trim()}`);
        }
        if (this.storeFlat()) {
          parts.push('--flat');
        }
        if (this.storeSkipTests()) {
          parts.push('--skip-tests');
        }
        return parts.join(' ');
      }
    }
  });

  protected readonly generatedFiles = computed<readonly GeneratedFilePreview[]>(() => {
    switch (this.activeSchematic()) {
      case 'ng-add':
        return renderNgAddPreview({
          skipBrowserWebApis: this.ngAddSkipBrowserWebApis(),
        });

      case 'api-service':
        return renderApiServicePreview({
          name: this.apiName(),
          api: this.apiPreset(),
          path: this.apiPath(),
          flat: this.apiFlat(),
          skipTests: this.apiSkipTests(),
        });

      case 'signal-store':
        return renderSignalStorePreview({
          name: this.storeName(),
          entity: this.storeEntity(),
          path: this.storePath(),
          flat: this.storeFlat(),
          skipTests: this.storeSkipTests(),
        });
    }
  });

  protected readonly activeFile = computed(() => {
    const files = this.generatedFiles();
    return files[this.selectedFileIndex()] ?? null;
  });

  protected copyCliCommand(): void {
    void this.clipboardCopy.copy({
      text: this.cliCommand(),
      successAnnouncement: 'Angular CLI schematic command copied to clipboard',
      failureAnnouncement: 'Failed to copy Angular CLI schematic command to clipboard',
    });
  }
}
