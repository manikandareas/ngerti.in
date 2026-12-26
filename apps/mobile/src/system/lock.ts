import {
  AuthenticationType,
  authenticateAsync,
  getEnrolledLevelAsync,
  isEnrolledAsync,
  SecurityLevel,
  supportedAuthenticationTypesAsync,
} from 'expo-local-authentication'
import Storage from 'expo-sqlite/kv-store'
import { Platform } from 'react-native'

import { copy } from '../copy'

const KEY = 'lock'

export type Biometric = 'face' | 'finger'

/** What this phone can ask for, or null when nothing is set up on it. */
export async function biometric(): Promise<Biometric | null> {
  if (!(await isEnrolledAsync())) return null
  const types = await supportedAuthenticationTypesAsync()

  return types.includes(AuthenticationType.FACIAL_RECOGNITION) ? 'face' : 'finger'
}

/** The name its owner knows it by. */
export function biometricName(kind: Biometric): string {
  const { faceId, touchId, ...names } = copy().lock.names

  return Platform.OS === 'ios' ? { face: faceId, finger: touchId }[kind] : names[kind]
}

/** How long someone may be away before the app asks again. */
export const AWAY_MS = 60_000

export const lockOn = () => Storage.getItemSync(KEY) === 'on'

/**
 * True when it was the owner. Falls back to the phone's own passcode. A phone without either
 * can open the app but cannot prove ownership for an approval.
 */
export async function prove(purpose: 'unlock' | 'approval' = 'unlock'): Promise<boolean> {
  if ((await getEnrolledLevelAsync()) === SecurityLevel.NONE) return purpose === 'unlock'
  const { success } = await authenticateAsync({
    promptMessage: copy().lock.why,
    cancelLabel: copy().common.cancel,
  })

  return success
}

/** Turning it on or off both need the owner. Returns what it is now. */
export async function setLock(on: boolean): Promise<boolean> {
  if (on !== lockOn() && (await prove())) Storage.setItemSync(KEY, on ? 'on' : 'off')

  return lockOn()
}
