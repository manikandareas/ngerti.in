import { developmentExecutable } from "./dev-bundle";
import { prepareRuntime } from "./prepare-runtime";
import { loadProfile } from "./profile";
import { verifyRendererResponse } from "./renderer-identity";
import { cargo, native, toolchainEnv } from "./toolchain";

const profile = loadProfile();
const url =
  process.env.NGERTIIN_DESKTOP_VITE_URL ??
  `http://127.0.0.1:${process.env.NGERTIIN_PRODUCT_WEB_PORT ?? "8331"}`;
const endpoint = new URL(url);
if (
  endpoint.protocol !== "http:" ||
  endpoint.hostname !== "127.0.0.1" ||
  endpoint.username ||
  endpoint.password
)
  throw new Error("The renderer endpoint must use IPv4 loopback HTTP.");
const renderer = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(2000) }).catch(
  () => undefined,
);
if (!renderer?.ok) {
  await renderer?.body?.cancel();
  throw new Error(`Start the renderer with bun run dev:web-client (${url}).`);
}
if (process.env.NGERTIIN_DESKTOP_LEGACY_RENDERER === "1") await renderer.body?.cancel();
else await verifyRendererResponse(renderer, url);
let child: ReturnType<typeof Bun.spawn> | undefined;
let closing = false;
const close = () => {
  closing = true;
  child?.kill("SIGTERM");
};
process.on("SIGINT", close);
process.on("SIGTERM", close);
try {
  await prepareRuntime();
  if (!closing) {
    child = Bun.spawn([cargo, "build"], {
      cwd: native,
      env: toolchainEnv,
      stdout: "inherit",
      stderr: "inherit",
    });
    const compiled = await child.exited;
    if (compiled && !closing) throw new Error("The desktop build failed.");
    const executable = closing ? undefined : await developmentExecutable();
    if (!closing && executable) {
      child = Bun.spawn([executable], {
        cwd: native,
        env: {
          ...toolchainEnv,
          NGERTIIN_DESKTOP_VITE_URL: url,
          NGERTIIN_DESKTOP_SESSION_NODE: Bun.which("node") ?? undefined,
        },
        stdin: "ignore",
        stdout: "inherit",
        stderr: "inherit",
      });
      console.log(`Opening account-authenticated Tauri client on port ${profile.uiPort}.`);
      process.exitCode = await child.exited;
    }
  }
} finally {
  process.off("SIGINT", close);
  process.off("SIGTERM", close);
}
