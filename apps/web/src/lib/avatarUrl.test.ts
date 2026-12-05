import assert from 'node:assert/strict'
import test from 'node:test'

import { setAvatarApiOrigin, trustedAvatarURL } from './avatarUrl.ts'

const uploaded = `/avatars/0123456789abcdef01234567/${'a'.repeat(64)}.webp`

test('shared-message avatars reject untrusted and disguised image hosts', () => {
  assert.equal(
    trustedAvatarURL('https://lh3.googleusercontent.com/a'),
    'https://lh3.googleusercontent.com/a',
  )
  for (const value of [
    'https://tracker.example/pixel',
    'https://lh3.googleusercontent.com.evil.example/a',
    'https://user@lh3.googleusercontent.com/a',
    'http://lh3.googleusercontent.com/a',
    'https://lh3.googleusercontent.com:8443/a',
    '',
  ]) {
    assert.equal(trustedAvatarURL(value), undefined)
  }
})

test('uploaded photos are trusted only on the backend this app talks to', () => {
  setAvatarApiOrigin('http://127.0.0.1:8332')
  assert.equal(
    trustedAvatarURL(`http://127.0.0.1:8332${uploaded}`),
    `http://127.0.0.1:8332${uploaded}`,
  )
  for (const value of [
    `https://evil.example${uploaded}`,
    `https://localhost${uploaded}`,
    `http://localhost${uploaded}`,
    `http://127.0.0.1:8332${uploaded}?track=1`,
    `http://127.0.0.1:8332${uploaded.replace('.webp', '.svg')}`,
    'http://127.0.0.1:8332/avatars/me/pixel.webp',
  ]) {
    assert.equal(trustedAvatarURL(value), undefined)
  }
  setAvatarApiOrigin('http://localhost:3720')
  assert.equal(
    trustedAvatarURL(`http://localhost:3720${uploaded}`),
    `http://localhost:3720${uploaded}`,
  )
  assert.equal(trustedAvatarURL(`http://127.0.0.1:8332${uploaded}`), undefined)
})
