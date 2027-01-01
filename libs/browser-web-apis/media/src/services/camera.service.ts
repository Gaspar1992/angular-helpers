import { Injectable } from '@angular/core';
import { BrowserApiBaseService } from '@angular-helpers/browser-web-apis/common';
import type { BrowserCapabilityId } from '@angular-helpers/browser-web-apis/common';

@Injectable()
export class CameraService extends BrowserApiBaseService {
  private currentStream: MediaStream | null = null;
  private destroyRegistered = false;

  protected override getApiName(): string {
    return 'camera';
  }

  protected override getCapabilityId(): BrowserCapabilityId {
    return 'camera';
  }

  protected override ensureSupported(): void {
    super.ensureSupported();
    if (!this.navigator?.mediaDevices?.getUserMedia) {
      throw this.createError(
        'Camera API not supported — getUserMedia missing or HTTPS required',
        undefined,
        this.window && !this.window.isSecureContext ? 'INSECURE_CONTEXT' : 'NOT_SUPPORTED',
      );
    }
  }

  /** Requests camera access via getUserMedia with the given constraints and starts the active video stream. */
  async startCamera(constraints?: MediaStreamConstraints): Promise<MediaStream> {
    this.ensureSupported();

    if (this.currentStream) {
      this.stopCamera();
    }

    try {
      const streamConstraints: MediaStreamConstraints = constraints || {
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
      };

      this.currentStream = await this.navigator.mediaDevices.getUserMedia(streamConstraints);
      if (!this.destroyRegistered) {
        this.destroyRegistered = true;
        this.destroyRef.onDestroy(() => this.stopCamera());
      }
      return this.currentStream;
    } catch (error: unknown) {
      this.logError('Error starting camera:', error);

      if (error instanceof Error && error.name === 'NotAllowedError') {
        throw this.createError(
          'Camera permission denied by user. Please allow camera access in your browser settings and refresh the page.',
          error,
        );
      } else if (error instanceof Error && error.name === 'NotFoundError') {
        throw this.createError(
          'No camera device found. Please connect a camera and try again.',
          error,
        );
      } else if (error instanceof Error && error.name === 'NotReadableError') {
        throw this.createError(
          'Camera is already in use by another application. Please close other applications using the camera and try again.',
          error,
        );
      } else if (error instanceof Error && error.name === 'OverconstrainedError') {
        throw this.createError(
          'Camera constraints cannot be satisfied. Try with different camera settings.',
          error,
        );
      } else {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
        throw this.createError(`Camera error: ${errorMessage}`, error);
      }
    }
  }

  /** Stops all tracks on the active camera MediaStream and releases the camera hardware. */
  stopCamera(): void {
    if (this.currentStream) {
      this.currentStream.getTracks().forEach((track: MediaStreamTrack) => {
        track.stop();
      });
      this.currentStream = null;
    }
  }

  /** Switches the active camera stream to the specified video input deviceId using the provided constraints. */
  async switchCamera(
    deviceId: string,
    constraints: MediaStreamConstraints = {
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    },
  ): Promise<MediaStream> {
    this.stopCamera();

    const finalConstraints: MediaStreamConstraints = {
      video:
        constraints.video && typeof constraints.video === 'object'
          ? { ...constraints.video, deviceId: { exact: deviceId } }
          : { deviceId: { exact: deviceId } },
    };

    return this.startCamera(finalConstraints);
  }

  /** Returns the MediaTrackCapabilities for the given video device, or null if unavailable. */
  async getCameraCapabilities(deviceId: string): Promise<MediaTrackCapabilities | null> {
    this.ensureSupported();

    try {
      const activeTrack = this.currentStream
        ?.getVideoTracks()
        .find((t) => t.getSettings().deviceId === deviceId);

      if (activeTrack) {
        return activeTrack.getCapabilities() ?? null;
      }

      const stream = await this.navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId } },
      });

      const videoTrack = stream.getVideoTracks()[0];
      const capabilities = videoTrack.getCapabilities();
      stream.getTracks().forEach((track: MediaStreamTrack) => track.stop());

      return capabilities ?? null;
    } catch (error) {
      this.logError('Error getting camera capabilities:', error);
      return null;
    }
  }

  /** Returns the currently active camera MediaStream, or null if no stream is running. */
  getCurrentStream(): MediaStream | null {
    return this.currentStream;
  }

  /** Returns true when a camera MediaStream is currently active. */
  isStreaming(): boolean {
    return this.currentStream !== null;
  }

  /** Lists all available video input (videoinput) media devices. */
  async getVideoInputDevices(): Promise<MediaDeviceInfo[]> {
    this.ensureSupported();

    try {
      const devices = await this.navigator.mediaDevices.enumerateDevices();
      return devices.filter((device) => device.kind === 'videoinput');
    } catch (error) {
      this.logError('Error enumerating video devices:', error);
      throw this.createError('Failed to enumerate video devices', error);
    }
  }

  // Direct access to native camera API
  /** Returns the underlying native navigator.mediaDevices object. */
  getNativeMediaDevices(): MediaDevices {
    this.ensureSupported();
    return this.navigator.mediaDevices;
  }
}
