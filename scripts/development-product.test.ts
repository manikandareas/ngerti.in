import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { developProduct } from "./development-product";

test("the product launcher waits for API and Web before Tauri and cleans up on failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "ngertiin-product-dev-"));
  const reserve = () =>
    Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const api = reserve();
  const web = reserve();
  const apiPort = String(api.port);
  const webPort = String(web.port);
  api.stop(true);
  web.stop(true);
  const backend = join(root, "product/apps/backend/src");
  const renderer = join(root, "product/apps/desktop");
  const native = join(root, "apps/desktop/scripts");
  const bin = join(root, "bin");
  try {
    for (const path of [backend, renderer, native, bin]) await mkdir(path, { recursive: true });
    await writeFile(
      join(backend, "index.ts"),
      `
      if (process.env.MONGODB_URI !== "backend-only" || !process.execArgv.includes("--smol")) process.exit(11);
      Bun.serve({ hostname: process.env.NGERTIIN_BIND_HOST, port: process.env.PORT,
        fetch: (request) => new Response("API", {
          status: new URL(request.url).pathname === "/health/ready" ? 200 : 404,
        }),
      });
    `,
    );
    await writeFile(
      join(bin, "pnpm"),
      `#!${process.execPath}
      if (process.env.MONGODB_URI || !process.argv.includes("vite.workspace.config.ts")) process.exit(12);
      const port = process.argv[process.argv.indexOf("--port") + 1];
      const response = await fetch(process.env.NGERTIIN_BACKEND_URL + "/health/ready");
      if (!response.ok || await response.text() !== "API") process.exit(13);
      Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response('<meta name="ngertiin-workspace-renderer" content="ngertiin">Product renderer') });
    `,
      { mode: 0o700 },
    );
    await writeFile(
      join(native, "dev.ts"),
      `
      const profile = await Bun.file(process.env.NGERTIIN_DESKTOP_HOME + "/profile.json").json();
      const response = await fetch(process.env.NGERTIIN_DESKTOP_VITE_URL);
      if (process.env.MONGODB_URI || profile.serverOrigin !== "http://127.0.0.1:${apiPort}" ||
          !response.ok || !(await response.text()).includes("ngertiin-workspace-renderer")) process.exit(14);
      process.exit(7);
    `,
    );

    await expect(
      developProduct(root, false, {
        PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
        PORT: apiPort,
        NGERTIIN_PRODUCT_WEB_PORT: webPort,
        MONGODB_URI: "backend-only",
      }),
    ).rejects.toThrow("Tauri exited (7)");
    for (const port of [apiPort, webPort]) {
      await expect(
        fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(500) }),
      ).rejects.toThrow();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 10_000);
