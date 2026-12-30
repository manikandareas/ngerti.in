import { readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Execute } from "./installed-api";
import { until } from "./installed-fixture";
import { afterShutdown } from "./installed-upgrade";

type Client = {
  evaluate: Execute;
  runAsync: Execute;
  close: () => Promise<void>;
};

// Only on the fresh disposable Cloud profile. Start without a preselected
// origin. The local CA must be trusted solely by the provisioned test profile.
export async function checkFirstServer(
  fixture: { home: string; origin: string },
  launch: () => Promise<Client>,
) {
  const profile = join(fixture.home, "profile.json");
  const provisioned = join(fixture.home, "test-server.json");
  await rename(profile, provisioned);
  try {
    const ui = await launch();
    const { uiPort, serverOrigin } = JSON.parse(await readFile(profile, "utf8"));
    const gateway = `http://127.0.0.1:${uiPort}`;
    try {
      if (serverOrigin !== "" || !Number.isInteger(uiPort))
        throw Error("The fresh profile selected a default service.");
      await until(
        "the workspace server form",
        async () =>
          Boolean(await ui.evaluate("return !!document.querySelector('#workspace-server')")),
        30000,
      );
      const validated = await ui.runAsync(`
        const input = document.querySelector("#workspace-server");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input, "bad address");
        input.dispatchEvent(new Event("input",{bubbles:true}));
        await new Promise(resolve => setTimeout(resolve,50));
        input.form.requestSubmit();
        await new Promise(resolve => setTimeout(resolve,100));
        return input.getAttribute("aria-invalid")==="true" && !!document.getElementById("server-error");
      `);
      if (!validated) throw Error("The server picker did not flag an invalid address.");
      const safe = await ui.runAsync(
        `
        const {workspaceServer} = window.ngertiinDesktop;
        const plain = await workspaceServer("save",arguments[0].replace("https:", "http:"));
        const untrusted = await workspaceServer("save",arguments[0]);
        const active = await (await workspaceServer("read")).json();
        const restart = await workspaceServer("restart");
        return plain.status===400 && untrusted.status===502 && active.origin==="" && restart.status===409;
      `,
        fixture.origin,
      );
      if (!safe) throw Error("The fresh profile accepted an insecure or untrusted service.");
    } finally {
      await ui.close();
    }
    await afterShutdown(gateway);
    console.log(
      "Fresh server selection validated input, required HTTPS and refused untrusted TLS.",
    );
  } finally {
    await rm(profile, { force: true });
    await rename(provisioned, profile);
  }
}

export async function checkSelectedServer(execute: Execute, origin: string) {
  const retained = await execute(
    `
    const origin = arguments[0];
    const {workspaceServer} = window.ngertiinDesktop;
    const before = await (await workspaceServer("read")).json();
    if (before.origin !== origin) return false;
    const unchanged = await workspaceServer("save",origin);
    if(!unchanged.ok || (await unchanged.json()).changed !== false) return false;
    const rejected = await workspaceServer("save","https://127.0.0.1:1");
    const after = await (await workspaceServer("read")).json();
    const active = await fetch("/_workspace/auth/me",{headers:{"x-ngertiin-client":"workspace"}});
    return rejected.status===502 && after.origin===origin && active.ok;
  `,
    origin,
  );
  if (!retained) throw Error("The workspace did not retain the signed-in server.");
  console.log("A failed server change preserved the selected service and authenticated session.");
}
