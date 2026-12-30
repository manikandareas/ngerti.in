import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

test("native bridge tokens stay on fixed workspace and project routes", async () => {
  type ServerBridge = {
    platform: string;
    webBaseUrl: string;
    appVersion: string;
    workspaceServer(action: string, origin?: string): Promise<Response>;
    selectProjectFolders(): Promise<string[]>;
    projectDeviceId(): Promise<string | null>;
    saveCloudExport(teamId: string, exportId: string, signal: AbortSignal): Promise<Response>;
    localRuntime(action: string | Record<string, unknown>): Promise<{ phase: string }>;
    panicStopCua(): Promise<void>;
    localSetup(action: Record<string, unknown>): Promise<{ autoSync: boolean }>;
  };
  const window = {} as { top?: unknown; self?: unknown; ngertiinDesktop?: ServerBridge };
  window.top = window.self = window;
  const sent: { path: string; request: RequestInit }[] = [];
  const bridge = await Bun.file(new URL("../src-tauri/src/bridge.js", import.meta.url)).text();
  runInNewContext(`(function (workspaceServerToken) {${bridge}})("local-only");`, {
    window,
    location: { pathname: "/" },
    localSessionsAvailable: false,
    localSetupAvailable: true,
    workspaceWebBaseUrl: "https://workspace.example",
    desktopPlatform: "linux",
    desktopAppVersion: "0.2.0",
    AbortSignal,
    fetch: async (path: string, request: RequestInit) => {
      sent.push({ path, request });
      if (path === "/_desktop/project-folders") return Response.json(["/Users/fixture/release"]);
      if (path === "/_desktop/project-device") return Response.json("fixture-device");
      if (path === "/_workspace/desktop-local-runtime") return Response.json({ phase: "stopped" });
      if (path === "/_desktop/cua-panic-stop") return new Response(null, { status: 204 });
      if (path === "/_workspace/desktop-local-setup")
        return Response.json({ ok: true, result: { autoSync: false } });
      return new Response();
    },
  });

  const desktop = window.ngertiinDesktop;
  if (!desktop) throw Error("The workspace did not receive the native bridge.");
  expect(desktop.webBaseUrl).toBe("https://workspace.example");
  expect(desktop.appVersion).toBe("0.2.0");
  expect(() => desktop.workspaceServer("/other")).toThrow();
  await desktop.workspaceServer("read");
  await desktop.workspaceServer("save", "https://workspace.example");
  await desktop.workspaceServer("restart");
  expect(await desktop.selectProjectFolders()).toEqual(["/Users/fixture/release"]);
  expect(await desktop.projectDeviceId()).toBe("fixture-device");
  const signal = new AbortController().signal;
  await desktop.saveCloudExport("team", "export", signal);
  expect(sent.at(-1)?.request.signal).toBe(signal);
  await expect(desktop.localRuntime("/other")).rejects.toThrow();
  expect(desktop.platform).toBe("linux");
  expect("macPermissions" in desktop).toBe(false);
  expect("websiteCredentials" in desktop).toBe(false);
  expect(await desktop.localRuntime("start")).toEqual({ phase: "stopped" });
  expect(
    await desktop.localRuntime({
      action: "set_mode",
      mode: "device_bridge",
      bridgeLocalFiles: true,
    }),
  ).toEqual({ phase: "stopped" });
  await desktop.panicStopCua();
  expect(await desktop.localSetup({ action: "status", teamId: "fixture" })).toEqual({
    autoSync: false,
  });
  expect(sent).toMatchObject([
    {
      path: "/_desktop/workspace-server",
      request: { method: "GET", headers: { "x-ngertiin-desktop": "local-only" } },
    },
    {
      path: "/_desktop/workspace-server",
      request: {
        method: "POST",
        body: '{"origin":"https://workspace.example"}',
        headers: { "x-ngertiin-desktop": "local-only" },
      },
    },
    {
      path: "/_desktop/workspace-server/restart",
      request: { method: "POST", keepalive: true, headers: { "x-ngertiin-desktop": "local-only" } },
    },
    {
      path: "/_desktop/project-folders",
      request: { method: "POST", headers: { "x-ngertiin-desktop": "local-only" } },
    },
    {
      path: "/_desktop/project-device",
      request: { method: "POST", headers: { "x-ngertiin-desktop": "local-only" } },
    },
    {
      path: "/_workspace/desktop-cloud-export",
      request: {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        body: '{"teamId":"team","exportId":"export"}',
        headers: { "x-ngertiin-desktop": "local-only" },
      },
    },
    {
      path: "/_workspace/desktop-local-runtime",
      request: {
        method: "POST",
        body: '"start"',
        headers: { "x-ngertiin-desktop": "local-only" },
      },
    },
    {
      path: "/_workspace/desktop-local-runtime",
      request: {
        method: "POST",
        body: '{"action":"set_mode","mode":"device_bridge","bridgeLocalFiles":true}',
        headers: { "x-ngertiin-desktop": "local-only" },
      },
    },
    {
      path: "/_desktop/cua-panic-stop",
      request: {
        method: "POST",
        headers: { "x-ngertiin-desktop": "local-only" },
      },
    },
    {
      path: "/_workspace/desktop-local-setup",
      request: {
        method: "POST",
        body: '{"action":"status","teamId":"fixture"}',
        headers: { "x-ngertiin-desktop": "local-only" },
      },
    },
  ]);
});

