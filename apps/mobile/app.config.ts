import type { ExpoConfig } from 'expo/config'

// PLACEHOLDER WORDING: every iOS permission text lives here until the final words are written.
const usage = {
  camera: 'Ngertiin uses the camera to take photos and scan codes.',
  microphone: 'Ngertiin uses the microphone so you can talk to your Bots.',
  speech: 'Ngertiin turns your speech into text.',
  photos: 'Ngertiin uses the photos you pick as attachments.',
  faceId: 'Ngertiin uses Face ID to unlock the app.',
}

const config: ExpoConfig = {
  name: 'Ngertiin',
  slug: 'ngertiin',
  scheme: 'ngertiin',
  version: '1.0.0',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  runtimeVersion: { policy: 'fingerprint' },
  ios: {
    // A free Apple ID signs its own test ID, so the real one stays free for the paid team.
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'ai.ngertiin.ios',
    supportsTablet: false,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  android: { package: 'ai.ngertiin.android' },
  plugins: [
    'expo-router',
    'expo-splash-screen',
    'expo-font',
    'expo-localization',
    'expo-sqlite',
    'expo-sharing',
    'expo-web-browser',
    [
      'expo-build-properties',
      { ios: { deploymentTarget: '17.0' }, android: { minSdkVersion: 29 } },
    ],
    ['expo-camera', { cameraPermission: usage.camera, microphonePermission: usage.microphone }],
    [
      'expo-image-picker',
      {
        photosPermission: usage.photos,
        cameraPermission: usage.camera,
        microphonePermission: usage.microphone,
      },
    ],
    ['expo-local-authentication', { faceIDPermission: usage.faceId }],
    ['expo-secure-store', { faceIDPermission: usage.faceId }],
    [
      'expo-speech-recognition',
      { microphonePermission: usage.microphone, speechRecognitionPermission: usage.speech },
    ],
  ],
}

export default config
