// A separate issuer exercises the legacy native renewal contract. It is
// entirely independent from the account API used by the workspace tests.
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, testCertificate } from "./installed-fixture";
import { cargo, native, run, toolchainEnv } from "./toolchain";

const dir = await mkdtemp(join(tmpdir(), "Desktop issuer "));
try {
  const { ca, cert, key } = await testCertificate(dir);
  const port = await freePort();
  const redirect = `http://127.0.0.1:${await freePort()}/callback`;
  const origin = `https://127.0.0.1:${port}`;
  const issuer = `${origin}/api/auth`;
  const client = "ngertiin-tauri";
  const code = randomUUID();
  let challenge: string | null = null;
  let saved: string | null = null;
  const access = new Set<string>();
  let rotations = 0;
  let denied = 0;
  let logout = 0;
  const service = Bun.serve({
    hostname: "127.0.0.1",
    port,
    tls: { cert: Bun.file(cert), key: Bun.file(key) },
    async fetch(request) {
      const { pathname, searchParams: query } = new URL(request.url);
      const refuse = () => new Response(null, { status: 401 });
      if (pathname === "/v1/auth/native")
        return Response.json({
          client_id: client,
          audience: origin,
          issuer,
          authorization_endpoint: `${issuer}/oauth2/authorize`,
          token_endpoint: `${issuer}/oauth2/token`,
          redirect_uri: redirect,
        });
      if (pathname === "/api/auth/oauth2/authorize") {
        if (
          query.get("client_id") !== client ||
          query.get("redirect_uri") !== redirect ||
          query.get("code_challenge_method") !== "S256" ||
          query.get("resource") !== origin ||
          !query.get("state") ||
          !query.get("code_challenge")
        )
          return refuse();
        challenge = query.get("code_challenge");
        const args = new URLSearchParams({ code, state: query.get("state") ?? "", iss: issuer });
        return Response.redirect(`${redirect}?${args}`, 302);
      }
      if (pathname === "/api/auth/oauth2/token" && request.method === "POST") {
        const params = new URLSearchParams(await request.text());
        if (params.get("client_id") !== client || params.get("resource") !== origin)
          return refuse();
        if (params.get("grant_type") === "authorization_code") {
          if (
            params.get("code") !== code ||
            params.get("redirect_uri") !== redirect ||
            !challenge ||
            createHash("sha256")
              .update(params.get("code_verifier") ?? "")
              .digest("base64url") !== challenge
          )
            return refuse();
          challenge = null;
        } else if (
          params.get("grant_type") === "refresh_token" &&
          saved &&
          params.get("refresh_token") === saved
        ) {
          if (rotations === 1) {
            denied++;
            saved = null;
            return refuse();
          }
          rotations++;
        } else return refuse();
        const token = `ng_at_${randomUUID()}`;
        access.add(`Bearer ${token}`);
        saved = `ng_rt_${randomUUID()}`;
        return Response.json({
          access_token: token,
          refresh_token: saved,
          expires_in: 270,
          token_type: "Bearer",
        });
      }
      if (!access.has(request.headers.get("authorization") ?? "")) return refuse();
      if (pathname === "/v1/private") return Response.json({ native: true });
      if (pathname === "/v1/auth/logout" && request.method === "POST") {
        access.clear();
        logout++;
        return Response.json({});
      }
      return refuse();
    },
  });
  try {
    const env = { ...toolchainEnv, NGERTIIN_NMA081_CA: ca, NGERTIIN_NMA081_PORT: String(port) };
    await run(
      [cargo, "test", "--locked", "--lib", "native_store_is_private", "--", "--ignored"],
      native,
      env,
    );
    await run(
      [cargo, "test", "--locked", "--lib", "native_https_", "--", "--ignored", "--test-threads=1"],
      native,
      env,
    );
    if (rotations !== 1 || denied !== 1 || logout !== 1)
      throw new Error("Unexpected native renewal counts.");
    console.log(
      "Verified native login cancellation, HTTPS callback, scoped storage, rotation, revocation and logout.",
    );
  } finally {
    await service.stop(true);
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
