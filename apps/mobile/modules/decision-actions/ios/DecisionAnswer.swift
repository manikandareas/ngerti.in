import Foundation
import UserNotifications

/// Only opted-in identity triples are retained. A notification never registers its own destination.
struct DecisionOrigin {
  private static let key = "ngertiin.decisionOrigins"
  let fields: [String: String]
  let endpoint: URL

  init?(_ data: [AnyHashable: Any]) {
    guard let server = data["server"] as? String,
          let account = Self.identifier(data["accountId"]),
          let team = Self.identifier(data["teamId"]),
          var url = URLComponents(string: server),
          let host = url.host, !host.isEmpty, !server.contains("%"),
          url.user == nil, url.password == nil, url.path.isEmpty,
          url.query == nil, url.fragment == nil, url.url?.absoluteString == server
    else { return nil }

    if url.scheme != "https" {
      #if DEBUG
      guard url.scheme == "http", Self.isLocal(host) else { return nil }
      #else
      return nil
      #endif
    }
    url.path = "/push/answers"
    guard let endpoint = url.url else { return nil }
    self.endpoint = endpoint
    fields = ["server": server, "accountId": account, "teamId": team]
  }

  static func identifier(_ value: Any?) -> String? {
    guard let id = value as? String, id != ".", id != "..",
          id.range(of: #"\A[A-Za-z0-9_:.-]{1,160}\z"#, options: .regularExpression) != nil
    else { return nil }
    return id
  }

  #if DEBUG
  private static func isLocal(_ host: String) -> Bool {
    if ["localhost", "::1", "[::1]"].contains(host) { return true }
    let parts = host.split(separator: ".", omittingEmptySubsequences: false)
    let ip = parts.compactMap { UInt8($0) }
    guard parts.count == 4, ip.count == 4 else { return false }
    return ip[0] == 127 || ip[0] == 10 || (ip[0] == 192 && ip[1] == 168)
      || (ip[0] == 172 && (16...31).contains(ip[1]))
  }
  #endif

  static func replace(with origins: [[String: String]]) {
    let entries = origins.compactMap { DecisionOrigin($0)?.fields }
    UserDefaults.standard.set(entries, forKey: key)
  }

  var allowed: Bool {
    let entries = UserDefaults.standard.array(forKey: Self.key) as? [[String: String]]
    return entries?.contains(fields) == true
  }
}

struct DecisionAnswer {
  let origin: DecisionOrigin
  let sessionID: String
  let action: String
  private let body: [String: String]

  init?(_ response: UNNotificationResponse) {
    let request = response.notification.request
    let info = request.content.userInfo
    guard request.trigger is UNPushNotificationTrigger,
          let origin = DecisionOrigin(info), origin.allowed,
          let sessionID = DecisionOrigin.identifier(info["sessionId"]),
          let decision = info["decision"] as? [String: Any],
          DecisionOrigin.identifier(decision["id"]) != nil,
          let kind = decision["kind"] as? String,
          let token = decision["answerToken"] as? String,
          token.range(of: #"\A[A-Za-z0-9_-]{1,200}\z"#, options: .regularExpression) != nil
    else { return nil }

    self.origin = origin
    self.sessionID = sessionID
    action = response.actionIdentifier
    switch (request.content.categoryIdentifier, kind, action) {
    case ("NGERTIIN_PERMISSION", "permission", "approve"):
      body = ["token": token, "decision": "approved"]
    case ("NGERTIIN_PERMISSION", "permission", "deny"):
      body = ["token": token, "decision": "rejected"]
    case ("NGERTIIN_QUESTION", "question", "reply"):
      guard let text = (response as? UNTextInputNotificationResponse)?.userText
        .trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty, text.utf16.count <= 4000
      else { return nil }
      body = ["token": token, "text": text]
    default:
      return nil
    }
  }

  /// iOS has already applied the registered action's unlock policy before calling us.
  func send(category: UNNotificationCategory?) async -> String {
    guard let button = category?.actions.first(where: { $0.identifier == action }),
          !button.options.contains(.foreground),
          action != "approve" || button.options.contains(.authenticationRequired),
          origin.allowed
    else { return "answered.failed" }

    var request = URLRequest(url: origin.endpoint)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpShouldHandleCookies = false
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.urlCache = nil
    config.timeoutIntervalForRequest = 15
    config.timeoutIntervalForResource = 15
    let session = URLSession(configuration: config, delegate: AnswerTransport(), delegateQueue: nil)
    defer { session.finishTasksAndInvalidate() }
    do {
      request.httpBody = try JSONSerialization.data(withJSONObject: body)
      let (data, response) = try await session.data(for: request)
      let status = (response as? HTTPURLResponse)?.statusCode
      if status == 410 { return "answered.elsewhere" }
      if status == 200, try JSONDecoder().decode(Receipt.self, from: data).ok {
        return "answered.\(action)"
      }
    } catch {
      // The grant might already be spent. Never replay or log the body or response.
    }
    return "answered.failed"
  }

  private struct Receipt: Decodable { let ok: Bool }
}

private final class AnswerTransport: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
  ) {
    let trust = challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust
    completionHandler(trust ? .performDefaultHandling : .cancelAuthenticationChallenge, nil)
  }
}
