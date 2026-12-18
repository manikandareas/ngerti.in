import { expect, test } from 'bun:test'

import { loginField, secretFieldsProblem } from './decision-secrets'

test('file-backed cards refuse login names, verification codes and misleading field aliases', () => {
  const base = { category: 'credential', secretName: 'FORM_DATA', site: 'form.example' }

  for (const name of [
    'PORTAL_PASSWORD',
    'LOGIN_EMAIL',
    'userName',
    'AUTH_OTP',
    'MFA_CODE',
    'PASSWORD',
  ]) {
    expect(secretFieldsProblem({ category: 'credential', secretName: name })).toContain(
      'protected sign-in',
    )
  }
  for (const label of [
    'Username or email',
    'Passcode',
    'One-time code',
    'Kata sandi',
    'Nama pengguna',
    'Kode verifikasi',
  ]) {
    expect(secretFieldsProblem({ ...base, fields: [{ name: 'FIELD', label }] })).toContain(
      'protected sign-in',
    )
  }
})

test('legitimate non-login secret names and booking forms remain available', () => {
  for (const name of ['SIGNING_KEY', 'WEBHOOK_SIGNING_SECRET', 'API_KEY', 'BOOKING_ID']) {
    expect(loginField(name)).toBe(false)
    expect(secretFieldsProblem({ category: 'credential', secretName: name })).toBeNull()
  }
  expect(
    secretFieldsProblem({
      category: 'credential',
      secretName: 'BOOKING',
      site: 'form.example',
      fields: [{ name: 'BOOKING_ID', label: 'Booking reference' }],
    }),
  ).toBeNull()
})
