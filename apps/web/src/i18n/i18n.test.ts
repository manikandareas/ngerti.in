import assert from 'node:assert/strict'
import { test } from 'node:test'

import { matchLocale, t } from './index.ts'
import { MESSAGES } from './messages.ts'

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort()

// New product text is deliberately English-first. Partial locales remain
// usable through the built-in fallback, but authored translations must be valid.
test('every available translation preserves its interpolation contract', () => {
  for (const [code, messages] of Object.entries(MESSAGES)) {
    assert.ok(Object.keys(messages).length > 0, code)
    for (const [key, value] of Object.entries(messages)) {
      assert.ok(value.trim(), `${code}: empty translation for "${key}"`)
      assert.deepEqual(placeholders(value), placeholders(key), `${code}: placeholders in "${key}"`)
    }
  }
})

test('an untranslated string falls back to English in a non-English locale', async () => {
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener() {} } })
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'id' } })
    const translated = await import('./index.ts?locale=id-test')

    assert.equal(translated.locale, 'id')
    assert.equal(translated.t('Cancel'), 'Cancel')
    translated.setMessages(MESSAGES.id)
    assert.equal(translated.t('Cancel'), MESSAGES.id.Cancel)
    assert.notEqual(MESSAGES.id.Cancel, 'Cancel')
    assert.equal(translated.t('Not a real key {n}', { n: 3 }), 'Not a real key 3')
    assert.equal(translated.t('Open|state'), MESSAGES.id['Open|state'] ?? 'Open')
  } finally {
    if (windowDescriptor) Object.defineProperty(globalThis, 'window', windowDescriptor)
    else Reflect.deleteProperty(globalThis, 'window')
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})

// Sorted, two PRs that add strings rarely touch the same lines and conflict.
test('every locale keeps its keys sorted', () => {
  for (const [code, messages] of Object.entries(MESSAGES)) {
    const keys = Object.keys(messages)

    assert.deepEqual(keys, [...keys].sort(), `${code}: run node scripts/sort-locales.mjs`)
  }
})

test('t falls back to English and fills placeholders', () => {
  assert.equal(t('Not a real key {n}', { n: 3 }), 'Not a real key 3')
  assert.equal(t('Open|state'), 'Open')
})

test('matchLocale maps system languages to supported locales', () => {
  assert.equal(matchLocale('zh-TW'), 'zh-TW')
  assert.equal(matchLocale('zh-Hant-HK'), 'zh-TW')
  assert.equal(matchLocale('zh-HK'), 'zh-TW')
  assert.equal(matchLocale('zh-CN'), 'zh-CN')
  assert.equal(matchLocale('zh'), 'zh-CN')
  assert.equal(matchLocale('ja-JP'), 'ja')
  assert.equal(matchLocale('es-419'), 'es')
  assert.equal(matchLocale('id-ID'), 'id')
  assert.equal(matchLocale('fr-FR'), undefined)
})
