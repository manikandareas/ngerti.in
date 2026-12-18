// Local-only portal for a manually enrolled, disposable Acme HR account.
// Run with bun acme-hr-portal.ts <certificate.pem> <key.pem> [port].
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const [, , cert, key, port = '9443'] = process.argv
if (!cert || !key || process.env.NODE_ENV === 'production')
  throw Error('Development TLS files required.')
const login =
  '<form method="post" action="/login"><input name="username"><input name="password" type="password"><button>Sign in</button></form>'
const dashboard = await Bun.file(join(import.meta.dir, 'acme-hr.html')).text()
const report = { year: 2026, month: 12, presentDays: 18, absentDays: 2 }
const headers = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'",
}
function page(body: string, status = 200) {
  return new Response(body, {
    status,
    headers: { ...headers, 'content-type': 'text/html; charset=utf-8' },
  })
}
function form(register: boolean) {
  const action = register ? 'Buat akun uji' : 'Masuk'
  return page(`<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Acme HR · ${action}</title>
  <style>body{margin:0;display:grid;place-items:center;min-height:100vh;font:15px/1.55 system-ui;color:#192e28;background:#f5f6f2}main{width:min(360px,80vw);padding:36px;border-radius:22px;background:white;border:1px solid #e0e5df}h1{letter-spacing:-1px;margin:15px 0 5px}p{color:#566960;margin:0 0 24px}label{display:block;margin-top:16px}button,input{box-sizing:border-box;width:100%;font:inherit;border:1px solid #ccd6cf;padding:10px;border-radius:10px;margin-top:6px}button{background:#164f41;color:white;cursor:pointer;margin-top:24px}b{color:#164f41}</style>
  <main><b>∆ Acme HR · Lokal</b><h1>${action}</h1><p>${register ? 'Gunakan nama dan sandi fiktif yang unik. Akun hilang saat server berhenti.' : 'Laporan kehadiran Desember 2026'}</p>
  <form method="post" action="${register ? '/register' : '/login'}" autocomplete="off"><label>Nama pengguna<input required name="username" maxlength="64"></label><label>Kata sandi<input type="password" required name="password" minlength="10" maxlength="128" autocomplete="new-password"></label><button>${action}</button></form></main></html>`)
}

let account: { name: string; hash: string } | undefined
let session: { cookie: string; expires: number } | undefined
let busy = false
const portal = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(port),
  maxRequestBodySize: 4096,
  tls: { cert: Bun.file(cert), key: Bun.file(key) },
  async fetch(req, server): Promise<Response> {
    const url = new URL(req.url)
    const origin = req.headers.get('origin')
    const deny = (status = 403) => new Response(null, { status, headers })
    if (url.origin !== server.url.origin || (origin && origin !== url.origin) || url.search)
      return deny()
    if (req.method === 'GET') {
      if (url.pathname === '/login') return page(login)
      if (url.pathname === '/') return form(!account)
      if (url.pathname === '/dashboard') {
        if (
          !session ||
          session.expires <= Date.now() ||
          req.headers.get('cookie') !== session.cookie
        )
          return deny(401)
        return page(dashboard)
      }
      if (url.pathname === '/report') {
        if (
          !session ||
          session.expires <= Date.now() ||
          req.headers.get('cookie') !== session.cookie
        )
          return deny(401)
        session = undefined
        return Response.json(report, {
          headers: {
            ...headers,
            'set-cookie': '__Host-session=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict',
          },
        })
      }
      return deny(404)
    }
    if (
      req.method !== 'POST' ||
      !['/login', '/register'].includes(url.pathname) ||
      !req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')
    )
      return deny()
    if (busy) return deny(409)
    busy = true
    try {
      const data = new URLSearchParams(await req.text())
      const name = data.get('username')?.trim(),
        password = data.get('password')
      if (!name || !password || name.length > 64 || password.length > 128 || password.length < 10)
        return deny(400)
      if (url.pathname === '/register') {
        if (!origin || account) return deny()
        account = { name, hash: await Bun.password.hash(password, 'argon2id') }
        return page(
          '<meta charset="utf-8"><p>Akun uji siap. Simpan login di Ngertiin Desktop untuk alamat <b>' +
            url.origin +
            '/login</b>.</p><a href="/">Masuk ke Acme HR</a>',
        )
      }
      if (!account || name !== account.name || !(await Bun.password.verify(password, account.hash)))
        return deny(401)
      session = { cookie: '__Host-session=' + randomUUID(), expires: Date.now() + 60000 }
      return new Response(null, {
        status: origin ? 303 : 204,
        headers: {
          ...headers,
          ...(origin ? { location: '/dashboard' } : {}),
          'set-cookie': session.cookie + '; Path=/; Secure; HttpOnly; SameSite=Strict',
        },
      })
    } finally {
      busy = false
    }
  },
})
console.log(portal.url.origin)
