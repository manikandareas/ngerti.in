// Private OIDC issuer and synthetic browser. The native callback, TLS, API,
// MongoDB and cookie exchange all run unchanged. No real provider is used.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backend, freePort, stopChild } from "../../scripts/installed-fixture.ts";
import { cargo, native, root, run, toolchainEnv } from "../../scripts/toolchain.ts";

const fromServer = createRequire(join(root, "apps/server/package.json"));
const { exportJWK, generateKeyPair, SignJWT } = fromServer("jose");
const { privateKey, publicKey } = await generateKeyPair("ES256");
const key = { ...(await exportJWK(publicKey)), kid: randomUUID(), alg: "ES256", use: "sig" };
const port = await freePort();
const issuer = `http://127.0.0.1:${port}`;
const client = "desktop-candidate";
const secret = randomUUID();
const pending = new Map();
let callback;
let verified = 0;
let authenticator;
const browserKey = randomUUID();
const service = Bun.serve({
  port,
  hostname: "127.0.0.1",
  async fetch(request) {
    const { pathname, searchParams: params } = new URL(request.url);
    const refused = () => new Response(null, { status: 403 });
    if (
      pathname === "/passkey" &&
      authenticator &&
      request.method === "POST" &&
      request.headers.get("authorization") === `Bearer ${browserKey}`
    ) {
      const action = await request.json();
      if (action.start === true) return Response.json({ mfaToken: authenticator.mfaToken });
      return (await authenticator.visit(action.href)) ? Response.json({ ok: true }) : refused();
    }
    if (pathname === "/.well-known/openid-configuration") {
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/keys`,
      });
    }
    if (pathname === "/keys") return Response.json({ keys: [key] });
    if (
      pathname === "/authorize" &&
      callback &&
      params.get("redirect_uri") === callback &&
      params.get("client_id") === client &&
      params.get("state") &&
      params.get("nonce")
    ) {
      const url = new URL(callback);
      url.searchParams.set("state", params.get("state"));
      if (request.headers.get("x-test-choice") !== "allow")
        url.searchParams.set("error", "access_denied");
      else {
        const code = randomUUID();
        pending.set(code, params.get("nonce"));
        url.searchParams.set("code", code);
      }
      return Response.redirect(url.href, 302);
    }
    if (pathname !== "/token" || request.method !== "POST") return refused();
    const body = new URLSearchParams(await request.text());
    const code = body.get("code");
    const nonce = pending.get(code);
    if (
      !nonce ||
      body.get("redirect_uri") !== callback ||
      body.get("grant_type") !== "authorization_code" ||
      body.get("client_id") !== client ||
      body.get("client_secret") !== secret
    )
      return refused();
    pending.delete(code);
    const token = await new SignJWT({ nonce, email: "social@example.test", email_verified: true })
      .setProtectedHeader({ alg: key.alg, kid: key.kid })
      .setSubject("private-fixture")
      .setAudience(client)
      .setIssuer(issuer)
      .setIssuedAt()
      .setExpirationTime("3m")
      .sign(privateKey);
    verified++;
    return Response.json({ id_token: token });
  },
});
const dir = await mkdtemp(join(tmpdir(), "Desktop browser "));
const owned = [];
try {
  const fixture = await backend(dir, owned, { issuer, secret });
  callback = `${fixture.origin}/auth/social/oidc/callback`;
  if (process.env.NGERTIIN_TEST_PASSKEY === "1") {
    const { passkeyBrowser } = await import("./passkey.mjs");
    authenticator = await passkeyBrowser(fixture, dir);
  }
  await run(
    [cargo, "test", "--locked", "--lib", "native_workspace_browser_login", "--", "--ignored"],
    native,
    {
      ...toolchainEnv,
      NGERTIIN_LOGIN_TEST_HOME: fixture.home,
      NGERTIIN_LOGIN_TEST_ISSUER: issuer,
      ...(authenticator ? { NGERTIIN_LOGIN_TEST_BROWSER: browserKey } : {}),
    },
  );
  authenticator?.check();
  if (verified !== 1 || pending.size !== 0)
    throw Error("The test provider did not complete one sign-in.");
  console.log(
    "Verified workspace OIDC, cancellation, state, cookie-only login and server logout with a test provider.",
  );
} finally {
  await authenticator?.close();
  await service.stop(true);
  for (const child of owned.reverse()) await stopChild(child);
  await rm(dir, { recursive: true, force: true });
}
