import { join } from "node:path";
import { until } from "./installed-fixture";
import { desktop } from "./toolchain";
import { fingerprint } from "./verify-package";

type Webview = {
  login: (email: string) => Promise<void>;
  mode: (mode?: string) => Promise<void>;
  request: (route: string) => Promise<unknown>;
  evaluate: (script: string, ...args: unknown[]) => Promise<unknown>;
  runAsync: (script: string, ...args: unknown[]) => Promise<unknown>;
  close: () => Promise<unknown>;
};

export async function afterShutdown(gateway: string) {
  await until("shutdown of the previous client", async () =>
    fetch(gateway, { signal: AbortSignal.timeout(1200) })
      .then(() => false)
      .catch(() => true),
  );
}

export async function checkUpgrade(
  folder: string,
  fixture: { home: string; gateway: string },
  teamId: string,
  launch: (program: string, version: "reference" | "candidate") => Promise<Webview>,
  deploy: (previous: boolean) => Promise<string>,
) {
  const project = join(folder, "Checkouts 日本", "Notes 日本.txt");
  const profile = join(fixture.home, "profile.json");
  const expected = [await fingerprint(profile), await fingerprint(project)];
  const script = await Bun.build({
    entrypoints: [join(desktop, "tests/native/draft.mjs")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  if (!script.success || script.outputs.length !== 1)
    throw new Error("Could not load the draft probe.");
  const bundle = await script.outputs[0].text();
  let device: string | undefined;
  for (const step of ["previous", "upgrade", "rollback"]) {
    await afterShutdown(fixture.gateway);
    const app = await deploy(step !== "upgrade");
    const ui = await launch(app, step === "upgrade" ? "candidate" : "reference");
    try {
      if (step === "previous") {
        await ui.login("one@example.test");
        await ui.mode("client_only");
        await ui.evaluate("window.location.reload();return true;");
      }
      await until("the preserved account", async () =>
        ui.evaluate(
          "return document.body.innerText.includes('Installed client') || document.body.innerText.includes('one@example.test')",
        ),
      );
      if ((await ui.request("/auth/me")) !== 200) throw new Error(`The ${step} login was lost.`);
      await ui.mode();
      const saved = await ui.runAsync(
        'return (await window.ngertiinDesktop.localRuntime("status")).deviceId',
      );
      if (typeof saved !== "string" || !saved || (device && device !== saved))
        throw new Error(`The ${step} device registration was lost.`);
      device = saved;
      if (
        !(await ui.runAsync(
          `${bundle}
        return await window.checkInstalledDraft(arguments[0],arguments[1]);`,
          teamId,
          step === "previous",
        ))
      )
        throw new Error(`The ${step} draft could not be verified.`);
      if (
        expected[0] !== (await fingerprint(profile)) ||
        expected[1] !== (await fingerprint(project))
      )
        throw new Error(`The ${step} changed the saved profile or project.`);
      // Allow WebKit's storage process to persist the draft before closing the driver session.
      if (step === "previous") await Bun.sleep(2200);
      console.log(
        `Verified ${step} profile, login, mode, saved device, composer draft and project.`,
      );
    } finally {
      await ui.close();
    }
  }
}
