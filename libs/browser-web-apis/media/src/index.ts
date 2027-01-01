// Media & speech services
export { CameraService } from './services/camera.service';
export { MediaDevicesService } from './services/media-devices.service';
export {
  MediaRecorderService,
  type RecordingState,
  type RecordingOptions,
  type RecordingResult,
} from './services/media-recorder.service';
export {
  WebAudioService,
  type AudioContextState,
  type AudioAnalyserData,
  type WatchAnalyserOptions,
} from './services/web-audio.service';
export {
  SpeechSynthesisService,
  type SpeechState,
  type SpeechOptions,
} from './services/speech-synthesis.service';
export {
  SpeechRecognitionService,
  type SpeechRecognitionResult,
  type SpeechRecognitionEvent,
  type SpeechRecognitionConfig,
} from './services/speech-recognition.service';

// Directives
export { VoiceInputDirective } from './directives/voice-input.directive';

// Interfaces
export * from './interfaces/media.interface';

// Signal inject* functions
export {
  injectSpeechRecognition,
  type SpeechRecognitionRef,
} from './fns/inject-speech-recognition';
export * from './fns/inject-speech-synthesis';
export { injectUserMedia, type UserMediaOptions, type UserMediaRef } from './fns/inject-user-media';
export {
  injectDisplayMedia,
  type DisplayMediaOptions,
  type DisplayMediaRef,
} from './fns/inject-display-media';
export {
  injectMediaDevicesList,
  type MediaDevicesListOptions,
  type MediaDevicesListRef,
} from './fns/inject-media-devices-list';

// Providers
export { provideCamera } from './providers/camera';
export { provideMediaDevices } from './providers/media-devices';
export { provideMediaRecorder } from './providers/media-recorder';
export { provideWebAudio } from './providers/web-audio';
export { provideSpeechSynthesis } from './providers/speech-synthesis';
export { provideSpeechRecognition } from './providers/speech-recognition';
