import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { LiveAnnouncerService } from '@angular-helpers/browser-web-apis/a11y';
import { injectClipboard } from '@angular-helpers/browser-web-apis/clipboard';
import { CodeBlockComponent } from '../../../docs/shared/code-block/code-block.component';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { SCHEMATICS_SNIPPETS } from '../schematics.snippets';

export type SchematicKind = 'ng-add' | 'api-service' | 'signal-store';

export const SCHEMATIC_INITIAL_KIND = new InjectionToken<SchematicKind>('SCHEMATIC_INITIAL_KIND');

let nextWidgetInstanceId = 0;

type ApiPreset =
  | 'custom'
  | 'geolocation'
  | 'clipboard'
  | 'battery'
  | 'notifications'
  | 'fullscreen'
  | 'wake-lock'
  | 'web-share';

interface GeneratedFilePreview {
  readonly path: string;
  readonly language: string;
  readonly content: string;
}

function toDasherized(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return cleaned || fallback;
}

function toPascalCase(dasherized: string): string {
  return dasherized
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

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

          <!-- File Tabs -->
          <div class="flex flex-wrap items-center gap-1.5">
            @for (file of generatedFiles(); track file.path; let idx = $index) {
              <button
                type="button"
                class="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary"
                [class.bg-primary/15]="selectedFileIndex() === idx"
                [class.text-primary]="selectedFileIndex() === idx"
                [class.border-primary/35]="selectedFileIndex() === idx"
                [class.bg-base-200/70]="selectedFileIndex() !== idx"
                [class.text-base-content/80]="selectedFileIndex() !== idx"
                [class.border-base-content/10]="selectedFileIndex() !== idx"
                (click)="selectedFileIndex.set(idx)"
              >
                {{ file.path }}
              </button>
            }
          </div>

          @if (activeFile(); as file) {
            <app-code-block
              [code]="file.content"
              [language]="file.language"
              [filename]="file.path"
            />
          }
        </section>
      </div>
    </app-demo-card>
  `,
})
export class SchematicsRunnerWidgetComponent {
  private readonly clipboard = injectClipboard({ legacy: true, copiedDuring: 1800 });
  private readonly destroyRef = inject(DestroyRef);
  private readonly liveAnnouncer = inject(LiveAnnouncerService);
  private readonly injectedSchematic = inject(SCHEMATIC_INITIAL_KIND, { optional: true });
  private failureResetTimer: ReturnType<typeof setTimeout> | null = null;
  private isDestroyed = false;

  readonly schematic = input<SchematicKind | undefined>(undefined);

  protected readonly optionsHeadingId = `schematics-options-heading-${++nextWidgetInstanceId}`;

  protected readonly activeSchematic = computed<SchematicKind>(
    () => this.schematic() ?? this.injectedSchematic ?? 'ng-add',
  );

  protected readonly activeDemo = computed(() => SCHEMATICS_SNIPPETS[this.activeSchematic()]);

  protected readonly apiPresets: readonly ApiPreset[] = [
    'geolocation',
    'clipboard',
    'battery',
    'notifications',
    'fullscreen',
    'wake-lock',
    'web-share',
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
  protected readonly copyFailed = signal(false);
  protected readonly copied = computed(() => this.clipboard.copied() && !this.copyFailed());

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.isDestroyed = true;
      this.clearFailureResetTimer();
    });
  }

  // ng-add options
  protected readonly ngAddProject = signal('');
  protected readonly ngAddSkipInstall = signal(false);

  // api-service options
  protected readonly apiName = signal('location-tracker');
  protected readonly apiPreset = signal<ApiPreset>('geolocation');
  protected readonly apiPath = signal('src/app/services');
  protected readonly apiFlat = signal(false);
  protected readonly apiSkipTests = signal(false);

  // signal-store options
  protected readonly storeName = signal('tasks');
  protected readonly storeEntity = signal('TaskItem');
  protected readonly storePath = signal('src/app/stores');
  protected readonly storeFlat = signal(false);
  protected readonly storeSkipTests = signal(false);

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
        return parts.join(' ');
      }
      case 'api-service': {
        const name = toDasherized(this.apiName(), 'location-tracker');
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
        const name = toDasherized(this.storeName(), 'tasks');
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
        return [
          {
            path: 'src/app/app.config.ts',
            language: 'typescript',
            content: `import { ApplicationConfig } from '@angular/core';
import { provideBrowserWebApis } from '@angular-helpers/browser-web-apis';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserWebApis(),
  ],
};`,
          },
          {
            path: 'package.json (dependency)',
            language: 'json',
            content: `{
  "dependencies": {
    "@angular-helpers/browser-web-apis": "^22.0.0"
  }
}`,
          },
        ];

      case 'api-service': {
        const dash = toDasherized(this.apiName(), 'location-tracker');
        const className = `${toPascalCase(dash)}Service`;
        const baseDir = this.apiPath().trim().replace(/\/+$/, '') || 'src/app/services';
        const dir = this.apiFlat() ? baseDir : `${baseDir}/${dash}`;
        const preset = this.apiPreset();
        const files: GeneratedFilePreview[] = [
          {
            path: `${dir}/${dash}.service.ts`,
            language: 'typescript',
            content: `import { Injectable, inject, signal } from '@angular/core';
