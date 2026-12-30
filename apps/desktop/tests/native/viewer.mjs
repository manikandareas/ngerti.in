// Bundled into an isolated WebDriver script only. Never log image data.
import RFB from "../../../web/node_modules/@novnc/novnc/core/rfb.js";
import { IpcVncChannel } from "../../../web/src/lib/ipcVncChannel.ts";
import { awaitDesktopPicture } from "../../../web/src/views/awaitDesktopPicture.ts";

const wait = (delay) => new Promise((resolve) => setTimeout(resolve, delay));

function mount() {
  const target = document.createElement("div");
  target.style.cssText =
    "position:fixed;left:5px;bottom:4px;width:300px;height:172px;z-index:20000";
  document.body.appendChild(target);
  return target;
}

// Two synthetic IDR frames generated with FFmpeg's color source (red and
// blue, 64x48, libx264 baseline level 3.1, zerolatency, keyint=1, no SEI).
// Use the same Open H.264 RFB packets as the Mac host.
async function decode() {
  const target = mount();
  const messages = [
    [...new TextEncoder().encode("RFB 003.008\n")],
    [1, 1],
    [0, 0, 0, 0],
    [0, 64, 0, 48, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0, 0, 0, 0, 1, 84],
  ];
  const channel = {
    binaryType: "arraybuffer",
    protocol: "",
    readyState: 0,
    onopen: null,
    onerror: null,
    onmessage: null,
    onclose: null,
    send() {},
    close() {
      this.readyState = 3;
      queueMicrotask(() => this.onclose?.(new CloseEvent("close")));
    },
  };
  const view = new RFB(target, channel, { shared: true });
  view.viewOnly = true;
  const send = (bytes) => channel.onmessage({ data: new Uint8Array(bytes).buffer });
  try {
    channel.readyState = 1;
    channel.onopen(new Event("open"));
    for (const message of messages) send(message);
    const canvas = target.querySelector("canvas");
    const context = canvas.getContext("2d");
    for (const [index, b64] of [
      [
        0,
        "AAAAAWdCwB/cR7ARAAADAAEAAAMAMo8YM4AAAAABaM4PLIAAAAFliIQEvEYoAAqLxwABKNjgAC+tJycnXXXXXXXXgA==",
      ],
      [
        2,
        "AAAAAWdCwB/cR7ARAAADAAEAAAMAMo8YM4AAAAABaM4PLIAAAAFliIQEvEYoAAzExwABfWjgACJDJycnXXXXXXXXgA==",
      ],
    ]) {
      const bytes = Uint8Array.from(atob(b64), (letter) => letter.charCodeAt(0));
      send([
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        64,
        0,
        48,
        0,
        0,
        0,
        50,
        0,
        0,
        0,
        bytes.length,
        0,
        0,
        0,
        0,
        ...bytes,
      ]);
      const end = performance.now() + 2200;
      while (context.getImageData(32, 24, 1, 1).data[index] < 182) {
        if (performance.now() >= end) return false;
        await wait(25);
      }
      if (context.getImageData(32, 24, 1, 1).data[2 - index] > 90) return false;
    }
    return true;
  } finally {
    view.disconnect();
    target.remove();
  }
}

function createViewer() {
  let stream;
  async function open(teamId, box = false) {
    const { devices } = await window.api.boxListDevices({ teamId });
    const device = devices.find(
      (item) => item.online && !!item.box === box && item.desktopRuntimeId,
    );
    if (!device) return false;
    const sessionId = `runtime/${device.desktopRuntimeId}`;
    const { display } = await window.api.openSessionDesktop(teamId, sessionId);
    if (display !== (box ? 7 : 0)) throw new Error("Unexpected desktop source.");
    const target = mount();
    const channel = new IpcVncChannel(crypto.randomUUID()).open({ teamId, sessionId, display });
    const view = new RFB(target, channel, { shared: true });
    view.viewOnly = true;
    view.scaleViewport = true;
    const current = { channel, view, target };
    const stats = { control: "agent", closed: false, picture: false, updates: 0 };
    stream = { ...current, stats };
    const message = channel.onmessage;
    channel.onmessage = function (e) {
      stats.updates++;
      message.call(this, e);
    };
    channel.oncontrol = (owner) => {
      stats.control = owner;
      view.viewOnly = owner !== "human";
    };
    view.addEventListener("connect", () => {
      awaitDesktopPicture(
        target,
        channel,
        () => {
          const canvas = target.querySelector("canvas");
          stats.picture = canvas.width > 0 && canvas.height > 0;
        },
        () => {
          stats.failed = true;
        },
      );
    });
    view.addEventListener("disconnect", () => {
      stats.closed = true;
    });
    return true;
  }

  return {
    another: createViewer,
    decode: () => decode().catch(() => false),
    open,
    state: () => stream?.stats,
    marker: () => {
      const canvas = stream.target.querySelector("canvas");
      const sample = document.createElement("canvas");
      sample.width = 200;
      sample.height = 145;
      const ctx = sample.getContext("2d");
      ctx.drawImage(canvas, 0, 0, 200, 145);
      const data = ctx.getImageData(0, 0, 200, 145).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 186 && data[i + 1] < 78 && data[i + 2] > 184) count++;
      }
      return count;
    },
    control: (owner) => stream.channel.control(owner),
    point: () => stream.channel.send(new Uint8Array([5, 0, 0, 44, 0, 66])),
    close: () => {
      stream?.view.disconnect();
      stream?.channel.close();
      stream?.target.remove();
    },
  };
}
window.installedDisplay = createViewer();
