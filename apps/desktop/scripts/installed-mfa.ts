import { join } from "node:path";
import type { Execute } from "./installed-api";
import type { backend } from "./installed-fixture";
import { root } from "./toolchain";

// Only the disposable account's enrollment secret enters this private pipe.
// Reuse the server's reference authenticator without including it in the app.
async function currentCode(secret: string) {
  const child = Bun.spawn(
    [
      process.execPath,
      "--no-env-file",
      "-e",
      `import {base32Decode,totpCode} from "./src/lib/identity/mfa-codes.ts";
       const secret = await Bun.stdin.text();
       process.stdout.write(totpCode(base32Decode(secret), Math.floor(Date.now() / 30000)));`,
    ],
    {
      cwd: join(root, "apps/server"),
      env: { ...process.env, MONGODB_URI: "mongodb://127.0.0.1:1/?directConnection=true" },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
    },
  );
  child.stdin.write(secret);
  child.stdin.end();
  const value = await new Response(child.stdout).text();
  if ((await child.exited) !== 0 || !/^\d{6}$/.test(value))
    throw Error("Test authenticator failed.");
  return value;
}

export async function enrolledAccount(fixture: Awaited<ReturnType<typeof backend>>) {
  const email = "mfa@example.test";
  let token: string | undefined;
  async function request(path: string, body?: object) {
    const response = await fetch(`${fixture.origin}/auth/${path}`, {
      method: body ? "POST" : "DELETE",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      tls: { ca: fixture.trust },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!response.ok) throw new Error(`Test account ${path} failed (${response.status}).`);
    return response.json();
  }
  await request("email/request-code", { email });
  token = (await request("email/verify-code", { email, code: await fixture.readCode(email) }))
    .token;
  const { secret } = await request("mfa/totp/setup", {});
  const code = await currentCode(secret);
  const { recoveryCodes } = await request("mfa/totp/confirm", { code });
  return { request, email, secret, code, recoveryCodes };
}

export async function enrollFactor(fixture: Awaited<ReturnType<typeof backend>>) {
  const { request, email, secret, code, recoveryCodes } = await enrolledAccount(fixture);
  return async (run: Execute) => {
    for (const recovery of [false, true]) {
      const sent = await run(
        `
        const r=await fetch("/_workspace/auth/email/request-code",{method:"POST",
          headers:{"content-type":"application/json","x-ngertiin-client":"workspace"},
          body:JSON.stringify({email:arguments[0]})});
        return r.ok;`,
        email,
      );
      if (!sent) throw Error("Could not request a test MFA email.");
      let answer = recovery ? recoveryCodes[0] : await currentCode(secret);
      if (!recovery && answer === code) {
        // A fast runner can finish setup in the same TOTP interval.
        await Bun.sleep(30_100 - (Date.now() % 30_000));
        answer = await currentCode(secret);
      }
      const outcome = await run(
        `const [email,code,answer,previous,recovery]=arguments;
         async function request(path,body,method=body?"POST":"GET"){
           return fetch("/_workspace/auth/"+path,{method,headers:{"content-type":"application/json","x-ngertiin-client":"workspace"},body:JSON.stringify(body)});
         }
         const challenge=await request("email/verify-code",{email,code});
         const error=(await challenge.json()).error;
         if(challenge.status!==401 || error?.code!=="mfa_required" || (await request("me")).status!==401) return "challenge";
         const mfaToken=error.details.mfaToken;
         const submit=code=>request("mfa/verify",{mfaToken,code});
         if((await submit(previous)).status!==401) return "spent authenticator";
         const accepted=await submit(answer);
         if(!accepted.ok) return "valid factor";
         const user=await accepted.json();
         if(user.email!==email || user.token || document.cookie.includes("ngertiin_session") || !(await request("me")).ok) return "private session";
         if((await submit(answer)).status!==401) return "spent challenge";
         if(!recovery && !(await request("sessions/current",undefined,"DELETE")).ok) return "logout";
         return "ok";`,
        email,
        await fixture.readCode(email),
        answer,
        code,
        recovery,
      );
      if (outcome !== "ok") throw Error(`The installed MFA check failed at ${outcome}.`);
    }
    const { revoked } = await request("sessions");
    const rejected = await run(
      `return (await fetch("/_workspace/auth/me",{headers:{"x-ngertiin-client":"workspace"}})).status===401;`,
    );
    if (!revoked || !rejected) throw Error("The installed app retained a revoked session.");
    console.log(
      "Verified MFA, a recovery code, single-use challenges, cookie isolation and remote revocation.",
    );
  };
}
