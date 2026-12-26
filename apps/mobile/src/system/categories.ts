import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'

import { copy } from '../copy'

const stay = { opensAppToForeground: false }
const open = { opensAppToForeground: true }

/** Defining a channel or action does not request permission. */
export async function registerCategories() {
  const words = copy().push
  const textInput = { submitButtonTitle: words.send, placeholder: words.replyHint }
  const android = Platform.OS === 'android'

  if (android) {
    const { HIGH, DEFAULT, LOW } = Notifications.AndroidImportance

    await Promise.all([
      Notifications.setNotificationChannelAsync('decisions', {
        name: words.decisions,
        importance: HIGH,
        sound: 'default',
      }),
      Notifications.setNotificationChannelAsync('updates', {
        name: words.updates,
        importance: DEFAULT,
      }),
      Notifications.setNotificationChannelAsync('running', {
        name: words.running,
        importance: LOW,
        sound: null,
        enableVibrate: false,
        showBadge: false,
      }),
    ])
  }
  await Promise.all([
    Notifications.setNotificationCategoryAsync('NGERTIIN_PERMISSION', [
      { identifier: 'deny', buttonTitle: words.deny, options: { ...stay, isDestructive: true } },
      {
        identifier: 'approve',
        buttonTitle: words.approveOnce,
        options: android ? open : { ...stay, isAuthenticationRequired: true },
      },
    ]),
    Notifications.setNotificationCategoryAsync('NGERTIIN_QUESTION', [
      { identifier: 'reply', buttonTitle: words.reply, textInput, options: stay },
      { identifier: 'open', buttonTitle: words.open, options: open },
    ]),
    Notifications.setNotificationCategoryAsync('REPLY', [
      { identifier: 'open-reply', buttonTitle: words.reply, options: open },
    ]),
  ])
}