import { injectPlatform } from '@angular-helpers/core';

@Injectable({ providedIn: 'root' })
export class ${className} {
  private readonly platform = injectPlatform();
  readonly apiPreset = '${preset}';
  readonly status = signal<'idle' | 'ready' | 'unsupported'>(
    this.platform.isBrowser ? 'ready' : 'unsupported',
  );
}`,
          },
        ];
        if (!this.apiSkipTests()) {
          files.push({
            path: `${dir}/${dash}.service.spec.ts`,
            language: 'typescript',
            content: `import { TestBed } from '@angular/core/testing';
import { ${className} } from './${dash}.service';

describe('${className}', () => {
  it('initializes in browser context', () => {
    const service = TestBed.inject(${className});
    expect(service.apiPreset).toBe('${preset}');
  });
});`,
          });
        }
        return files;
      }

      case 'signal-store': {
        const dash = toDasherized(this.storeName(), 'tasks');
        const className = `${toPascalCase(dash)}Store`;
        const entity = this.storeEntity().trim() || `${toPascalCase(dash)}Item`;
        const baseDir = this.storePath().trim().replace(/\/+$/, '') || 'src/app/stores';
        const dir = this.storeFlat() ? baseDir : `${baseDir}/${dash}`;
        const files: GeneratedFilePreview[] = [
          {
            path: `${dir}/${dash}.store.ts`,
            language: 'typescript',
            content: `import { Injectable, computed, signal } from '@angular/core';

export interface ${entity} {
  readonly id: string;
  readonly label: string;
}

@Injectable({ providedIn: 'root' })
export class ${className} {
  private readonly _items = signal<readonly ${entity}[]>([]);
  readonly items = this._items.asReadonly();
  readonly count = computed(() => this._items().length);

  add(item: ${entity}): void {
    this._items.update((list) => [...list, item]);
  }
}`,
          },
        ];
        if (!this.storeSkipTests()) {
          files.push({
            path: `${dir}/${dash}.store.spec.ts`,
            language: 'typescript',
            content: `import { TestBed } from '@angular/core/testing';
import { ${className} } from './${dash}.store';

describe('${className}', () => {
  it('adds items and updates computed count', () => {
    const store = TestBed.inject(${className});
    store.add({ id: '1', label: 'First item' });
    expect(store.count()).toBe(1);
  });
});`,
          });
        }
        return files;
      }
    }
  });

  protected readonly activeFile = computed(() => {
    const files = this.generatedFiles();
    return files[this.selectedFileIndex()] ?? null;
  });

  protected copyCliCommand(): void {
    if (!this.clipboard.isSupported()) {
      return;
    }
    const cmd = this.cliCommand();
    void this.clipboard.writeText(cmd).then((ok) => {
      if (this.isDestroyed) {
        return;
      }
      if (ok) {
        this.clearFailureResetTimer();
        this.copyFailed.set(false);
        this.liveAnnouncer.announce('Angular CLI schematic command copied to clipboard');
        return;
      }
      this.showCopyFailure();
      this.liveAnnouncer.announce('Failed to copy Angular CLI schematic command to clipboard');
    });
  }

  private showCopyFailure(): void {
    this.clearFailureResetTimer();
    this.copyFailed.set(true);
    this.failureResetTimer = setTimeout(() => {
      this.copyFailed.set(false);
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
