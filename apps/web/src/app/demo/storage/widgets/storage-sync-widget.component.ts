import { afterNextRender, Component, inject, input, signal } from '@angular/core';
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
  readonly saveStatus = signal<{ tone: 'success' | 'error'; message: string } | null>(null);
  readonly isSaving = signal(false);

  constructor(
    private readonly workerTransport: WorkerStorageTransport,
    private readonly notify?: (message: string) => void,
  ) {}

  async loadInitialProfile(): Promise<void> {
    try {
      const data = await this.workerTransport.read('user_profile');
      if (
        data &&
        typeof data === 'object' &&
        'name' in data &&
        'role' in data &&
        'avatarColor' in data
      ) {
        const profile = data as StorageProfile;
        this.activeProfile.set(profile);
        this.profileModel.set(profile);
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
              class="input input-bordered focus:border-primary/50 text-sm"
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
              class="input input-bordered focus:border-primary/50 text-sm"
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
                class="input input-bordered focus:border-primary/50 text-sm flex-1 font-mono"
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
              [title]="status.tone === 'success' ? 'Profile Saved' : 'Sync Save Error'"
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
      </div>
    </app-demo-card>
  `,
})
export class StorageSyncWidgetComponent {
  protected readonly demo = STORAGE_SNIPPETS.sync;
  private readonly workerTransport = inject(WorkerStorageTransport);

  readonly state = input<StorageSyncState | undefined>(undefined);
  private readonly fallbackState = new StorageSyncState(this.workerTransport);

  constructor() {
    afterNextRender(() => {
      if (!this.state()) {
        void this.fallbackState.loadInitialProfile();
      }
    });
  }

  protected current(): StorageSyncState {
    return this.state() ?? this.fallbackState;
  }
}
