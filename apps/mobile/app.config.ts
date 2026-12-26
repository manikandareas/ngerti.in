import english from './locales/en.json'

import type { ExpoConfig } from 'expo/config'

const { ios: usage } = english

const config: ExpoConfig = {
  name: 'Ngertiin',
  slug: 'ngertiin',
  scheme: 'ngertiin',
  version: '1.0.0',
  icon: './assets/icon.png',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  runtimeVersion: { policy: 'fingerprint' },
  ios: {
    // A free Apple ID signs its own test ID, so the real one stays free for the paid team.
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'ai.ngertiin.ios',
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      CFBundleAllowMixedLocalizations: true,
      NSLocalNetworkUsageDescription: usage.NSLocalNetworkUsageDescription,
    },
  },
  android: { package: 'ai.ngertiin.android' },
  locales: { en: './locales/en.json', id: './locales/id.json' },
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
    [
      'expo-camera',
      {
        cameraPermission: usage.NSCameraUsageDescription,
        microphonePermission: usage.NSMicrophoneUsageDescription,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: usage.NSPhotoLibraryUsageDescription,
        cameraPermission: usage.NSCameraUsageDescription,
        microphonePermission: usage.NSMicrophoneUsageDescription,
      },
    ],
    ['expo-local-authentication', { faceIDPermission: usage.NSFaceIDUsageDescription }],
    ['expo-secure-store', { faceIDPermission: usage.NSFaceIDUsageDescription }],
    [
      'expo-speech-recognition',
      {
        microphonePermission: usage.NSMicrophoneUsageDescription,
        speechRecognitionPermission: usage.NSSpeechRecognitionUsageDescription,
      },
    ],
  ],
}

export default config
