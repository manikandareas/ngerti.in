import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

type Notice = { action: string; id?: string; title?: string; body?: string };
type Desktop = {
  notificationPermission(ask: boolean): Promise<string>;
  showNotification(
    title: string,
    body: string,
    open: () => void,
    closed: () => void,
    failed: () => void,
  ): { close(): void };
};

const script = await Bun.file(new URL("../src-tauri/src/bridge.js", import.meta.url)).text();

function noticeId(notice: Notice) {
  if (!notice.id) throw new Error("Missing notification ID");
  return notice.id;
}

function page(submit: () => Response | Promise<Response> = () => Response.json("accepted")) {
  const window = new EventTarget() as EventTarget & {
    top?: unknown;
    self?: unknown;
    ngertiinDesktop: Desktop;
    __ngertiinNotice(id: string, open: boolean): void;
  };
  window.top = window.self = window;
  const sent: Notice[] = [];
  const events: string[] = [];
  runInNewContext(script, {
    window,
    location: { pathname: "/" },
    workspaceServerToken: "fixture",
    localSessionsAvailable: false,
    localSetupAvailable: false,
    workspaceWebBaseUrl: "http://127.0.0.1:8331",
    desktopPlatform: "linux",
    desktopAppVersion: "fixture",
    AbortSignal,
    crypto,
    fetch: async (path: string, init: RequestInit) => {
      expect(path).toBe("/_workspace/desktop-notifications");
      expect(init.method).toBe("POST");
      expect(new Headers(init.headers).get("x-ngertiin-desktop")).toBe("fixture");
      const input: Notice = JSON.parse(String(init.body));
      sent.push(input);
      if (input.action === "show") return submit();
      if (input.action === "close") {
        expect(init.keepalive).toBe(true);
        return Response.json("closed");
      }
      return Response.json(input.action === "request" ? "granted" : "default");
    },
  });
  const desktop = window.ngertiinDesktop;
  const show = () =>
    desktop.showNotification(
      "Ngertiin · Code",
      "A Code task has an update.",
      () => events.push("open"),
      () => events.push("closed"),
      () => events.push("failed"),
    );
  return { desktop, window, show, sent, events };
}

test("only an explicit permission request prompts, and a notice click opens its target once", async () => {
  const { desktop, window, show, sent, events } = page();
  expect(await desktop.notificationPermission(false)).toBe("default");
  expect(await desktop.notificationPermission(true)).toBe("granted");
  show();
  await Bun.sleep(0);
  const id = noticeId(sent[2]);
  expect(id).toMatch(/^[a-f0-9-]{36}$/);
  expect(sent).toEqual([
    { action: "status" },
    { action: "request" },
    { action: "show", id, title: "Ngertiin · Code", body: "A Code task has an update." },
  ]);
  window.__ngertiinNotice(crypto.randomUUID(), true);
  window.__ngertiinNotice(id, true);
  window.__ngertiinNotice(id, true);
  expect(events).toEqual(["open"]);
});

test("dismissed or retired notices cannot reopen a conversation", async () => {
  const { window, show, sent, events } = page();
  show();
  const second = show();
  show();
  await Bun.sleep(0);
  window.__ngertiinNotice(noticeId(sent[0]), false);
  second.close();
  window.dispatchEvent(new Event("pagehide"));
  for (const notice of sent.slice(0, 3)) window.__ngertiinNotice(noticeId(notice), true);
  expect(events).toEqual(["closed"]);
  expect(sent.slice(3)).toEqual([
    { action: "close", id: sent[1].id },
    { action: "close", id: sent[2].id },
  ]);
});

test("a late acceptance cannot revive a closed notice and failures use the fallback once", async () => {
  let respond!: (response: Response) => void;
  const delayed = page(
    () =>
      new Promise((resolve) => {
        respond = resolve;
      }),
  );
  const notice = delayed.show();
  await Bun.sleep(0);
  notice.close();
  respond(Response.json("accepted"));
  await Bun.sleep(0);
  expect(delayed.sent.map((request) => request.action)).toEqual(["show", "close", "close"]);
  delayed.window.__ngertiinNotice(noticeId(delayed.sent[0]), true);
  expect(delayed.events).toEqual([]);

  for (const reply of [Response.json("unavailable"), new Response(null, { status: 503 })]) {
    const { show, window, sent, events } = page(() => reply);
    show();
    await Bun.sleep(0);
    window.__ngertiinNotice(noticeId(sent[0]), true);
    expect(events).toEqual(["failed"]);
    expect(sent.some((entry) => entry.action === "request")).toBe(false);
  }
});

test("closing before the workspace is ready prevents sending the notice", async () => {
  const { show, sent, events } = page(() => Response.json("accepted"));
  show().close();
  await Bun.sleep(0);
  expect(sent.some((entry) => entry.action === "show")).toBe(false);
  expect(events).toEqual([]);
});