test("SSH uses a fixed native endpoint with the workspace cookie path and cancels by id", async () => {
  type SshBridge = {
    sshJoin(id: string, host: string): Promise<unknown>;
    sshJoinCancel(id: string): Promise<void>;
  };
  const window = {} as { top?: unknown; self?: unknown; ngertiinDesktop?: SshBridge };
  window.top = window.self = window;
  const bridge = await Bun.file(new URL("../src-tauri/src/bridge.js", import.meta.url)).text();
  const sent: { path: string; request: RequestInit }[] = [];
  runInNewContext(`(function (workspaceServerToken) {${bridge}})("native-only");`, {
    window,
    location: { pathname: "/" },
    localSessionsAvailable: false,
    localSetupAvailable: false,
    workspaceWebBaseUrl: "https://workspace.example",
    desktopPlatform: "linux",
    desktopAppVersion: "0.2.0",
    AbortController,
    AbortSignal,
    fetch: (path: string, request: RequestInit) => {
      sent.push({ path, request });
      if (request.method === "DELETE") return Promise.resolve(new Response(null, { status: 204 }));
      return new Promise<Response>((_, reject) => {
        request.signal?.addEventListener("abort", () => reject(request.signal?.reason));
      });
    },
  });

  const desktop = window.ngertiinDesktop;
  if (!desktop) throw Error("The workspace did not receive the native bridge.");
  const joining = desktop.sshJoin("run-id", "team-vps").catch((error: Error) => error.name);
  await desktop.sshJoinCancel("another-run");
  await desktop.sshJoinCancel("run-id");
  expect(await joining).toBe("AbortError");
  expect(sent).toMatchObject([
    {
      path: "/_workspace/desktop-ssh-join",
      request: {
        method: "POST",
        body: '{"id":"run-id","host":"team-vps"}',
        headers: { "x-ngertiin-desktop": "native-only" },
      },
    },
    {
      path: "/_workspace/desktop-ssh-join",
      request: {
        method: "DELETE",
        body: '{"id":"run-id"}',
        keepalive: true,
        headers: { "x-ngertiin-desktop": "native-only" },
      },
    },
  ]);
});

test("only the main Mac workspace exposes site login metadata and heartbeat", async () => {
  const source = await Bun.file(new URL("../src-tauri/src/bridge.js", import.meta.url)).text();
  for (const desktopPlatform of ["linux", "win32", "darwin"]) {
    for (const page of ["workspace", "subframe", "preview"]) {
      const window: {
        top?: unknown;
        self?: unknown;
        ngertiinDesktop?: {
          websiteHeartbeat: boolean;
          websiteCredentials?(input: unknown, signal: AbortSignal): Promise<unknown>;
        };
      } = {};
      window.self = window;
      window.top = page === "subframe" ? {} : window;
      const sent: unknown[] = [];
      runInNewContext(source, {
        window,
        location: { pathname: page === "preview" ? "/_desktop/html/file" : "/" },
        desktopPlatform,
        desktopAppVersion: "fixture",
        workspaceServerToken: "fixture",
        localSessionsAvailable: false,
        localSetupAvailable: false,
        workspaceWebBaseUrl: "https://workspace.example",
        AbortSignal,
        fetch: async (path: string, request: RequestInit) => {
          expect(path).toBe("/_workspace/desktop-website-credentials");
          sent.push(JSON.parse(String(request.body)));
          return Response.json({ state: "ready" });
        },
      });
      const desktop = window.ngertiinDesktop;
      if (page !== "workspace") {
        expect(desktop).toBeUndefined();
        continue;
      }
      if (!desktop) throw Error("The main workspace is missing its bridge.");
      expect(desktop.websiteHeartbeat).toBe(desktopPlatform === "darwin");
      if (desktopPlatform !== "darwin") {
        expect("websiteCredentials" in desktop).toBe(false);
        continue;
      }
      if (!desktop.websiteCredentials) throw Error("Missing Keychain metadata action.");
      const scope = { teamId: "team", userId: "person", indonesian: true };
      const entry = {
        name: "Sample",
        loginUrl: "https://portal.example/login",
        id: "item",
        revision: 2,
      };
      await desktop.websiteCredentials(
        { ...scope, entry: { ...entry, password: "ignored", code: "ignored" }, action: "use" },
        new AbortController().signal,
      );
      expect(sent).toEqual([{ action: "save", ...scope, entry }]);
    }
  }
});
