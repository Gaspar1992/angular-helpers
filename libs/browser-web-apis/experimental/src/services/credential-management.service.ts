import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';

export interface PasswordCredentialData {
  id: string;
  password: string;
  name?: string;
  iconURL?: string;
}

export interface PublicKeyCredentialOptions {
  challenge: BufferSource;
  rp: { name: string; id?: string };
  user: {
    id: BufferSource;
    name: string;
    displayName: string;
  };
  pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
  timeout?: number;
  attestation?: AttestationConveyancePreference;
  authenticatorSelection?: AuthenticatorSelectionCriteria;
}

export interface CredentialResult {
  id: string;
  type: string;
}

@Injectable({
  providedIn: 'root',
})
export class CredentialManagementService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'credential-management';
  }

  /** Returns true when the Credential Management API (navigator.credentials) is available. */
  override isSupported(): boolean {
    return (
      this.isBrowserEnvironment() && Boolean(this.navigator && 'credentials' in this.navigator)
    );
  }

  /** Returns true when WebAuthn (PublicKeyCredential) is supported by the browser. */
  isPublicKeySupported(): boolean {
    return this.isSupported() && Boolean(this.window && 'PublicKeyCredential' in this.window);
  }

  /** Retrieves a stored or federated credential matching the given CredentialRequestOptions. */
  async get(options?: CredentialRequestOptions): Promise<Credential | null> {
    if (!this.isSupported()) {
      throw this.createError('Credential Management API not supported', undefined, 'NOT_SUPPORTED');
    }
    return this.navigator.credentials.get(options);
  }

  /** Stores a Credential in the browser's credential manager. */
  async store(credential: Credential): Promise<void> {
    if (!this.isSupported()) {
      throw this.createError('Credential Management API not supported', undefined, 'NOT_SUPPORTED');
    }
    await this.navigator.credentials.store(credential);
  }

  /** Creates a PasswordCredential from the provided user credentials data. */
  async createPasswordCredential(data: PasswordCredentialData): Promise<Credential> {
    if (!this.isSupported()) {
      throw this.createError('Credential Management API not supported', undefined, 'NOT_SUPPORTED');
    }
    return this.navigator.credentials.create({
      password: data,
    } as CredentialCreationOptions) as Promise<Credential>;
  }

  /** Creates a new WebAuthn PublicKeyCredential (passkey or security key) using the provided options. */
  async createPublicKeyCredential(options: PublicKeyCredentialOptions): Promise<Credential | null> {
    if (!this.isPublicKeySupported()) {
      throw this.createError('PublicKeyCredential API not supported', undefined, 'NOT_SUPPORTED');
    }
    return this.navigator.credentials.create({
      publicKey: options as unknown as PublicKeyCredentialCreationOptions,
    });
  }

  /** Prevents automatic silent sign-in on subsequent visits until the user explicitly signs in again. */
  async preventSilentAccess(): Promise<void> {
    if (!this.isSupported()) return;
    await this.navigator.credentials.preventSilentAccess();
  }

  /** Checks whether conditional UI mediation (passkey autofill) is supported by the browser. */
  async isConditionalMediationAvailable(): Promise<boolean> {
    if (!this.isPublicKeySupported()) return false;
    if ('isConditionalMediationAvailable' in PublicKeyCredential) {
      return (
        PublicKeyCredential as unknown as {
          isConditionalMediationAvailable: () => Promise<boolean>;
        }
      ).isConditionalMediationAvailable();
    }
    return false;
  }
}
