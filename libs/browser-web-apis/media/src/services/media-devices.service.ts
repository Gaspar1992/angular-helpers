import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

interface DisplayMediaConstraints {
  video?: boolean | MediaTrackConstraints;
  audio?: boolean | MediaTrackConstraints;
}

@Injectable()
export class MediaDevicesService extends BrowserApiBaseService {
  protected override getApiName(): string {
    return 'media-devices';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'mediaDevices';
  }

  protected override ensureSupported(): void {
    super.ensureSupported();
    if (!this.navigator?.mediaDevices) {
      throw this.createError(
        'MediaDevices API not supported — a secure context (HTTPS) is required',
        undefined,
        this.window && !this.window.isSecureContext ? 'INSECURE_CONTEXT' : 'NOT_SUPPORTED',
      );
    }
  }

  /** Enumerates and resolves with all available media input and output devices. */
  async getDevices(): Promise<MediaDeviceInfo[]> {
    this.ensureSupported();

    try {
      const devices = await this.navigator.mediaDevices.enumerateDevices();
      return devices;
    } catch (error) {
      this.logError('Error enumerating devices:', error);
      throw this.createError('Failed to enumerate media devices', error);
    }
  }

  /** Requests a camera and/or microphone MediaStream matching the provided MediaStreamConstraints. */
  async getUserMedia(constraints?: MediaStreamConstraints): Promise<MediaStream> {
    this.ensureSupported();

    try {
      const defaultConstraints: MediaStreamConstraints = {
        video: true,
        audio: true,
      };

      const finalConstraints = constraints || defaultConstraints;
      return await this.navigator.mediaDevices.getUserMedia(finalConstraints);
    } catch (error) {
      this.logError('Error getting user media:', error);
      throw this.handleMediaError(error);
    }
  }

  /** Prompts the user to capture a screen, window, or tab as a MediaStream. */
  async getDisplayMedia(constraints?: DisplayMediaConstraints): Promise<MediaStream> {
    this.ensureSupported();

    if (!('getDisplayMedia' in this.navigator.mediaDevices)) {
      throw this.createError(
        'Display media API not supported in this browser',
        undefined,
        'NOT_SUPPORTED',
      );
    }

    try {
      const defaultConstraints: DisplayMediaConstraints = {
        video: true,
        audio: false,
      };

      const finalConstraints = constraints || defaultConstraints;
      return await this.navigator.mediaDevices.getDisplayMedia(finalConstraints);
    } catch (error) {
      this.logError('Error getting display media:', error);
      throw this.createError('Failed to get display media', error);
    }
  }

  /** Returns an Observable that emits updated MediaDeviceInfo[] lists whenever devices are connected or disconnected. */
  watchDeviceChanges(): Observable<MediaDeviceInfo[]> {
    this.ensureSupported();

    return new Observable<MediaDeviceInfo[]>((observer) => {
      const handleDeviceChange = async () => {
        try {
          const devices = await this.navigator.mediaDevices.enumerateDevices();
          observer.next(devices);
        } catch (error) {
          this.logError('Error handling device change:', error);
        }
      };

      // Listen for device changes
      this.navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);

      // Get initial devices
      handleDeviceChange();

      return () => {
        this.navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      };
    });
  }

  /** Enumerates and resolves with all available video input devices. */
  getVideoInputDevices(): Promise<MediaDeviceInfo[]> {
    return this.getDevicesByKind('videoinput');
  }

  /** Enumerates and resolves with all available audio input (microphone) devices. */
  getAudioInputDevices(): Promise<MediaDeviceInfo[]> {
    return this.getDevicesByKind('audioinput');
  }

  /** Enumerates and resolves with all available audio output (speaker) devices. */
  getAudioOutputDevices(): Promise<MediaDeviceInfo[]> {
    return this.getDevicesByKind('audiooutput');
  }

  private async getDevicesByKind(kind: MediaDeviceKind): Promise<MediaDeviceInfo[]> {
    const devices = await this.getDevices();
    return devices.filter((device) => device.kind === kind);
  }

  private handleMediaError(error: unknown): Error {
    let message: string;

    if (error instanceof Error) {
      switch (error.name) {
        case 'NotAllowedError':
          message = 'Permission denied by user';
          break;
        case 'NotFoundError':
          message = 'No media device found';
          break;
        case 'NotReadableError':
          message = 'Media device is already in use';
          break;
        case 'OverconstrainedError':
          message = 'Media constraints cannot be satisfied';
          break;
        case 'TypeError':
          message = 'Invalid media constraints provided';
          break;
        default:
          message = `Media error: ${error.message}`;
      }
    } else {
      message = 'Unknown media error occurred';
    }

    return this.createError(message, error);
  }

  // Direct access to native media devices API
  /** Returns the underlying native navigator.mediaDevices object. */
  getNativeMediaDevices(): MediaDevices {
    this.ensureSupported();
    return this.navigator.mediaDevices;
  }
}
