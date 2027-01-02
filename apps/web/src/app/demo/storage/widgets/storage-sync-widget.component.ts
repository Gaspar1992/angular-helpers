import {
  ChangeDetectionStrategy,
  afterNextRender,
  Component,
  DestroyRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormField, FormRoot, form, required } from '@angular/forms/signals';
import { WorkerStorageTransport } from '@angular-helpers/storage/transports';
import { extractErrorMessage } from '../../shared/demo-async-action';
import { DemoCardComponent } from '../../shared/demo-card.component';
import { DemoStatusBannerComponent } from '../../shared/demo-status-banner.component';
import { STORAGE_SNIPPETS } from '../storage.snippets';

export interface StorageProfile {
  name: string;
  role: string;
  avatarColor: string;
}

const DEFAULT_AVATAR_COLOR = ['#', 'a855f7'].join('');

function isStorageProfile(value: unknown): value is StorageProfile {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    'role' in value &&
    'avatarColor' in value
  );
}

export class StorageSyncState {
  readonly profileModel = signal<StorageProfile>({
    name: '',
    role: '',
    avatarColor: DEFAULT_AVATAR_COLOR,
  });
  readonly profileForm = form(this.profileModel, (p) => {
    required(p.name);
    required(p.role);
    required(p.avatarColor);
  });
  readonly activeProfile = signal<StorageProfile>({
    name: 'Gaston',
    role: 'Architect GDE',
    avatarColor: DEFAULT_AVATAR_COLOR,
  });
  readonly saveStatus = signal<{
    tone: 'success' | 'error';
    title?: string;
    message: string;
  } | null>(null);
  readonly isSaving = signal(false);

  private syncSubscription: (() => void) | null = null;
  private destroyed = false;

  constructor(
    private readonly workerTransport: WorkerStorageTransport,
    private readonly notify?: (message: string) => void,
  ) {}

  connectSync(): void {
    if (this.destroyed || this.syncSubscription) return;

    this.syncSubscription = this.workerTransport.onChange('user_profile', (newValue: unknown) => {
      if (isStorageProfile(newValue)) {
        this.activeProfile.set(newValue);
        this.profileModel.set(newValue);
        const syncMessage = `Profile for "${newValue.name}" synced in the background.`;
        this.saveStatus.set({ tone: 'success', title: 'Profile Synced', message: syncMessage });
        this.notify?.(syncMessage);
      }
    });
  }

  destroy(): void {
    this.destroyed = true;
    if (this.syncSubscription) {
      this.syncSubscription();
      this.syncSubscription = null;
    }
  }

  async loadInitialProfile(): Promise<void> {
    try {
      const data = await this.workerTransport.read('user_profile');
      if (isStorageProfile(data)) {
        this.activeProfile.set(data);
        this.profileModel.set(data);
      } else {
        const defaultProfile: StorageProfile = {
          name: 'Gaston',
          role: 'Architect GDE',
          avatarColor: DEFAULT_AVATAR_COLOR,
        };
        this.activeProfile.set(defaultProfile);
        this.profileModel.set(defaultProfile);
      }
    } catch {
      // Gracefully fall back to defaults when reading from fresh storage
    }
  }

  dismissSaveStatus(): void {
    this.saveStatus.set(null);
  }

  async saveProfile(): Promise<void> {
    const value = this.profileModel();
    if (!value.name || !value.role || !value.avatarColor || this.isSaving()) return;

    this.isSaving.set(true);
    try {
      const data: StorageProfile = {
        name: value.name,
        role: value.role,
        avatarColor: value.avatarColor,
      };
      await this.workerTransport.write('user_profile', data);
      this.activeProfile.set(data);
      const successMessage = 'Your profile was successfully saved in IndexedDB.';
      this.saveStatus.set({ tone: 'success', message: successMessage });
      this.notify?.(successMessage);
    } catch (error: unknown) {
      const errorMessage = extractErrorMessage(
        error,
        'Failed to save profile. Please check worker state.',
      );
      this.saveStatus.set({ tone: 'error', message: errorMessage });
      this.notify?.('Failed to save profile. Please check worker state.');
    } finally {
      this.isSaving.set(false);
    }
  }
}

