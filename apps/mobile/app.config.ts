import { readFileSync } from 'node:fs'

import english from './locales/en.json'

import type { ExpoConfig } from 'expo/config'

const { ios: usage } = english
const bundleId = process.env.IOS_BUNDLE_ID ?? 'ai.ngertiin.ios'
const projectId = process.env.EAS_PROJECT_ID
const googleServicesFile = process.env.GOOGLE_SERVICES_JSON
// Only Firebase's public project id belongs in the JS app. The config file stays in the build.
const firebase = googleServicesFile
  ? (JSON.parse(readFileSync(googleServicesFile, 'utf8')) as {
      project_info?: { project_id?: string }
    })
  : undefined
const apsMode = process.env.EAS_BUILD_PROFILE ? 'production' : 'development'

const config: ExpoConfig = {
  name: 'Ngertiin',
  slug: 'ngertiin',
  scheme: 'ngertiin',
  version: '1.0.0',
  icon: './assets/icon.png',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  runtimeVersion: { policy: 'fingerprint' },
  updates: projectId ? { url: `https://u.expo.dev/${projectId}` } : { enabled: false },
  extra: {
    ...(projectId ? { eas: { projectId } } : {}),
    fcmProjectId: firebase?.project_info?.project_id ?? process.env.EXPO_PUBLIC_FCM_PROJECT_ID,
  },
  ios: {
    entitlements: { 'aps-environment': apsMode },
    // A free Apple ID signs its own test ID, so the real one stays free for the paid team.
    bundleIdentifier: bundleId,
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      CFBundleAllowMixedLocalizations: true,
      NSLocalNetworkUsageDescription: usage.NSLocalNetworkUsageDescription,
    },
  },
  android: { package: 'ai.ngertiin.android', googleServicesFile },
  locales: { en: './locales/en.json', id: './locales/id.json' },
  plugins: [
    'expo-router',
    'expo-splash-screen',
    'expo-font',
    'expo-localization',
    'expo-sqlite',
    [
      'expo-sharing',
      {
        ios: {
          enabled: true,
          appGroupId: `group.${bundleId}`,
          activationRule: {
            supportsText: true,
            supportsWebUrlWithMaxCount: 1,
            supportsImageWithMaxCount: 1,
            supportsMovieWithMaxCount: 1,
            supportsFileWithMaxCount: 1,
          },
        },
        android: { enabled: true, singleShareMimeTypes: ['*/*'] },
      },
    ],
    'expo-web-browser',
    [
      'expo-notifications',
      {
        icon: './assets/notification.png',
        color: '#FF826D',
        enableBackgroundRemoteNotifications: true,
        mode: apsMode,
      },
    ],
    [
      'expo-widgets',
      {
        bundleIdentifier: `${bundleId}.ExpoWidgetsTarget`,
        groupIdentifier: `group.${bundleId}`,
        enablePushNotifications: true,
        frequentUpdates: true,
        enableAndroid: true,
        widgets: [
          {
            name: 'Office',
            displayName: 'Kantor',
            description: 'Bot yang sedang bekerja',
            ios: { supportedFamilies: ['systemMedium'] },
            android: { targetCellWidth: 4, targetCellHeight: 2 },
          },
          {
            name: 'Waiting',
            displayName: 'Menunggu kamu',
            description: 'Keputusan yang menunggu',
            ios: { supportedFamilies: ['systemSmall', 'accessoryCircular', 'accessoryInline'] },
            android: { targetCellWidth: 2, targetCellHeight: 2 },
          },
          {
            name: 'Talk',
            displayName: 'Bicara ke Bot',
            description: 'Beri tugas dengan suara',
            ios: { supportedFamilies: ['systemSmall'] },
            android: { targetCellWidth: 2, targetCellHeight: 2 },
          },
        ],
      },
    ],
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
