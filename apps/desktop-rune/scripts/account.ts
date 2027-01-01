// Only the test runner sees the disposable inbox and enrollment data.
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { createHash, X509Certificate } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'
import { enrolledAccount } from '../../desktop/scripts/installed-mfa'

// Use the server's reference authenticator in a separate process. Keep enrollment material
// in pipes and wait for the next interval if enrollment already consumed this code.
async function authenticator(secret: string, previous: string) {
  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '-e',
      `import { base32Decode, totpCode } from './src/lib/identity/mfa-codes.ts'
     const [secret, previous] = await Bun.stdin.json()
     const code = () => totpCode(base32Decode(secret), Math.floor(Date.now() / 30000))
     if (previous === code()) await Bun.sleep(30100 - Date.now() % 30000)
     process.stdout.write(code())`,
    ],
    {
      cwd: join(import.meta.dir, '../../server'),
      env: { ...Bun.env, MONGODB_URI: 'mongodb://127.0.0.1:1/?directConnection=true' },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'ignore',
    },
  )
  child.stdin.write(JSON.stringify([secret, previous]))
  child.stdin.end()
  const result = await new Response(child.stdout).text()
  if ((await child.exited) || !/^\d{6}$/.test(result)) throw Error('Test authenticator failed')
  return result
}

// Auxiliary tools run behind private pipes. Never put keys or browser handles in arguments,
// console diagnostics, snapshots or environment variables.
const browserPath = process.env.NGERTIIN_TEST_PASSKEY_BROWSER
if (process.argv[2] === '--confirm') {
  process.stdout.write(await authenticator(await Bun.stdin.text(), ''))
  process.exit(0)
}
if (process.argv[2] === '--register') {
  const home = process.env.NGERTIIN_RUNE_FIXTURE!
  const { href, cancel } = await Bun.stdin.json()
  const profile = await Bun.file(join(home, 'Private account with spaces/profile.json')).json()
  const expected =
    profile.serverOrigin.replace('127.0.0.1', 'localhost') + '/_workspace/desktop-passkey#add.'
  if (
    !browserPath ||
    !/^https:\/\/localhost:\d+\//.test(expected) ||
    !href.startsWith(expected) ||
    !/^[A-Za-z0-9_-]{43}$/.test(href.slice(expected.length))
  )
    throw Error('Unexpected enrollment origin')
  const certificate = new X509Certificate(await Bun.file(join(home, 'server.pem')).text())
  const pin = createHash('sha256')
    .update(certificate.publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64')
  const { chromium } = await import('playwright')
  const browser = await chromium.launch({
    executablePath: browserPath,
    args: [`--ignore-certificate-errors-spki-list=${pin}`],
    chromiumSandbox: true,
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: join(home, '.config'),
      XDG_DATA_HOME: join(home, '.local/share'),
    },
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(12000)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
    const response = await page.goto(href)
    if (!response?.ok() || !(await page.evaluate(() => isSecureContext))) throw Error()
    await page.locator(cancel ? '#cancel' : '#use').click()
    await page.waitForURL(
      (target) => target.hostname === '127.0.0.1' && target.pathname === '/callback',
    )
    if (!(await page.locator('body').innerText()).includes('return to Ngertiin')) throw Error()
  } catch {
    throw Error('Unable to complete passkey registration')
  } finally {
    await browser.close()
  }
  process.exit(0)
}

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
try {
  // The existing login fixture pins the WebAuthn relying party to localhost.
  const fixture = await backend(
    root,
    children,
    browserPath ? { issuer: 'http://127.0.0.1:1', secret: crypto.randomUUID() } : undefined,
  )
  const mfa = await enrolledAccount(fixture)
  const test = Bun.spawn(
    ['cargo', 'test', '--locked', 'account_flow', '--', '--ignored', '--nocapture'],
    {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, NGERTIIN_RUNE_FIXTURE: root, NGERTIIN_TEST_BUN: process.execPath },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'inherit',
    },
  )
  children.push(test)
  let verified = false
  let buffer = ''
  const decoder = new TextDecoder()
  for await (const chunk of test.stdout) {
    buffer += decoder.decode(chunk, { stream: true })
    while (buffer.includes('\n')) {
      const index = buffer.indexOf('\n')
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line === 'verified') verified = true
      if (/^inbox (owner|guest|mfa)@example\.test$/.test(line)) {
        test.stdin.write((await fixture.readCode(line.slice(6))) + '\n')
      } else if (line === 'totp') {
        test.stdin.write((await authenticator(mfa.secret, mfa.code)) + '\n')
      } else if (line === 'recovery') {
        test.stdin.write(mfa.recoveryCodes[0] + '\n')
      } else if (/^near-expiry [a-f0-9]{24}$/.test(line)) {
        await fixture.testTunnel({ step: 'near-expiry', userId: line.split(' ')[1] })
        test.stdin.write('done\n')
      } else if (line === 'revoke') {
        if (!(await mfa.request('sessions')).revoked) throw Error('Revocation failed')
        test.stdin.write('done\n')
      } else continue
      await test.stdin.flush()
    }
  }
  if ((await test.exited) || !verified) throw Error('Account probe failed')
  console.log('Verified renewal capped at 30 days, then expiry and local session removal.')
  if (browserPath) console.log('Verified passkey cancellation, WebAuthn registration and removal.')
  console.log(
    'Verified email, profile, teams, first Bot, invitations, role checks, switching, TOTP setup and disable, recovery-code replacement, MFA sign-in and revocation.',
  )
} finally {
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