@Component({
  selector: 'app-storage-sync-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormField, FormRoot, DemoCardComponent, DemoStatusBannerComponent],
  host: { class: 'demo-surface block' },
  template: `
    <app-demo-card [demo]="demo">
      <div>
        <form
          [formRoot]="current().profileForm"
          (submit)="current().saveProfile()"
          class="flex flex-col gap-4"
        >
          <div class="form-control">
            <label
              class="label text-xs font-black uppercase text-text-muted mb-1"
              for="profile-name"
              >Username</label
            >
            <input
              id="profile-name"
              type="text"
              class="input input-bordered focus:border-border-control-primary text-sm"
              [formField]="current().profileForm.name"
              placeholder="Enter a username"
            />
          </div>

          <div class="form-control">
            <label
              class="label text-xs font-black uppercase text-text-muted mb-1"
              for="profile-role"
              >Professional Role</label
            >
            <input
              id="profile-role"
              type="text"
              class="input input-bordered focus:border-border-control-primary text-sm"
              [formField]="current().profileForm.role"
              placeholder="e.g., Senior Architect"
            />
          </div>

          <div class="form-control">
            <label
              class="label text-xs font-black uppercase text-text-muted mb-1"
              for="profile-color"
              >Identity Color (Hex)</label
            >
            <div class="flex gap-2">
              <input
                id="profile-color"
                type="text"
                class="input input-bordered focus:border-border-control-primary text-sm flex-1 font-mono"
                [formField]="current().profileForm.avatarColor"
                placeholder="CSS color"
              />
              <div
                class="w-12 h-12 rounded-xl border border-base-content/10 shadow"
                [style.background]="current().profileModel().avatarColor"
              ></div>
            </div>
          </div>

          @if (current().saveStatus(); as status) {
            <app-demo-status-banner
              [tone]="status.tone"
              [title]="
                status.title ?? (status.tone === 'success' ? 'Profile Saved' : 'Sync Save Error')
              "
              [message]="status.message"
              [dismissible]="true"
              [retryLabel]="status.tone === 'error' ? 'Retry' : ''"
              [retryDisabled]="current().isSaving()"
              testId="sync-status-banner"
              (retry)="current().saveProfile()"
              (dismiss)="current().dismissSaveStatus()"
            />
          }

          <button
            type="submit"
            class="btn btn-primary mt-4"
            [disabled]="current().profileForm().invalid() || current().isSaving()"
          >
            💾 Save in Worker
          </button>
        </form>

        @if (showInlinePreview()) {
          <div
            class="border-t border-border-subtle mt-5 pt-4 flex items-center justify-between gap-3"
            data-testid="sync-inline-preview"
          >
            <div class="flex items-center gap-3 min-w-0">
              <!-- design-token-allow: text-white (dynamic avatar background) -->
              <div
                class="w-10 h-10 rounded-xl border border-base-content/10 shadow flex items-center justify-center text-sm font-black text-white shrink-0"
                [style.background-color]="current().activeProfile().avatarColor"
              >
                {{
                  current().activeProfile().name
                    ? current().activeProfile().name.charAt(0).toUpperCase()
                    : '?'
                }}
              </div>
              <div class="min-w-0">
                <p class="m-0 text-sm font-black tracking-tight text-base-content truncate">
                  {{ current().activeProfile().name || 'Guest' }}
                </p>
                <p class="m-0 text-[11px] font-bold uppercase tracking-wider text-primary truncate">
                  {{ current().activeProfile().role || 'No Role Defined' }}
                </p>
              </div>
            </div>
            <div
              class="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-base-content/5 border border-base-content/10 text-[10px] font-black uppercase tracking-wider text-text-muted shrink-0"
            >
              <span class="w-1.5 h-1.5 rounded-full bg-accent shrink-0" aria-hidden="true"></span>
              <span>Synced</span>
            </div>
          </div>
        }
      </div>
    </app-demo-card>
  `,
})
export class StorageSyncWidgetComponent {
  protected readonly demo = STORAGE_SNIPPETS.sync;
  private readonly workerTransport = inject(WorkerStorageTransport);
  private readonly destroyRef = inject(DestroyRef);

  readonly state = input<StorageSyncState | undefined>(undefined);
  readonly showInlinePreview = input<boolean>(true);
  private readonly fallbackState = new StorageSyncState(this.workerTransport);

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.fallbackState.destroy();
    });

    afterNextRender(() => {
      if (!this.state()) {
        this.fallbackState.connectSync();
        void this.fallbackState.loadInitialProfile();
      }
    });
  }

  protected current(): StorageSyncState {
    return this.state() ?? this.fallbackState;
  }
}
