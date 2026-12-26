import ExpoModulesCore
import ExpoNotifications
import UIKit
import UserNotifications

public final class DecisionActionsSubscriber: ExpoAppDelegateSubscriber {
  // UNUserNotificationCenter holds its delegate weakly. The subscriber lives for the app process.
  private let handler = DecisionNotificationHandler()

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let center = UNUserNotificationCenter.current()
    if center.delegate === NotificationCenterManager.shared {
      center.delegate = handler
    }
    return true
  }
}

/// Expo 58 forwards every response to every registered delegate and then finishes it immediately.
/// Intercept only our buttons before that fan-out, even when React has never started.
private final class DecisionNotificationHandler: NSObject, UNUserNotificationCenterDelegate {
  private let expo = NotificationCenterManager.shared

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let request = response.notification.request
    let categoryID = request.content.categoryIdentifier
    guard ["NGERTIIN_PERMISSION", "NGERTIIN_QUESTION"].contains(categoryID),
          ["approve", "deny", "reply"].contains(response.actionIdentifier)
    else {
      // The Expo emitter and manager can both call their completion. Finish iOS only once.
      expo.userNotificationCenter(center, didReceive: response, withCompletionHandler: {})
      completionHandler()
      return
    }
    guard let answer = DecisionAnswer(response) else {
      completionHandler()
      return
    }

    Task {
      defer { completionHandler() }
      let categories = await center.notificationCategories()
      let category = categories.first { $0.identifier == categoryID }
      let key = await answer.send(category: category)
      guard answer.origin.allowed else { return }

      // A receipt is tappable, with no action buttons, grant, user text or original APNs payload.
      let content = UNMutableNotificationContent()
      content.title = request.content.title
      content.threadIdentifier = request.content.threadIdentifier
      content.body = NSLocalizedString(key, bundle: .main, comment: "")
      content.userInfo = answer.origin.fields
      content.userInfo["sessionId"] = answer.sessionID
      let receipt = UNNotificationRequest(identifier: request.identifier, content: content, trigger: nil)
      try? await center.add(receipt)
    }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    expo.userNotificationCenter(center, willPresent: notification, withCompletionHandler: completionHandler)
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, openSettingsFor notification: UNNotification?) {
    expo.userNotificationCenter(center, openSettingsFor: notification)
  }
}
