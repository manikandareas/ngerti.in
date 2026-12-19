import { createServer } from "node:net";
import { join } from "node:path";
import { setupDesktop } from "../apps/desktop/scripts/setup";
import { verifyRendererResponse } from "../apps/desktop/scripts/renderer-identity";

export async function developProduct(root: string, webOnly: boolean, env = process.env) {
  if (env.NODE_ENV === "production" || env.APP_ENV === "production")
    throw new Error("Use the deployed product services in production.");
  const apiPort = Number(env.PORT ?? "8332");
  const webPort = Number(env.NGERTIIN_PRODUCT_WEB_PORT ?? "8331");

  if (
    apiPort === webPort ||
    [apiPort, webPort].some((port) => !Number.isInteger(port) || port < 1024 || port > 65535)
  )
    throw new Error("Select distinct development ports between 1024 and 65535.");
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const webOrigin = `http://127.0.0.1:${webPort}`;
  const desktopHome = env.NGERTIIN_DESKTOP_HOME || join(root, ".dev/product-desktop");
  const clientEnv = Object.fromEntries(
    Object.entries(env).filter(([key]) =>
      [
        "PATH",
        "HOME",
        "USER",
        "LOGNAME",
        "TMPDIR",
        "LANG",
        "TERM",
        "SHELL",
        "CARGO_HOME",
        "RUSTUP_HOME",
        "CARGO_TARGET_DIR",
        "SDKROOT",
        "DEVELOPER_DIR",
      ].includes(key),
    ),
  );
  const children: ReturnType<typeof Bun.spawn>[] = [];
  const stop = new AbortController();
  const cancel = () => stop.abort();
  const stopped = new Promise<void>((resolve) =>
    stop.signal.addEventListener("abort", () => resolve(), { once: true }),
  );

  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);

  const spawn = (command: string[], cwd: string, environment: NodeJS.ProcessEnv) => {
    stop.signal.throwIfAborted();
    const child = Bun.spawn(command, {
      cwd,
      env: environment,
      stdout: "inherit",
      stderr: "inherit",
    });

    children.push(child);

    return child;
  };

  async function ready(child: ReturnType<typeof Bun.spawn>, url: string, name: string) {
    const deadline = Date.now() + 60_000;

    while (!stop.signal.aborted && child.exitCode === null && Date.now() < deadline) {
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(700)]),
      }).catch(() => undefined);

      await response?.body?.cancel();
      if (response?.ok && child.exitCode === null) return;
      await Promise.race([Bun.sleep(200), stopped]);
    }
    stop.signal.throwIfAborted();
    throw new Error(`${name} did not become ready at ${url}. Check its startup output.`);
  }

  try {
    for (const port of [apiPort, webPort]) {
      const listener = createServer();

      await new Promise<void>((resolve, reject) => {
        listener.once("error", () =>
          reject(new Error(`Development port ${port} is unavailable.`)),
        );
        listener.listen(port, "127.0.0.1", () => listener.close(() => resolve()));
      });
    }
    if (!webOnly) await setupDesktop(apiOrigin, desktopHome);
    const api = spawn(
      [process.execPath, "--smol", "run", "--watch", "src/index.ts"],
      join(root, "apps/server"),
      {
        ...env,
        NODE_ENV: "development",
        PORT: String(apiPort),
        NGERTIIN_BIND_HOST: "127.0.0.1",
        NGERTIIN_DEV_LAUNCHER_PID: String(process.pid),
      },
    );
    const apiExited = api.exited.then((code) => {
      throw new Error(`The product backend exited (${code}).`);
    });

    await Promise.race([
      ready(api, `${apiOrigin}/health/ready`, "The product backend"),
      apiExited,
    ]);
    const web = spawn(
      [
        process.execPath,
        "x",
        "--no-install",
        "vite",
        "--config",
        "vite.workspace.config.ts",
        "--port",
        String(webPort),
        "--strictPort",
      ],
      join(root, "apps/web"),
      { ...clientEnv, NGERTIIN_BACKEND_URL: apiOrigin },
    );
    const webExited = web.exited.then((code) => {
      throw new Error(`The product renderer exited (${code}).`);
    });

    await Promise.race([ready(web, webOrigin, "The product renderer"), apiExited, webExited]);
    await verifyRendererResponse(
      await fetch(webOrigin, { redirect: "error", signal: AbortSignal.any([stop.signal, AbortSignal.timeout(2000)]) }),
      webOrigin,
    );
    console.log(`Web: ${webOrigin}\nAPI: ${apiOrigin}`);
    const desktop = webOnly
      ? undefined
      : spawn([process.execPath, "--no-env-file", "apps/desktop/scripts/dev.ts"], root, {
          ...clientEnv,
          APP_ENV: "development",
          NGERTIIN_DEV_SIGNING_IDENTITY: env.NGERTIIN_DEV_SIGNING_IDENTITY,
          NGERTIIN_SAME_DEVICE_CREDENTIALS: env.NGERTIIN_SAME_DEVICE_CREDENTIALS,
          NGERTIIN_REPORT_CA: env.NGERTIIN_REPORT_CA,
          NGERTIIN_PRIVATE_CREDENTIAL_DEVICE: env.NGERTIIN_PRIVATE_CREDENTIAL_DEVICE,
          NGERTIIN_PROTECTED_REPORT_URL: env.NGERTIIN_PROTECTED_REPORT_URL,
          NGERTIIN_DESKTOP_HOME: desktopHome,
          NGERTIIN_DESKTOP_VITE_URL: webOrigin,
        });

    await Promise.race([
      stopped,
      apiExited,
      webExited,
      ...(desktop
        ? [
            desktop.exited.then((code) => {
              if (code) throw new Error(`Tauri exited (${code}).`);

              return stopped;
            }),
          ]
        : []),
    ]);
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  } finally {
    const exits = Promise.all(children.map((child) => child.exited));

    for (const child of [...children].reverse())
      if (child.exitCode === null) child.kill("SIGTERM");
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      await Promise.race([
        exits,
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            for (const child of children) if (child.exitCode === null) child.kill("SIGKILL");
            resolve();
          }, 6_000);
        }),
      ]);
      await exits;
    } finally {
      clearTimeout(timer);
      process.off("SIGINT", cancel);
      process.off("SIGTERM", cancel);
    }
  }
}

if (import.meta.main)
  await developProduct(join(import.meta.dir, ".."), process.argv.includes("--web-only"));
