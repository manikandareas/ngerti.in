import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("the desktop renderer reads and saves application icon choices through the native host", async () => {
  const script = await readFile(new URL("../src-tauri/src/bridge.js", import.meta.url), "utf8");
  type Bridge = { appIcon(icon?: string): Promise<string>; appVersion: string };
  const window = {} as { top?: unknown; self?: unknown; ngertiinDesktop?: Bridge };
  window.top = window.self = window;
  const calls: unknown[] = [];
  let selected = "A";
  let failed = false;
  runInNewContext(script, {
    window,
    location: { pathname: "/" },
    workspaceServerToken: "fixture",
    localSessionsAvailable: false,
    localSetupAvailable: false,
    workspaceWebBaseUrl: "http://127.0.0.1:8331",
    desktopPlatform: "linux",
    desktopAppVersion: "fixture-version",
    AbortSignal,
    fetch: async (path: string, init: RequestInit) => {
      expect(path).toBe("/_desktop/app-icon");
      expect(init.method).toBe("POST");
      const body = JSON.parse(String(init.body));
      calls.push(body);
      if (failed) return new Response(null, { status: 422 });
      if (body.icon !== undefined) selected = body.icon;
      return Response.json(selected);
    },
  });
  const bridge = window.ngertiinDesktop;
  if (!bridge) throw Error("The workspace did not receive the icon bridge.");
  expect(bridge.appVersion).toBe("fixture-version");
  expect(await bridge.appIcon()).toBe("A");
  expect(await bridge.appIcon("B2")).toBe("B2");
  expect(await bridge.appIcon()).toBe("B2");
  expect(await bridge.appIcon("A")).toBe("A");
  failed = true;
  await expect(bridge.appIcon("C1")).rejects.toThrow("The application icon could not be updated.");
  expect(calls).toEqual([{}, { icon: "B2" }, {}, { icon: "A" }, { icon: "C1" }]);
});
