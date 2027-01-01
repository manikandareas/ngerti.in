import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import {
  desktopPasskeyOptions,
  returnDesktopPasskey,
  enrollmentOptions,
  returnEnrollment,
} from '@/lib/identity/mfa-challenge'
import { generateOpaqueToken } from '@/lib/oauth/tokens'

export const desktopPasskey = new Hono()

export function passkeyOrigin() {
  const web = new URL(config.auth.workspaceOrigin ?? config.auth.publicBaseUrl)
  const rp = config.webauthn.rpId
  if (
    web.protocol !== 'https:' ||
    !config.webauthn.origins.includes(web.origin) ||
    (web.hostname !== rp && !web.hostname.endsWith(`.${rp}`)) ||
    /^[0-9.]+$/.test(web.hostname) ||
    web.hostname.includes(':')
  )
    throw new AppError(
      409,
      'passkey_unavailable',
      'Passkeys need the registered HTTPS workspace. Use your authenticator or a recovery code.',
    )

  return web.origin
}

desktopPasskey.use('*', bodyLimit({ maxSize: 24 * 1024 }), async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('Cross-Origin-Opener-Policy', 'same-origin')
  c.header('X-Content-Type-Options', 'nosniff')
  if (
    c.req.method === 'POST' &&
    (c.req.header('origin') !== passkeyOrigin() ||
      c.req.header('content-type') !== 'application/json' ||
      (c.req.header('sec-fetch-site') ?? 'same-origin') !== 'same-origin')
  )
    return c.body(null, 403)
  await next()
})

desktopPasskey.post('/options', async (c) => {
  const body = await c.req.json().catch(() => null)

  return c.json(
    body?.enroll === true
      ? await enrollmentOptions(body.handle)
      : await desktopPasskeyOptions(body?.handle),
  )
})

const encoded = z
  .string()
  .min(1)
  .max(8192)
  .regex(/^[A-Za-z0-9_-]+$/)
const completion = z.object({
  handle: z.string(),
  assertion: z
    .object({
      id: encoded,
      rawId: encoded,
      type: z.literal('public-key'),
      response: z.object({
        authenticatorData: encoded,
        clientDataJSON: encoded,
        signature: encoded,
        userHandle: encoded.nullish(),
      }),
      authenticatorAttachment: z.enum(['cross-platform', 'platform']).nullish(),
      clientExtensionResults: z.object({}),
    })
    .nullable(),
})

const registration = z.object({
  handle: z.string(),
  assertion: z
    .object({
      id: encoded,
      rawId: encoded,
      type: z.literal('public-key'),
      response: z.object({
        attestationObject: encoded,
        clientDataJSON: encoded,
        transports: z.array(z.string().max(32)).max(12).optional(),
      }),
      authenticatorAttachment: z.enum(['cross-platform', 'platform']).nullish(),
      clientExtensionResults: z.object({}),
    })
    .nullable(),
})

desktopPasskey.post('/return', async (c) => {
  const body = await c.req.json().catch(() => null)
  if (body?.enroll === true) {
    const result = registration.safeParse(body)
    if (!result.success) return c.body(null, 400)
    return c.json(await returnEnrollment(result.data.handle, result.data.assertion))
  }
  const result = completion.safeParse(body)
  if (!result.success) return c.body(null, 400)

  return c.json(await returnDesktopPasskey(result.data.handle, result.data.assertion))
})

// No workspace script, active session, third-party resource or dynamic markup.
// The opaque handle arrives in a fragment and is removed before any request.
desktopPasskey.get('/', (c) => {
  const nonce = generateOpaqueToken()
  passkeyOrigin()
  c.header(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  )

  return c.html(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ngertiin</title>
<style nonce="${nonce}">
:root{color-scheme:light dark;font:16px/1.55 system-ui,sans-serif}
body{margin:0;padding:1.5rem;display:grid;min-height:90vh;place-content:center}
main{max-width:28rem}h1{font-size:1.6rem;line-height:1.25}
button{font:inherit;border:1px solid GrayText;border-radius:.6rem;background:Canvas;color:CanvasText;padding:.6rem 1rem;cursor:pointer;margin:.3rem .3rem .3rem 0}
#use{background:CanvasText;color:Canvas}#info{min-height:3rem}
</style>
<main><strong>Ngertiin</strong><h1 id="title">Sign in to Ngertiin Desktop</h1>
<p role="status" id="info">Only continue if you just asked to sign in on this computer.</p>
<button id="use" disabled>Use a passkey</button> <button id="cancel" disabled>Cancel</button></main>
<script nonce="${nonce}">
const enroll = location.hash.startsWith("#add.");
const handle = location.hash.slice(enroll ? 5 : 1);
history.replaceState(null, "", location.pathname);
const use = document.getElementById("use"), cancel = document.getElementById("cancel"), info = document.getElementById("info");
const id = navigator.language.toLowerCase().startsWith("id");
if (id) {
  document.documentElement.lang = "id";
  document.getElementById("title").textContent = "Masuk ke Ngertiin Desktop";
  info.textContent = "Lanjutkan hanya jika kamu baru saja meminta masuk di komputer ini.";
  use.textContent = "Gunakan kunci sandi";
  cancel.textContent = "Batal";
}
if (enroll) {
  document.getElementById("title").textContent = id ? "Tambahkan kunci sandi" : "Add a passkey";
  info.textContent = id ? "Lanjutkan hanya jika Anda baru saja memilih untuk menambahkan kunci sandi di Ngertiin Desktop." : "Continue only if you just chose to add a passkey in Ngertiin Desktop.";
  use.textContent = id ? "Tambahkan kunci sandi" : "Add a passkey";
}
function failed() {
  info.textContent = id ? "Kembali ke Ngertiin. Coba lagi atau gunakan kode autentikator atau kode pemulihan." : "Return to Ngertiin. Try again or use an authenticator or recovery code.";
}
async function post(path, body) {
  const response = await fetch("/_workspace/desktop-passkey/" + path, {
    method:"POST", redirect:"error", credentials:"omit", cache:"no-store",
    headers:{"content-type":"application/json"}, body:JSON.stringify({handle,enroll,...body})
  });
  if (!response.ok) throw Error();
  return await response.json();
}
async function finish(assertion) {
  use.disabled = cancel.disabled = true;
  const { redirect } = await post("return", { assertion });
  const target = new URL(redirect);
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || !target.port ||
      target.username || target.password || target.pathname !== "/callback") throw Error();
  location.replace(target.href);
}
async function load() {
  if (!/^[A-Za-z0-9_-]{43}$/.test(handle)) throw Error();
  const options = await post("options", {});
  cancel.disabled = false;
  cancel.onclick = () => finish(null).catch(failed);
  if (!window.PublicKeyCredential || !PublicKeyCredential.prototype.toJSON) throw Error();
  const publicKey = enroll ? PublicKeyCredential.parseCreationOptionsFromJSON(options) :
    PublicKeyCredential.parseRequestOptionsFromJSON(options);
  use.disabled = false;
  use.onclick = async () => {
    use.disabled = cancel.disabled = true;
    try {
      const result = await (enroll ? navigator.credentials.create({ publicKey }) : navigator.credentials.get({ publicKey }));
      if (!(result instanceof PublicKeyCredential)) throw Error();
      await finish(result.toJSON());
    } catch {
      await finish(null).catch(failed);
    }
  };
}
load().catch(failed);
</script></html>`)
})
