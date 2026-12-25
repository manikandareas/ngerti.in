import * as Haptics from 'expo-haptics'

// A phone without a motor, or with haptics turned off, rejects. That is not an error here.
const quiet = (played: Promise<void>) => void played.catch(() => undefined)

export const haptics = {
  select: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  threshold: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  success: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  warning: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
}
