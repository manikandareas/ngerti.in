(() => {
  if (window.top !== window.self || location.pathname.startsWith("/_desktop/html/")) return;
  let visible = true;
  let zoom = 1;
  let fullscreen = false;
  const fullscreenListeners = new Set();
  Object.defineProperty(window, "__ngertiinDesktopZoom", {
    value(next) {
      if (!Number.isFinite(next) || next < 0.5 || next > 2) return;
      zoom = next;
      document.documentElement.style.setProperty("--zoom-factor", String(next));
    },
  });
  Object.defineProperty(window, "__ngertiinDesktopFullscreen", {
    value(next) {
      if (typeof next !== "boolean" || fullscreen === next) return;
      fullscreen = next;
      for (const listener of fullscreenListeners) {
        try { listener(next); } catch { /* A stale consumer cannot stop the others. */ }
      }
    },
  });
  // The native accelerator handles Ctrl/Cmd with the unshifted equals key.
  // Layouts with a separate plus key and the numeric keypad also need zoom.
  window.addEventListener?.("keydown", (event) => {
    if (!event.isTrusted || event.key !== "+" || event.altKey || event.isComposing || event.defaultPrevented) return;
    if (desktopPlatform === "darwin" ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    void fetch("/_desktop/window/zoom-in", { method: "POST", signal: AbortSignal.timeout(5000) }).catch(() => {});
  });
  let trayScopeUpdate = Promise.resolve();
  const listeners = new Set();
  const notices = new Map();
  async function nativeNotice(payload) {
    if (payload.action === "show") {
      await trayScopeUpdate;
      if (!notices.has(payload.id)) return "closed";
    }
    const response = await fetch("/_workspace/desktop-notifications", {
      method: "POST",
      headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(payload.action === "request" ? 125000 : 12000),
      keepalive: payload.action === "close",
    });
    if (!response.ok) throw new Error("The desktop notification request failed.");
    return response.json();
  }
  Object.defineProperty(window, "__ngertiinNotice", {
    value(id, clicked) {
      const notice = notices.get(id);
      if (!notice) return;
      notices.delete(id);
      if (clicked) notice.open();
      else notice.closed();
    },
  });
  window.addEventListener?.("pagehide", () => {
    for (const notice of notices.values()) notice.close();
  });
  let signInAttempt = 0;
  let pendingLogin = false;
  async function browserSignIn(method, selection) {
    const attempt = method === "GET" ? signInAttempt : ++signInAttempt;
    if (method !== "GET") pendingLogin = method === "POST";
    try {
      const reply = await fetch("/_workspace/desktop-login", {
        method,
        cache: "no-store",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-ngertiin-client": "workspace",
          "x-ngertiin-desktop": workspaceServerToken,
        },
        body: method === "POST" ? JSON.stringify(selection) : undefined,
        signal: AbortSignal.timeout(method === "POST" ? 345000 : 15000),
        keepalive: method === "DELETE",
      });
      if (method === "POST" && (attempt !== signInAttempt || reply.status === 409))
        throw new DOMException("Sign-in cancelled.", "AbortError");
      return reply;
    } finally {
      if (method === "POST" && attempt === signInAttempt) pendingLogin = false;
    }
  }
  window.addEventListener?.("pagehide", () => {
    if (pendingLogin) void browserSignIn("DELETE").catch(() => {});
  });
  const sshJoins = new Map();
  const sshJoinRequest = (method, body, signal) =>
    fetch("/_workspace/desktop-ssh-join", {
      method,
      headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
      body: JSON.stringify(body),
      signal,
      keepalive: method === "DELETE",
    });
  async function projectRequest(path, timeout) {
    const response = await fetch(path, {
      method: "POST",
      cache: "no-store",
      headers: { "x-ngertiin-desktop": workspaceServerToken },
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) throw new Error("The desktop project action could not finish.");
    return response.json();
  }
  Object.defineProperty(window, "ngertiinDesktop", {
    configurable: false,
    value: Object.freeze({
      platform: desktopPlatform,
      appVersion: desktopAppVersion,
      getZoomFactor: () => zoom,
      onWindowFullScreenChanged(callback) {
        fullscreenListeners.add(callback);
        callback(fullscreen);
        return () => fullscreenListeners.delete(callback);
      },
      browserSignIn,
      websiteHeartbeat: desktopPlatform === "darwin",
      async saveCloudExport(teamId, exportId, signal) {
        await trayScopeUpdate;
        return fetch("/_workspace/desktop-cloud-export", {
          method: "POST", cache: "no-store", redirect: "error",
          headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
          body: JSON.stringify({ teamId, exportId }),
          signal,
        });
      },
      ...(desktopPlatform === "darwin" ? {
      async websiteCredentials({ teamId, userId, indonesian, entry, action }, signal) {
        await trayScopeUpdate;
        const response = await fetch("/_workspace/desktop-website-credentials", {
          method: "POST", cache: "no-store", redirect: "error",
          headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
          body: JSON.stringify({
            action: entry ? "save" : (action ?? "heartbeat"), teamId, userId, indonesian,
            ...(entry && { entry: { id: entry.id, revision: entry.revision, name: entry.name, loginUrl: entry.loginUrl } }),
          }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(entry ? 210000 : 90000)]),
        });
        if (!response.ok) throw new Error("Website credentials are unavailable.");
        return response.json();
      },
      } : {}),
      async appIcon(icon) {
        const response = await fetch("/_desktop/app-icon", {
          method: "POST", cache: "no-store",
          headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
          body: JSON.stringify(icon === undefined ? {} : { icon }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error("The application icon could not be updated.");
        return response.json();
      },
      trayScope(teamId) {
        const update = async () => {
          const response = await fetch("/_workspace/desktop-tray-scope", {
            method: "POST", cache: "no-store",
            headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
            body: JSON.stringify({ teamId, ...(globalThis.document?.documentElement?.lang === "id" ? { indonesian: true } : {}) }),
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) throw new Error("The tray workspace could not be updated.");
        };
        trayScopeUpdate = trayScopeUpdate.then(update, update);
        return trayScopeUpdate;
      },
      ...(desktopPlatform !== "darwin" ? {
        async controlStatus(bindShortcut = false) {
          await trayScopeUpdate;
          const response = await fetch("/_workspace/desktop-control", {
            method: "POST", cache: "no-store",
            headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
            body: JSON.stringify(bindShortcut === true),
            signal: AbortSignal.timeout(bindShortcut ? 98000 : 10000),
          });
          if (!response.ok) throw new Error("Desktop controls are unavailable.");
          return response.json();
        },
      } : {}),
      ...(desktopPlatform === "linux" ? {
        async requestMicrophone(indonesian) {
          await trayScopeUpdate;
          const response = await fetch("/_workspace/desktop-microphone", {
            method: "POST", cache: "no-store",
            headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
            body: JSON.stringify(indonesian === true),
            signal: AbortSignal.timeout(95000),
          });
          return response.ok && (await response.json()) === true;
        },
      } : {}),
      notificationPermission(ask) {
        return nativeNotice({ action: ask === true ? "request" : "status" });
      },
      showNotification(title, body, open, closed, failed) {
        const id = crypto.randomUUID();
        const dismiss = () => nativeNotice({ action: "close", id }).catch(() => {});
        const close = () => {
          if (notices.delete(id)) void dismiss();
        };
        notices.set(id, { open, closed, close });
        void nativeNotice({ action: "show", id, title, body }).then((status) => {
          if (status === "accepted") {
            // The window may have closed the handle before the host accepted it.
            if (!notices.has(id)) void dismiss();
          } else if (notices.delete(id)) failed();
        }).catch(() => {
          if (!notices.has(id)) return;
          close();
          failed();
        });
        return { close };
      },
      async focusWindow() {
        await fetch("/_desktop/focus", { method: "POST", signal: AbortSignal.timeout(5000) });
      },
      customTitlebar: desktopPlatform === "darwin",
      async windowAction(action) {
        if (action !== "drag" && action !== "toggle-maximize") return;
        const response = await fetch(`/_desktop/window/${action}`, {
          method: "POST",
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error("The window action could not finish.");
      },
      nativeVisibility: true,
      remote: true,
      webBaseUrl: workspaceWebBaseUrl,
      selectProjectFolders: () => projectRequest("/_desktop/project-folders", 310000),
      projectDeviceId: () => projectRequest("/_desktop/project-device", 5000),
      ...(localSetupAvailable ? {
        async localSetup(action) {
          const response = await fetch("/_workspace/desktop-local-setup", {
            method: "POST", cache: "no-store",
            headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
            body: JSON.stringify(action), signal: AbortSignal.timeout(605000),
          });
          if (!response.ok) throw new Error("The local setup action could not finish.");
          const result = await response.json();
          if (!result.ok) throw new Error(result.error || "The local setup action could not finish.");
          return result.result;
        },
      } : {}),
      ...(localSessionsAvailable ? {
        async localSessions(action, source, id) {
          const response = await fetch("/_workspace/desktop-local-sessions", {
            method: "POST",
            cache: "no-store",
            headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
            body: JSON.stringify({ action, source, id }),
            signal: AbortSignal.timeout(18000),
          });
          if (!response.ok) {
            const error = new Error("The local session could not be opened.");
            error.status = response.status;
            throw error;
          }
          return action === "attach" ? response.blob() : response.json();
        },
      } : {}),
      ...(desktopPlatform === "darwin" ? {
      async macPermissions(action) {
        const response = await fetch("/_workspace/desktop-mac-permissions", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "text/plain", "x-ngertiin-desktop": workspaceServerToken },
          body: action,
          signal: AbortSignal.timeout(95000),
        });
        if (!response.ok) throw new Error("Mac permissions could not be checked.");
        return response.json();
      },
      } : {}),
      async localRuntime(action) {
        const allowed = ["status", "start", "stop", "set_mode", "panic_stop"];
        const isString = typeof action === "string";
        const isObject = action && typeof action === "object" && typeof action.action === "string";
        if (isString ? !["status", "start", "stop"].includes(action) : !(isObject && allowed.includes(action.action))) {
          throw new TypeError("Unknown local runtime action.");
        }
        const response = await fetch("/_workspace/desktop-local-runtime", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
          body: JSON.stringify(action),
          signal: AbortSignal.timeout(25000),
        });
        if (!response.ok) throw new Error("The local runtime action could not finish.");
        return response.json();
      },
      async panicStopCua() {
        const response = await fetch("/_desktop/cua-panic-stop", {
          method: "POST",
          cache: "no-store",
          headers: { "x-ngertiin-desktop": workspaceServerToken },
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error("Could not trigger remote control stop.");
      },
      async sshJoin(id, host) {
        const cancellation = new AbortController();
        sshJoins.set(id, cancellation);
        try {
          const response = await sshJoinRequest("POST", { id, host },
            AbortSignal.any([cancellation.signal, AbortSignal.timeout(115000)]));
          if (!response.ok) throw new Error("The desktop could not connect over SSH.");
          return await response.json();
        } finally {
          if (sshJoins.get(id) === cancellation) sshJoins.delete(id);
        }
      },
      async sshJoinCancel(id) {
        const cancellation = sshJoins.get(id);
        if (!cancellation) return;
        try {
          await sshJoinRequest("DELETE", { id }, AbortSignal.timeout(3000));
        } finally {
          cancellation.abort();
        }
      },
      workspaceServer(action, origin) {
        if (!['read', 'save', 'restart'].includes(action)) throw new TypeError('Unknown workspace server action.');
        const save = action === 'save';
        return fetch(`/_desktop/workspace-server${action === 'restart' ? '/restart' : ''}`, {
          method: action === 'read' ? 'GET' : 'POST',
          headers: {
            'x-ngertiin-desktop': workspaceServerToken,
            ...(save ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(save ? { body: JSON.stringify({ origin }) } : {}),
          keepalive: action === 'restart',
          signal: AbortSignal.timeout(save ? 15000 : 5000),
        });
      },
      async signIn() {
        const response = await fetch("/_desktop/login", { method: "POST", signal: AbortSignal.timeout(310000) });
        if (!response.ok) throw new Error("Sign in could not finish. Try again from this window.");
      },
      async cancelSignIn() {
        await fetch("/_desktop/cancel-login", { method: "POST", signal: AbortSignal.timeout(10000) });
      },
      async openExternal(url) {
        const response = await fetch("/_desktop/open-external", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error("The browser could not be opened. Try Open browser again.");
      },
      async openWorkspaceHtml(file) {
        const response = await fetch("/_workspace/desktop-open-html", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
          body: JSON.stringify(file),
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) throw new Error("The HTML file could not open in the browser.");
      },
      linkedWorkspaceFile(path, action) {
        return fetch("/_workspace/desktop-linked-file", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-ngertiin-desktop": workspaceServerToken },
          body: JSON.stringify({ path, action }),
          signal: AbortSignal.timeout(15000),
        });
      },
      // Rust observes issued viewer tickets at the gateway. This is presentation-only compatibility.
      reportComputerView() {},
      onVisibility(callback) {
        if (typeof callback !== "function") return () => {};
        listeners.add(callback);
        callback(visible);
        return () => listeners.delete(callback);
      },
    }),
  });
  Object.defineProperty(window, "__ngertiinDesktopVisibility", {
    value(next) {
      visible = next === true;
      for (const callback of listeners) {
        try { callback(visible); } catch { /* One consumer cannot block handback. */ }
      }
    },
  });
})();
