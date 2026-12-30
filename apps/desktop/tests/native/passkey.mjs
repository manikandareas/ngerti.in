// Chrome's virtual authenticator signs real WebAuthn challenges. Trust the
// test CA only inside this runner's temporary browser home.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { enrolledAccount } from "../../scripts/installed-mfa.ts";
import { run } from "../../scripts/toolchain.ts";

export async function passkeyBrowser(fixture, folder) {
  if (process.platform !== "linux" || !fixture.origin.startsWith("https://127.0.0.1:"))
    throw Error("Unexpected test platform or service.");
  const origin = fixture.origin.replace("127.0.0.1", "localhost");
  const url = `${origin}/_workspace/desktop-passkey`;
  const database = join(folder, ".local/share/pki/nssdb");
  await mkdir(database, { recursive: true });
  await run(["certutil", "-N", "-d", `sql:${database}`, "--empty-password"]);
  await run([
    "certutil",
    "-A",
    "-d",
    `sql:${database}`,
    "-t",
    "C,,",
    "-n",
    "Private test CA",
    "-i",
    join(folder, "ca.pem"),
  ]);
  const { request, email } = await enrolledAccount(fixture);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    chromiumSandbox: true,
    env: {
      ...process.env,
      HOME: folder,
      XDG_CONFIG_HOME: join(folder, ".config"),
      XDG_DATA_HOME: join(folder, ".local/share"),
    },
  });
  let stage = "setup";
  try {
    const page = await browser.newPage({ locale: "en-US" });
    page.setDefaultTimeout(10000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    stage = "trusted workspace";
    const landing = await page.goto(url);
    if (!landing?.ok() || !(await page.evaluate(() => isSecureContext))) throw Error();
    stage = "passkey creation";
    const options = await request("mfa/passkeys/options", {});
    const response = await page.evaluate(async (options) => {
      const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
      return (await navigator.credentials.create({ publicKey })).toJSON();
    }, options);
    stage = "passkey registration";
    await request("mfa/passkeys", { response, name: "Virtual candidate authenticator" });
    await request("email/request-code", { email });
    const check = await fetch(`${fixture.origin}/auth/email/verify-code`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, code: await fixture.readCode(email) }),
      tls: { ca: fixture.trust },
      redirect: "error",
    });
    const error = (await check.json()).error;
    if (check.status !== 401 || error?.code !== "mfa_required") throw Error();
    const mfaToken = error.details.mfaToken;
    let visits = 0;
    return {
      mfaToken,
      async visit(href) {
        if (
          typeof href !== "string" ||
          !href.startsWith(`${url}#`) ||
          visits > 1 ||
          !/^[A-Za-z0-9_-]{43}$/.test(href.slice(url.length + 1))
        )
          return false;
        try {
          // Force a fresh document even for a second visit to the same path.
          await page.goto("about:blank");
          await page.goto(href);
          await page.locator(visits === 0 ? "#cancel" : "#use").click();
          await page.waitForURL(
            (target) => target.hostname === "127.0.0.1" && target.pathname === "/callback",
          );
          const accepted = await page.evaluate(() =>
            document.body.innerText.includes("return to Ngertiin"),
          );
          if (!accepted) return false;
          visits++;
          return true;
        } catch {
          // Browser diagnostics may contain temporary handles or signed assertions.
          return false;
        }
      },
      check() {
        if (visits !== 2) throw Error("Expected a cancelled and a completed passkey ceremony.");
        console.log(
          "Verified the workspace HTTPS origin, passkey cancellation and desktop sign-in with Chrome's virtual authenticator.",
        );
      },
      close: () => browser.close(),
    };
  } catch {
    await browser.close();
    throw Error(`Failed browser test at ${stage}.`);
  }
}
